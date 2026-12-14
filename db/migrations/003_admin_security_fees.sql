-- Admin security (authenticator set up in the app, password reset by recovery code, forced password change),
-- academy default fee and due day, configurable payment methods, and statuses:
-- Paid (all received) / Partially Paid (some received) / Overdue (nothing received after the due date) / Unpaid.
-- Adds columns and replaces a view and a function only; no data is removed.

alter table app_auth.users
  add column must_change_password boolean not null default false,
  add column totp_pending_enc text;

alter table academy_settings
  add column default_fee bigint check (default_fee is null or default_fee >= 0),
  add column default_due_day int not null default 1 check (default_due_day between 1 and 31),
  add column payment_methods text[] not null default '{}';

-- Cash and UPI are built in; other methods come from academy_settings.payment_methods (checked in record_payment).
alter table payments drop constraint payments_method_check;
alter table payments add constraint payments_method_check check (length(trim(method)) > 0);

create or replace view invoice_summaries with (security_invoker = true) as
select i.id, i.created_at, i.family_id, i.number, i.kind, i.billing_month, i.due_date, i.cancelled_at, i.cancel_reason,
       coalesce(sum(lb.amount), 0)::bigint as total,
       coalesce(sum(lb.paid), 0)::bigint as paid,
       coalesce(sum(lb.balance), 0)::bigint as balance,
       case when i.cancelled_at is not null then 'Cancelled'
            when coalesce(sum(lb.balance), 0) = 0 then 'Paid'
            when coalesce(sum(lb.paid), 0) > 0 then 'Partially Paid'
            when i.due_date is not null and i.due_date < ist_today() then 'Overdue'
            else 'Unpaid' end as status
from invoices i left join line_balances lb on lb.invoice_id = i.id
group by i.id;

create or replace function record_payment(p_request_key text, p_invoice uuid, p_amount bigint, p_method text,
                               p_reference text, p_date date, p_actor uuid)
returns uuid language plpgsql as $$
declare v_id uuid; v_family uuid; v_ref text := nullif(trim(coalesce(p_reference, '')), ''); v_no bigint; r record;
begin
  if p_request_key is null or length(p_request_key) < 8 then raise exception 'REQUEST_KEY_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtext('pay:' || p_request_key));
  select id into v_id from payments where request_key = p_request_key;
  if v_id is not null then return v_id; end if;  -- a repeated save records one payment

  select family_id into v_family from invoices where id = p_invoice for update;
  if v_family is null then raise exception 'INVOICE_NOT_FOUND'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'AMOUNT_NOT_POSITIVE'; end if;
  if p_method is null or (p_method not in ('Cash', 'Direct UPI')
     and not exists (select 1 from academy_settings where p_method = any(payment_methods))) then raise exception 'METHOD_INVALID'; end if;
  if p_method = 'Direct UPI' and v_ref is null then raise exception 'UPI_REFERENCE_REQUIRED'; end if;
  if p_date is null or p_date > ist_today() then raise exception 'PAYMENT_DATE_INVALID'; end if;
  if v_ref is not null then
    perform pg_advisory_xact_lock(hashtext('ref:' || lower(v_ref)));
    if exists (select 1 from payments p where lower(p.reference) = lower(v_ref)
               and not exists (select 1 from payment_reversals r2 where r2.payment_id = p.id)) then
      raise exception 'REFERENCE_IN_USE';
    end if;
  end if;

  insert into payments(family_id, invoice_id, amount, method, reference, payment_date, recorded_by, request_key)
  values (v_family, p_invoice, p_amount, p_method, v_ref, p_date, p_actor, p_request_key) returning id into v_id;

  for r in select * from plan_allocation(p_invoice, p_amount) loop
    insert into payment_allocations(payment_id, invoice_item_id, family_id, amount) values (v_id, r.o_item, v_family, r.o_amount);
  end loop;

  v_no := next_number('receipt', 'all');
  insert into receipts(payment_id, number, snapshot)
  values (v_id, 'RCT-' || lpad(v_no::text, 6, '0'), build_receipt_snapshot(v_id));

  insert into audit_logs(actor_id, action, table_name, row_id, after)
  values (p_actor, 'payment.record', 'payments', v_id,
          jsonb_build_object('invoice_id', p_invoice, 'amount', p_amount, 'method', p_method, 'reference', v_ref, 'payment_date', p_date));
  return v_id;
end $$;
