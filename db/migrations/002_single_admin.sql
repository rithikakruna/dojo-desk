-- Single administrator, one student per fee account, Paid / Partially Paid / Unpaid / Overdue statuses,
-- and WhatsApp reminders opened by the administrator.

-- Student status is no longer a feature; its history may be removed together with a deleted student.
drop trigger status_history_immutable on student_status_history;

-- Fees are per student: every student gets their own fee account (the families table is kept internally).
do $$
declare r record; v_fam uuid; n int;
begin
  for r in
    select m.id, m.student_id from family_memberships m
    where m.to_date is null
      and m.family_id in (select family_id from family_memberships where to_date is null group by family_id having count(*) > 1)
      and m.id not in (select distinct on (family_id) id from family_memberships where to_date is null order by family_id, created_at, id)
  loop
    select coalesce(max(substring(family_code from '^FAM-(\d+)$')::int), 0) + 1 into n from families;
    insert into families(family_code) values ('FAM-' || lpad(n::text, 4, '0')) returning id into v_fam;
    update family_memberships set to_date = greatest(ist_today(), from_date) where id = r.id;
    insert into family_memberships(family_id, student_id, from_date) values (v_fam, r.student_id, ist_today());
  end loop;
end $$;

create or replace view line_balances with (security_invoker = true) as
select ii.id as item_id, ii.invoice_id, ii.family_id, ii.student_id, ii.category_id, ii.billing_month,
       ii.amount, ii.is_tuition, ii.created_at,
       coalesce(a.net, 0)::bigint as paid,
       (case when i.cancelled_at is not null or ii.voided_at is not null then 0 else ii.amount - coalesce(a.net, 0) end)::bigint as balance,
       case when i.cancelled_at is not null or ii.voided_at is not null then 'Cancelled'
            when ii.amount - coalesce(a.net, 0) = 0 then 'Paid'
            when coalesce(a.net, 0) > 0 then 'Partially Paid'
            else 'Unpaid' end as status
from invoice_items ii
join invoices i on i.id = ii.invoice_id
left join (select invoice_item_id, sum(amount) as net from payment_allocations group by invoice_item_id) a on a.invoice_item_id = ii.id;

-- Overdue: money still owed after the due date. Paid only when the full amount is received.
create or replace view invoice_summaries with (security_invoker = true) as
select i.id, i.created_at, i.family_id, i.number, i.kind, i.billing_month, i.due_date, i.cancelled_at, i.cancel_reason,
       coalesce(sum(lb.amount), 0)::bigint as total,
       coalesce(sum(lb.paid), 0)::bigint as paid,
       coalesce(sum(lb.balance), 0)::bigint as balance,
       case when i.cancelled_at is not null then 'Cancelled'
            when coalesce(sum(lb.balance), 0) = 0 then 'Paid'
            when i.due_date is not null and i.due_date < ist_today() then 'Overdue'
            when coalesce(sum(lb.paid), 0) > 0 then 'Partially Paid'
            else 'Unpaid' end as status
from invoices i left join line_balances lb on lb.invoice_id = i.id
group by i.id;

-- A WhatsApp reminder opened by the administrator is recorded as "opened", never as sent or delivered.
alter table notification_delivery_logs drop constraint notification_delivery_logs_status_check;
alter table notification_delivery_logs add constraint notification_delivery_logs_status_check
  check (status in ('queued','sent','delivered','failed','test-recorded','opened'));
