-- Let office staff and warehouse arrange the floor order and move items between sections
-- (owner asked on 2026-12-15: workers shift items, staff fix the spot). Stock In / Out stays admin-only.
-- Only the role check in the live function changes; the rest of its body is kept as it is.
DO $mig$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.save_staff_floor(uuid,text,jsonb,uuid)'::regprocedure);
  IF position($q$NOT public.has_role(auth.uid(),'admin') THEN$q$ IN d) = 0 THEN
    RAISE EXCEPTION 'save_staff_floor changed; review before replacing';
  END IF;
  d := replace(d,
    $q$NOT public.has_role(auth.uid(),'admin') THEN$q$,
    $q$NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'staff') OR public.has_role(auth.uid(),'warehouse')) THEN$q$);
  d := replace(d, $q$'Admin access required'$q$, $q$'Staff access required'$q$);
  EXECUTE d;
END
$mig$;
