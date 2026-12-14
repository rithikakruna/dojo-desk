-- DOJO DESK schema v1 (PRD v4.1 section 6). PostgreSQL; money in whole paise; times UTC; business dates Asia/Kolkata.
-- No cascading deletes anywhere.

create schema if not exists app_auth;

-- ---------------------------------------------------------------- auth (stands in for Supabase Auth's own tables)
create table app_auth.users (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  email text unique,
  phone text unique,
  password_hash text,
  totp_secret_enc text,
  recovery_codes text[] not null default '{}',
  failed_count int not null default 0,
  locked_until timestamptz
);
create table app_auth.sessions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  token_hash text not null unique,
  user_id uuid not null references app_auth.users(id),
  role text not null check (role in ('master','parent')),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index on app_auth.sessions(user_id);
create table app_auth.otp_challenges (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  phone text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  consumed_at timestamptz
);
create index on app_auth.otp_challenges(phone, created_at);
create table app_auth.rate_events (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  bucket text not null
);
create index on app_auth.rate_events(bucket, created_at);

-- ---------------------------------------------------------------- helpers
create function ist_today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create function forbid_change() returns trigger language plpgsql as $$
begin
  raise exception 'IMMUTABLE_RECORD' using detail = tg_table_name;
end $$;

-- ---------------------------------------------------------------- 6.1 people and families
create table academies (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  display_name text not null,
  legal_name text,
  gst_status text not null default 'unconfirmed' check (gst_status in ('unconfirmed')),
  gstin text check (gstin is null),  -- GST is UNCONFIRMED: nothing may be stored or shown until decided
  address text,
  contact text,
  logo_path text,
  singleton boolean not null default true unique check (singleton)
);

create table academy_settings (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  academy_id uuid not null unique references academies(id),
  lead_days int not null default 5 check (lead_days between 0 and 28),
  grace_days int check (grace_days >= 0),
  reminder_schedule int[] not null default '{-5,0,3,7}',
  reminder_schedule_confirmed boolean not null default false,
  default_billing_rules jsonb not null default '{}',
  upi_id text,
  sender_name text,
  email_fallback_on boolean not null default false,
  invoicing_on boolean not null default false,
  reminders_on boolean not null default false
);

create table master_profiles (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  auth_user_id uuid not null unique references app_auth.users(id),
  academy_id uuid not null references academies(id),
  name text not null
);
create unique index master_profiles_one_row on master_profiles((true));

create table guardians (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  auth_user_id uuid unique references app_auth.users(id),
  name text not null check (length(trim(name)) > 0),
  mobile text not null unique check (mobile ~ '^\+91[6-9][0-9]{9}$'),
  email text,
  preferred_language text check (preferred_language in ('en','ta')),
  channel_preferences text not null default 'whatsapp' check (channel_preferences in ('whatsapp','sms','email','none'))
);
create index on guardians(mobile);

create table belt_levels (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null unique,
  sort_order int not null unique
);

create table students (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  admission_no text not null unique check (length(trim(admission_no)) > 0),
  name text not null check (length(trim(name)) > 0),
  admission_date date not null,
  status text not null default 'Active' check (status in ('Active','Inactive','On Hold')),
  due_day int not null check (due_day between 1 and 31),
  bill_when_not_active boolean not null default false,
  date_of_birth date,
  gender text,
  address text,
  emergency_contact text,
  photo_path text,
  current_belt_id uuid references belt_levels(id)
);
create index on students(name);
create index on students(status);

create table student_status_history (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  student_id uuid not null references students(id),
  status text not null check (status in ('Active','Inactive','On Hold')),
  from_date date not null,
  changed_by uuid references master_profiles(id)
);
create index on student_status_history(student_id);

create table families (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  family_code text not null unique
);

create table family_memberships (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  family_id uuid not null references families(id),
  student_id uuid not null references students(id),
  from_date date not null,
  to_date date,
  check (to_date is null or to_date >= from_date)
);
create unique index family_memberships_one_open on family_memberships(student_id) where to_date is null;
create index on family_memberships(family_id);

create table guardian_student_links (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  guardian_id uuid not null references guardians(id),
  student_id uuid not null references students(id),
  relationship text,
  portal_access boolean not null default false,
  revoked_at timestamptz
);
create unique index guardian_links_one_open on guardian_student_links(guardian_id, student_id) where revoked_at is null;
create index on guardian_student_links(student_id);

create table student_notes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  student_id uuid not null references students(id),
  type text not null check (type in ('note','achievement')),
  text text not null check (length(trim(text)) > 0)
);
create index on student_notes(student_id);

