import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { creditorKey, loadWorkCreditors, registerWorkCreditor, type WorkCreditor } from "@/lib/workCreditors";

type Props = {
  name: string;
  onSelect: (creditor: WorkCreditor | null) => void;
};

export function CustomOrderCreditorPicker({ name, onSelect }: Props) {
  const [options, setOptions] = useState<WorkCreditor[]>([]);
  const [query, setQuery] = useState(name);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savedName, setSavedName] = useState("");

  useEffect(() => {
    let current = true;
    void loadWorkCreditors().then(rows => {
      if (current) setOptions(rows);
    }).catch(() => {
      if (current) setError("Could not load the creditor list. Reopen this dialog to retry.");
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, []);

  function selectInput(value: string) {
    setQuery(value);
    setSavedName("");
    onSelect(options.find(option => creditorKey(option.vendor_name) === creditorKey(value)) ?? null);
  }

  async function save() {
    const normalized = newName.trim().replace(/\s+/g, " ");
    if (normalized.length < 2 || saving) return;
    setSaving(true);
    setError("");
    try {
      const creditor = await registerWorkCreditor(normalized, phone);
      setOptions(rows => [...rows.filter(row => creditorKey(row.vendor_name) !== creditorKey(creditor.vendor_name)), creditor]
        .sort((a, b) => a.vendor_name.localeCompare(b.vendor_name)));
      setQuery(creditor.vendor_name);
      onSelect(creditor);
      setAdding(false);
      setSavedName(creditor.vendor_name);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save creditor.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="job-supplier">Creditor <span className="text-destructive" aria-hidden="true">*</span></Label>
          {!adding && <Button type="button" size="sm" variant="outline" disabled={loading} onClick={() => {
            setError(""); setSavedName(""); setNewName(name ? "" : query); setPhone(""); setAdding(true); onSelect(null);
          }}>Add creditor</Button>}
        </div>
        <Input id="job-supplier" list="job-supplier-options" value={query} disabled={adding || loading}
          onChange={event => selectInput(event.target.value)} placeholder="Search or select a creditor" autoComplete="off" maxLength={120} />
        <datalist id="job-supplier-options">
          {options.map(option => <option key={option.id} value={option.vendor_name} />)}
        </datalist>
        <p className="text-xs text-muted-foreground">Select an existing creditor or add a new one here. No Worker account is needed.</p>
      </div>
      {adding && (
        <div className="space-y-2 rounded-md border p-3" role="group" aria-label="New creditor">
          <Label htmlFor="job-new-creditor">New creditor name</Label>
          <Input id="job-new-creditor" value={newName} onChange={event => setNewName(event.target.value)}
            maxLength={120} disabled={saving} autoFocus />
          <Label htmlFor="job-new-creditor-phone">Phone (optional)</Label>
          <Input id="job-new-creditor-phone" type="tel" inputMode="tel" maxLength={20}
            value={phone} onChange={event => setPhone(event.target.value)} disabled={saving} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => void save()} disabled={saving || newName.trim().length < 2}>
              {saving ? "Saving…" : "Save creditor"}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={saving}
              onClick={() => { setAdding(false); setError(""); selectInput(query); }}>Cancel</Button>
          </div>
        </div>
      )}
      {savedName && <p role="status" className="text-xs text-muted-foreground">{savedName} saved and selected.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
