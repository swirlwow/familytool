-- Future edits only. Existing payment creation owns the INSERT path.
create function private.sync_linked_payment() returns trigger
language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  bill public.bill_instances%rowtype;
  previous numeric;
  next_total numeric;
  replacement numeric := 0;
begin
  if tg_op = 'UPDATE' then
    if old.bill_instance_id is distinct from new.bill_instance_id then
      raise exception 'linked payment cannot be reassigned';
    end if;
    if old.bill_instance_id is null then return new; end if;
    if new.workspace_id is distinct from old.workspace_id or new.type is distinct from 'expense'
       or new.amount is null or new.amount <= 0 then
      raise exception 'invalid linked payment';
    end if;
    if old.amount is not distinct from new.amount then return new; end if;
    replacement := new.amount;
  end if;
  if old.bill_instance_id is null then return old; end if;
  select * into bill from public.bill_instances
    where workspace_id=old.workspace_id and id=old.bill_instance_id for update;
  if not found or bill.payment_mode='status_only' or bill.amount_due is null then
    raise exception 'linked bill unavailable';
  end if;
  select coalesce(sum(amount),0) into previous from public.ledger_entries
    where workspace_id=old.workspace_id and bill_instance_id=old.bill_instance_id;
  if round(previous,2) is distinct from bill.paid_total then
    raise exception 'linked bill balance mismatch';
  end if;
  next_total := round(previous-old.amount+replacement,2);
  if next_total<0 or next_total>bill.amount_due then raise exception 'invalid linked payment'; end if;
  update public.bill_instances set
    paid_total=next_total,
    status=case when next_total=0 then 'unpaid' when next_total=amount_due then 'paid' else 'partial' end,
    paid_at=case when next_total=amount_due then coalesce(paid_at,now()) else null end
    where workspace_id=old.workspace_id and id=old.bill_instance_id;
  if not found then raise exception 'linked bill unavailable'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.sync_linked_payment() from public, anon, authenticated;
create trigger sync_linked_payment before delete or update of amount,type,bill_instance_id,workspace_id
on public.ledger_entries for each row execute function private.sync_linked_payment();