-- ---------------------------------------------------------------- 6.2 classes, attendance, grading, calendar
create table batches (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null unique check (length(trim(name)) > 0),
  capacity int check (capacity > 0),
  active boolean not null default true
);
create index on batches(active);

create table batch_schedules (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  batch_id uuid not null references batches(id),
  weekday int not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  unique (batch_id, weekday, start_time),
  check (end_time > start_time)
);

create table student_batch_history (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  student_id uuid not null references students(id),
  batch_id uuid not null references batches(id),
  from_date date not null,
  to_date date
);
create unique index student_batch_one_open on student_batch_history(student_id) where to_date is null;
create index on student_batch_history(batch_id);

create table attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  batch_id uuid not null references batches(id),
  session_date date not null,
  start_time time not null,
  state text not null check (state in ('Saved','Cancelled')),
  saved_by uuid references master_profiles(id),
  saved_at timestamptz,
  unique (batch_id, session_date, start_time)
);
create index on attendance_sessions(session_date);

create table attendance_records (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  session_id uuid not null references attendance_sessions(id),
  student_id uuid not null references students(id),
  status text not null check (status in ('Present','Absent','Leave','Late')),
  unique (session_id, student_id)
);
create index on attendance_records(student_id);

create table grading_records (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  student_id uuid not null references students(id),
  from_belt_id uuid references belt_levels(id),
  to_belt_id uuid references belt_levels(id),
  exam_date date not null,
  result text check (result in ('Passed','Not passed')),
  certificate_ref text,
  certificate_path text,
  eligibility_notes text
);
create index on grading_records(student_id);
create index on grading_records(exam_date);

create table calendar_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  title text not null check (length(trim(title)) > 0),
  type text not null check (type in ('event','grading','reminder','holiday','other')),
  starts_at timestamptz not null,
  ends_at timestamptz,
  check (ends_at is null or ends_at > starts_at)
);
create index on calendar_events(starts_at);

-- ---------------------------------------------------------------- 6.3 fees and payments
create table fee_categories (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null unique,
  type text not null check (type in ('Monthly Tuition','Grading/Examination','Uniform','Equipment','Other'))
);

create table student_fee_settings (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  student_id uuid not null references students(id),
  category_id uuid not null references fee_categories(id),
  amount bigint not null check (amount >= 0),
  effective_from date not null,
  unique (student_id, category_id, effective_from)
);
create index on student_fee_settings(student_id);

create table number_sequences (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null,
  period text not null,
  next_value bigint not null,
  unique (kind, period)
);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  family_id uuid not null references families(id),
  number text not null unique,
  kind text not null check (kind in ('tuition','charge','opening')),
  billing_month date check (billing_month is null or extract(day from billing_month) = 1),
  due_date date,
  cancelled_at timestamptz,
  cancelled_by uuid references master_profiles(id),
  cancel_reason text,
  unique (id, family_id),
  check ((kind = 'opening') = (due_date is null)),
  check (kind <> 'tuition' or billing_month is not null),
  check ((cancelled_at is null) = (cancel_reason is null))
);
create unique index invoices_one_tuition_per_month on invoices(family_id, billing_month) where kind = 'tuition' and cancelled_at is null;
create index on invoices(family_id);
create index on invoices(due_date);

