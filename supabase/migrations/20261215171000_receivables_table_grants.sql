-- The follow-up and payment tables had no table grants for signed-in users, so "Customer reply",
-- "Contacted" and "Received" failed from the staff portal (admins included). Row security still decides who sees what.
grant select, insert, update on public.receivable_followups to authenticated;
grant select, insert on public.receivable_payments to authenticated;
grant select, insert, update, delete on public.receivables_team to authenticated;

-- Payments: only on a balance the person can see (admins: all; a salesman: his own customers).
-- The old policies allowed every signed-in user (saved in backup_receivables_policies_20261215).
drop policy if exists receivable_payments_select_staff on public.receivable_payments;
drop policy if exists receivable_payments_insert_staff on public.receivable_payments;
drop policy if exists receivable_payments_select_visible on public.receivable_payments;
create policy receivable_payments_select_visible on public.receivable_payments for select to authenticated
  using (exists (select 1 from public.receivables r where r.id = receivable_id));
drop policy if exists receivable_payments_insert_visible on public.receivable_payments;
create policy receivable_payments_insert_visible on public.receivable_payments for insert to authenticated
  with check (exists (select 1 from public.receivables r where r.id = receivable_id));
