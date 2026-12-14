#!/usr/bin/env bash
# Nightly database backup: dump Supabase, encrypt, upload to Hostinger, keep the newest $KEEP files.
# Called by .github/workflows/db-backup.yml. Usage: db-backup.sh <upload-attempts>
# Needs env: SUPABASE_DB_URL BACKUP_PASSPHRASE HOST USER PASS BACKUP_DIR KEEP RUNNER_TEMP
set -euo pipefail
ATTEMPTS="${1:-4}"

for v in SUPABASE_DB_URL BACKUP_PASSPHRASE; do [ -n "${!v:-}" ] || { echo "Missing secret $v"; exit 1; }; done
for v in HOST USER PASS; do [ -n "${!v:-}" ] || { echo "Missing Hostinger secret $v"; exit 1; }; done

# ---- 1. Dump and encrypt ----
umask 077
name="hitech-db-$(TZ=Asia/Kolkata date +%Y-%m-%d_%H%M).dump"
# Custom format = compressed, restorable table by table. Only our own schemas.
/usr/lib/postgresql/17/bin/pg_dump "$SUPABASE_DB_URL" --format=custom --no-owner --no-privileges \
  --schema=public --schema=auth --schema=storage --schema=private --schema=diary_private --file="$RUNNER_TEMP/$name"
size=$(stat -c %s "$RUNNER_TEMP/$name")
[ "$size" -gt 100000 ] || { echo "Dump looks too small ($size bytes)"; exit 1; }
/usr/lib/postgresql/17/bin/pg_restore --list "$RUNNER_TEMP/$name" >/dev/null
gpg --batch --yes --pinentry-mode loopback --passphrase-fd 3 --symmetric --cipher-algo AES256 \
  --output "$RUNNER_TEMP/$name.gpg" "$RUNNER_TEMP/$name" 3<<<"$BACKUP_PASSPHRASE"
rm -f "$RUNNER_TEMP/$name"
FILE="$name.gpg"
echo "Dump OK: $((size/1024)) KB before encryption"

# ---- 2. Upload to Hostinger ----
export LFTP_PASSWORD="$PASS"
# Each lftp call is capped at 5 minutes, so a hung connection fails fast and can be retried.
lftp_cmd() { timeout 300 lftp -e "set ftp:ssl-force true; set ftp:ssl-protect-data true; set ssl:verify-certificate no; set net:max-retries 2; set net:timeout 30; $1; bye" --env-password -u "$USER" "ftp://$HOST"; }
# Says whether Hostinger's FTP port answers this runner at all, and from which address,
# so a failure shows whether Hostinger is blocking GitHub's address or its FTP server is down.
probe() {
  ip=$(curl -s --max-time 10 https://api.ipify.org || echo unknown)
  if timeout 20 bash -c 'exec 3<>"/dev/tcp/$0/21"' "$HOST" 2>/dev/null; then
    echo "Check: Hostinger FTP port answered (runner address $ip)"
  else
    echo "Check: Hostinger FTP port did NOT answer (runner address $ip)"
  fi
}
probe
uploaded=0
for attempt in $(seq 1 "$ATTEMPTS"); do
  if lftp_cmd "mkdir -pf $BACKUP_DIR; cd $BACKUP_DIR; put $RUNNER_TEMP/$FILE -o $FILE.part; mv $FILE.part $FILE"; then
    uploaded=1
    break
  fi
  echo "Upload attempt $attempt failed"
  probe
  [ "$attempt" -lt "$ATTEMPTS" ] && sleep 120
done
[ "$uploaded" = 1 ] || { echo "Upload to Hostinger failed after $ATTEMPTS attempts"; rm -f "$RUNNER_TEMP/$FILE"; exit 1; }

# ---- 3. Delete everything except the newest $KEEP backups ----
old=$(lftp_cmd "cls -1 --sort=name $BACKUP_DIR/hitech-db-*.dump.gpg" | sort | head -n -"$KEEP" || true)
for f in $old; do lftp_cmd "rm $f"; done
echo "Uploaded $FILE; removed $(echo "$old" | grep -c . || true) old file(s)"
rm -f "$RUNNER_TEMP/$FILE"