create table invoice_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  invoice_id uuid not null,
  family_id uuid not null,
  student_id uuid not null references students(id),
  category_id uuid not null references fee_categories(id),
  billing_month date,
  amount bigint not null check (amount >= 0),
  is_tuition boolean not null,
  voided_at timestamptz,
  foreign key (invoice_id, family_id) references invoices(id, family_id),
  unique (id, family_id),
  check (not is_tuition or billing_month is not null)
);
create unique index invoice_items_one_tuition on invoice_items(student_id, billing_month) where is_tuition and voided_at is null;
create index on invoice_items(invoice_id);
create index on invoice_items(student_id);

create table payments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  family_id uuid not null references families(id),
  invoice_id uuid not null,
  amount bigint not null check (amount > 0),
  method text not null check (method in ('Cash','Direct UPI')),
  reference text,
  payment_date date not null,
  recorded_by uuid not null references master_profiles(id),
  request_key text not null unique,
  foreign key (invoice_id, family_id) references invoices(id, family_id),
  unique (id, family_id),
  check (method <> 'Direct UPI' or length(trim(coalesce(reference,''))) > 0)
);
create index on payments(family_id);
create index on payments(payment_date);
create index on payments(lower(reference));

create table payment_reversals (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  payment_id uuid not null unique references payments(id),
  amount bigint not null check (amount > 0),
  reason text not null check (length(trim(reason)) > 0),
  reversed_by uuid not null references master_profiles(id),
  request_key text not null unique
);

create table payment_allocations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  payment_id uuid not null,
  invoice_item_id uuid not null,
  family_id uuid not null,
  amount bigint not null,
  reversal_id uuid references payment_reversals(id),
  foreign key (payment_id, family_id) references payments(id, family_id),
  foreign key (invoice_item_id, family_id) references invoice_items(id, family_id),
  check ((reversal_id is null and amount > 0) or (reversal_id is not null and amount < 0))
);
create unique index allocations_one_per_line on payment_allocations(payment_id, invoice_item_id) where reversal_id is null;
create unique index allocations_one_per_reversal_line on payment_allocations(reversal_id, invoice_item_id) where reversal_id is not null;
create index on payment_allocations(payment_id);
create index on payment_allocations(invoice_item_id);

create table receipts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  payment_id uuid not null unique references payments(id),
  number text not null unique,
  snapshot jsonb not null,
  pdf_path text
);

-- ---------------------------------------------------------------- 6.4 messages, import, audit, jobs
create table notifications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  guardian_id uuid not null references guardians(id),
  invoice_id uuid references invoices(id),
  payment_id uuid references payments(id),
  type text not null,
  scheduled_date date not null,
  language text not null check (language in ('en','ta')),
  content jsonb not null default '{}',
  unique (guardian_id, invoice_id, type, scheduled_date),
  unique (guardian_id, payment_id, type)
);
create index on notifications(guardian_id);
create index on notifications(scheduled_date);

create table notification_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  notification_id uuid not null references notifications(id),
  channel text not null check (channel in ('whatsapp','sms','email','test')),
  provider_message_id text,
  status text not null check (status in ('queued','sent','delivered','failed','test-recorded')),
  error text,
  unique (channel, provider_message_id)
);
create index on notification_delivery_logs(notification_id);

create table import_jobs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('students','money')),
  file_name text not null,
  file_hash text not null,
  mapping jsonb not null default '{}',
  counts jsonb not null default '{}',
  control_totals jsonb,
  status text not null check (status in ('validated','confirmed','activated','discarded')),
  activated_at timestamptz,
  activated_by uuid references master_profiles(id)
);
create unique index import_jobs_confirm_once on import_jobs(kind, file_hash) where status in ('confirmed','activated');
create index on import_jobs(file_hash);

create table import_rows (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references import_jobs(id),
  sheet text not null,
  row_number int not null,
  data jsonb not null,
  errors jsonb,
  result text not null check (result in ('valid','error','duplicate','imported','skipped','staged','activated','history')),
  unique (job_id, sheet, row_number)
);

create table imported_invoices (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  import_row_id uuid not null unique references import_rows(id),
  family_id uuid not null references families(id),
  student_id uuid references students(id),
  old_ref text,
  month date,
  amount bigint not null,
  due_date date,
  note text
);
create index on imported_invoices(family_id);

create table imported_payments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  import_row_id uuid not null unique references import_rows(id),
  family_id uuid not null references families(id),
  student_id uuid references students(id),
  payment_date date not null,
  amount bigint not null,
  method_as_written text,
  reference text,
  month date,
  note text
);
create index on imported_payments(family_id);

create table job_runs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job text not null,
  run_date date not null,
  status text not null check (status in ('running','succeeded','failed','missed','skipped')),
  error text,
  unique (job, run_date)
);

create table audit_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  actor_id uuid,
  action text not null,
  table_name text not null,
  row_id uuid,
  before jsonb,
  after jsonb
);
create index on audit_logs(table_name, row_id);
create index on audit_logs(created_at);

-- ---------------------------------------------------------------- immutability (8.3)
create trigger payments_immutable before update or delete on payments for each row execute function forbid_change();
create trigger allocations_immutable before update or delete on payment_allocations for each row execute function forbid_change();
create trigger reversals_immutable before update or delete on payment_reversals for each row execute function forbid_change();
create trigger audit_immutable before update or delete on audit_logs for each row execute function forbid_change();
create trigger status_history_immutable before update or delete on student_status_history for each row execute function forbid_change();
create trigger imported_invoices_immutable before update or delete on imported_invoices for each row execute function forbid_change();
create trigger imported_payments_immutable before update or delete on imported_payments for each row execute function forbid_change();
create trigger receipts_no_delete before delete on receipts for each row execute function forbid_change();
create trigger invoices_no_delete before delete on invoices for each row execute function forbid_change();
create trigger invoice_items_no_delete before delete on invoice_items for each row execute function forbid_change();

create function receipts_pdf_once() returns trigger language plpgsql as $$
begin
  if old.pdf_path is null and new.pdf_path is not null
     and (new.payment_id, new.number, new.snapshot, new.created_at) is not distinct from (old.payment_id, old.number, old.snapshot, old.created_at) then
    return new;
  end if;
  raise exception 'IMMUTABLE_RECORD' using detail = 'receipts';
end $$;
create trigger receipts_pdf_once before update on receipts for each row execute function receipts_pdf_once();

create function invoices_cancel_only() returns trigger language plpgsql as $$
begin
  if old.cancelled_at is null and new.cancelled_at is not null
     and (new.family_id, new.number, new.kind, new.billing_month, new.due_date, new.created_at)
         is not distinct from (old.family_id, old.number, old.kind, old.billing_month, old.due_date, old.created_at) then
    return new;
  end if;
  raise exception 'IMMUTABLE_RECORD' using detail = 'invoices';
end $$;
create trigger invoices_cancel_only before update on invoices for each row execute function invoices_cancel_only();

create function invoice_items_void_only() returns trigger language plpgsql as $$
begin
  if old.voided_at is null and new.voided_at is not null
     and (new.invoice_id, new.family_id, new.student_id, new.category_id, new.billing_month, new.amount, new.is_tuition, new.created_at)
         is not distinct from (old.invoice_id, old.family_id, old.student_id, old.category_id, old.billing_month, old.amount, old.is_tuition, old.created_at) then
    return new;
  end if;
  raise exception 'IMMUTABLE_RECORD' using detail = 'invoice_items';
end $$;
create trigger invoice_items_void_only before update on invoice_items for each row execute function invoice_items_void_only();

-- billed students belonged to the family on the billing date (6.3)
create function invoice_items_member_check() returns trigger language plpgsql as $$
begin
  if not exists (
    select 1 from family_memberships m
    where m.student_id = new.student_id and m.family_id = new.family_id
      and m.from_date <= ist_today() and (m.to_date is null or m.to_date > ist_today())
  ) then
    raise exception 'STUDENT_NOT_IN_FAMILY';
  end if;
  return new;
end $$;
create trigger invoice_items_member_check before insert on invoice_items for each row execute function invoice_items_member_check();

-- ---------------------------------------------------------------- derived balances (6.7)
create view line_balances with (security_invoker = true) as
select ii.id as item_id, ii.invoice_id, ii.family_id, ii.student_id, ii.category_id, ii.billing_month,
       ii.amount, ii.is_tuition, ii.created_at,
       coalesce(a.net, 0)::bigint as paid,
       (case when i.cancelled_at is not null or ii.voided_at is not null then 0 else ii.amount - coalesce(a.net, 0) end)::bigint as balance,
       case when i.cancelled_at is not null or ii.voided_at is not null then 'Cancelled'
            when ii.amount - coalesce(a.net, 0) = 0 then 'Paid'
            when coalesce(a.net, 0) > 0 then 'Partial'
            else 'Pending' end as status
from invoice_items ii
join invoices i on i.id = ii.invoice_id
left join (select invoice_item_id, sum(amount) as net from payment_allocations group by invoice_item_id) a on a.invoice_item_id = ii.id;

create view invoice_summaries with (security_invoker = true) as
select i.id, i.created_at, i.family_id, i.number, i.kind, i.billing_month, i.due_date, i.cancelled_at, i.cancel_reason,
       coalesce(sum(lb.amount), 0)::bigint as total,
       coalesce(sum(lb.paid), 0)::bigint as paid,
       coalesce(sum(lb.balance), 0)::bigint as balance,
       case when i.cancelled_at is not null then 'Cancelled'
            when coalesce(sum(lb.balance), 0) = 0 then 'Paid'
            when coalesce(sum(lb.paid), 0) > 0 then 'Partial'
            else 'Pending' end as status
from invoices i left join line_balances lb on lb.invoice_id = i.id
group by i.id;

-- ---------------------------------------------------------------- deferred integrity checks for money (6.3)
create function check_payment_integrity(p_payment uuid) returns void language plpgsql as $$
declare v_amount bigint; v_sum bigint; v_rev record;
begin
  select amount into v_amount from payments where id = p_payment;
  select coalesce(sum(amount), 0) into v_sum from payment_allocations where payment_id = p_payment and reversal_id is null;
  if v_sum <> v_amount then raise exception 'ALLOCATION_SUM_MISMATCH'; end if;
  if exists (select 1 from payment_allocations a join payments p on p.id = a.payment_id
             join invoice_items ii on ii.id = a.invoice_item_id
             where a.payment_id = p_payment and ii.invoice_id <> p.invoice_id) then
    raise exception 'ALLOCATION_OTHER_INVOICE';
  end if;
  for v_rev in select id, amount from payment_reversals where payment_id = p_payment loop
    select coalesce(sum(amount), 0) into v_sum from payment_allocations where reversal_id = v_rev.id;
    if -v_sum <> v_rev.amount then raise exception 'REVERSAL_SUM_MISMATCH'; end if;
  end loop;
  if exists (select 1 from line_balances lb join payment_allocations a on a.invoice_item_id = lb.item_id
             where a.payment_id = p_payment and (lb.paid < 0 or lb.paid > lb.amount)) then
    raise exception 'LINE_PAID_OUT_OF_RANGE';
  end if;
  if exists (select 1 from payment_allocations a join invoice_items ii on ii.id = a.invoice_item_id
             join invoices i on i.id = ii.invoice_id
             where a.payment_id = p_payment and a.reversal_id is null
               and (i.cancelled_at is not null or ii.voided_at is not null)) then
    raise exception 'INVOICE_CANCELLED';
  end if;
end $$;

create function trg_check_allocation() returns trigger language plpgsql as $$
begin perform check_payment_integrity(new.payment_id); return null; end $$;
create constraint trigger payment_allocations_integrity after insert on payment_allocations
  deferrable initially deferred for each row execute function trg_check_allocation();

create function trg_check_payment() returns trigger language plpgsql as $$
begin perform check_payment_integrity(new.id); return null; end $$;
create constraint trigger payments_integrity after insert on payments
  deferrable initially deferred for each row execute function trg_check_payment();

create function trg_check_reversal() returns trigger language plpgsql as $$
begin
  if new.amount <> (select amount from payments where id = new.payment_id) then raise exception 'REVERSAL_AMOUNT_MISMATCH'; end if;
  perform check_payment_integrity(new.payment_id); return null;
end $$;
create constraint trigger payment_reversals_integrity after insert on payment_reversals
  deferrable initially deferred for each row execute function trg_check_reversal();

-- ---------------------------------------------------------------- money functions (7.2: one function, all or nothing, row locks, audit inside)
create function next_number(p_kind text, p_period text) returns bigint language plpgsql as $$
declare v bigint;
begin
  insert into number_sequences(kind, period, next_value) values (p_kind, p_period, 2)
  on conflict (kind, period) do update set next_value = number_sequences.next_value + 1
  returning next_value - 1 into v;
  return v;
end $$;

-- Section 4.5 allocation. Refuses anything the approved rules do not cover.
create function plan_allocation(p_invoice uuid, p_amount bigint)
returns table (o_item uuid, o_student uuid, o_amount bigint) language plpgsql as $$
declare v_bal bigint; v_children int; v_left bigint; r record;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'AMOUNT_NOT_POSITIVE'; end if;
  if not exists (select 1 from invoices where id = p_invoice) then raise exception 'INVOICE_NOT_FOUND'; end if;
  if exists (select 1 from invoices where id = p_invoice and cancelled_at is not null) then raise exception 'INVOICE_CANCELLED'; end if;
  select coalesce(sum(lb.balance), 0), count(distinct lb.student_id) filter (where lb.balance > 0)
    into v_bal, v_children from line_balances lb where lb.invoice_id = p_invoice;
  if v_bal = 0 then raise exception 'NOTHING_DUE'; end if;
  if p_amount > v_bal then raise exception 'AMOUNT_ABOVE_BALANCE' using detail = v_bal::text; end if;
  if p_amount = v_bal then
    return query select lb.item_id, lb.student_id, lb.balance from line_balances lb
      where lb.invoice_id = p_invoice and lb.balance > 0 order by lb.billing_month nulls last, lb.created_at;
    return;
  end if;
  if v_children > 1 then raise exception 'SIBLING_PART_PAYMENT'; end if;
  v_left := p_amount;
  for r in select lb.item_id, lb.student_id, lb.balance from line_balances lb
           where lb.invoice_id = p_invoice and lb.balance > 0 order by lb.billing_month nulls last, lb.created_at loop
    exit when v_left = 0;
    o_item := r.item_id; o_student := r.student_id; o_amount := least(r.balance, v_left);
    v_left := v_left - o_amount;
    return next;
  end loop;
end $$;

create function build_receipt_snapshot(p_payment uuid) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'academy', (select jsonb_build_object('display_name', display_name, 'address', address, 'contact', contact) from academies limit 1),
    'payment_date', p.payment_date, 'amount', p.amount, 'method', p.method, 'reference', p.reference,
    'invoice_number', i.number, 'invoice_kind', i.kind, 'billing_month', i.billing_month,
    'family_balance_after', (select balance from invoice_summaries where id = i.id),
    'lines', (select jsonb_agg(jsonb_build_object(
                'student_id', s.id, 'student_name', s.name, 'admission_no', s.admission_no,
                'share', a.amount, 'balance_after',
                (select coalesce(sum(lb.balance), 0) from line_balances lb where lb.invoice_id = i.id and lb.student_id = s.id))
                order by s.name)
              from (select ii.student_id, sum(a2.amount) as amount from payment_allocations a2
                    join invoice_items ii on ii.id = a2.invoice_item_id
                    where a2.payment_id = p.id and a2.reversal_id is null group by ii.student_id) a
              join students s on s.id = a.student_id),
    'guardians', (select coalesce(jsonb_agg(distinct jsonb_build_object('guardian_id', g.id, 'name', g.name, 'student_id', l.student_id)), '[]')
                  from guardian_student_links l join guardians g on g.id = l.guardian_id
                  where l.revoked_at is null and l.student_id in (select ii.student_id from invoice_items ii where ii.invoice_id = i.id))
  )
  from payments p join invoices i on i.id = p.invoice_id where p.id = p_payment
$$;

create function record_payment(p_request_key text, p_invoice uuid, p_amount bigint, p_method text,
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
  if p_method not in ('Cash', 'Direct UPI') then raise exception 'METHOD_INVALID'; end if;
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

create function reverse_payment(p_request_key text, p_payment uuid, p_reason text, p_actor uuid)
returns uuid language plpgsql as $$
declare v_id uuid; v_pay record;
begin
  if p_request_key is null or length(p_request_key) < 8 then raise exception 'REQUEST_KEY_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtext('rev:' || p_request_key));
  select id into v_id from payment_reversals where request_key = p_request_key;
  if v_id is not null then return v_id; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'REASON_REQUIRED'; end if;

  select * into v_pay from payments where id = p_payment for update;
  if v_pay.id is null then raise exception 'PAYMENT_NOT_FOUND'; end if;
  perform 1 from invoices where id = v_pay.invoice_id for update;
  if exists (select 1 from payment_reversals where payment_id = p_payment) then raise exception 'ALREADY_REVERSED'; end if;

  insert into payment_reversals(payment_id, amount, reason, reversed_by, request_key)
  values (p_payment, v_pay.amount, trim(p_reason), p_actor, p_request_key) returning id into v_id;
  insert into payment_allocations(payment_id, invoice_item_id, family_id, amount, reversal_id)
  select payment_id, invoice_item_id, family_id, -amount, v_id
  from payment_allocations where payment_id = p_payment and reversal_id is null;

  insert into audit_logs(actor_id, action, table_name, row_id, after)
  values (p_actor, 'payment.reverse', 'payment_reversals', v_id,
          jsonb_build_object('payment_id', p_payment, 'amount', v_pay.amount, 'reason', trim(p_reason)));
  return v_id;
end $$;

create function cancel_invoice(p_invoice uuid, p_reason text, p_actor uuid) returns void language plpgsql as $$
declare v_inv record;
begin
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'REASON_REQUIRED'; end if;
  select * into v_inv from invoices where id = p_invoice for update;
  if v_inv.id is null then raise exception 'INVOICE_NOT_FOUND'; end if;
  if v_inv.cancelled_at is not null then raise exception 'ALREADY_CANCELLED'; end if;
  if exists (select 1 from payment_allocations a join invoice_items ii on ii.id = a.invoice_item_id where ii.invoice_id = p_invoice) then
    raise exception 'HAS_PAYMENT_HISTORY';
  end if;
  update invoices set cancelled_at = now(), cancelled_by = p_actor, cancel_reason = trim(p_reason) where id = p_invoice;
  update invoice_items set voided_at = now() where invoice_id = p_invoice;
  insert into audit_logs(actor_id, action, table_name, row_id, before, after)
  values (p_actor, 'invoice.cancel', 'invoices', p_invoice, jsonb_build_object('status', 'open'),
          jsonb_build_object('status', 'Cancelled', 'reason', trim(p_reason)));
end $$;

-- ---------------------------------------------------------------- seed reference data required by the PRD
insert into fee_categories(name, type) values
  ('Monthly Tuition', 'Monthly Tuition'),
  ('Grading/Examination', 'Grading/Examination'),
  ('Uniform', 'Uniform'),
  ('Equipment', 'Equipment'),
  ('Other', 'Other');

-- ---------------------------------------------------------------- row-level security on every table (8.1)
-- The server connects as the table owner. Every other database role (for example Supabase's anon and
-- authenticated roles) gets no policy, so direct table access returns nothing.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  for t in select tablename from pg_tables where schemaname = 'app_auth' loop
    execute format('alter table app_auth.%I enable row level security', t);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema public from anon, authenticated';
    execute 'revoke all on schema app_auth from anon, authenticated';
  end if;
end $$;
