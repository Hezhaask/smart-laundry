-- Smart Laundry: schema. One Supabase project = one laundry business.
-- Money is always recorded in the ledger tables (payments, expenses), which are append-only.

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ---------------------------------------------------------------- helpers
create or replace function normalize_phone(p text) returns text
language plpgsql immutable set search_path = public as $$
declare d text;
begin
  if p is null or btrim(p) = '' then return null; end if;
  d := translate(p, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  d := regexp_replace(d, '[^0-9+]', '', 'g');
  if d like '+%' then d := substr(d, 2);
  elsif d like '00%' then d := substr(d, 3);
  elsif d like '0%' then d := '964' || substr(d, 2);
  elsif d ~ '^7[0-9]{9}$' then d := '964' || d;
  end if;
  d := regexp_replace(d, '[^0-9]', '', 'g');
  if d like '9640%' then d := '964' || substr(d, 5); end if;
  if d like '964%' then
    -- Iraqi mobiles: 964 7XX XXX XXXX. Landlines: 964 + area code + number.
    if d ~ '^9647' and d !~ '^9647[3-9][0-9]{8}$' then raise exception 'invalid_phone'; end if;
    if d !~ '^964[1-9][0-9]{7,9}$' then raise exception 'invalid_phone'; end if;
  elsif d !~ '^[1-9][0-9]{7,14}$' then raise exception 'invalid_phone';
  end if;
  return '+' || d;
end $$;

-- ---------------------------------------------------------------- settings
create table settings (
  id int primary key default 1 check (id = 1),
  business_name text not null default '' check (length(business_name) <= 120),
  logo text check (logo is null or (logo ~ '^data:image/(png|jpeg|webp);base64,' and length(logo) <= 400000)),
  phones text[] not null default '{}',
  address text not null default '',
  currency_code text not null default 'IQD' check (currency_code ~ '^[A-Z]{3}$'),
  currency_symbol text not null default 'د.ع',
  currency_decimals int not null default 0 check (currency_decimals between 0 and 3),
  default_lang text not null default 'ku' check (default_lang in ('ku','ar','en')),
  timezone text not null default 'Asia/Baghdad',
  tax_enabled boolean not null default false,
  tax_name text not null default '',
  tax_rate numeric(5,2) not null default 0 check (tax_rate between 0 and 100),
  order_prefix text not null default 'L' check (order_prefix ~ '^[A-Za-z0-9]{0,6}$'),
  default_processing_hours int not null default 48 check (default_processing_hours between 1 and 2000),
  express_percent numeric(5,2) not null default 0 check (express_percent between 0 and 500),
  staff_max_discount numeric(5,2) not null default 10 check (staff_max_discount between 0 and 100),
  allow_price_override boolean not null default false,
  pickup_reminder_days int not null default 3 check (pickup_reminder_days between 1 and 365),
  frequent_min_orders int not null default 5 check (frequent_min_orders >= 1),
  loyalty_enabled boolean not null default false,
  loyalty_amount_per_point numeric(14,2) not null default 1000 check (loyalty_amount_per_point > 0),
  loyalty_point_value numeric(14,2) not null default 10 check (loyalty_point_value >= 0),
  receipt jsonb not null default '{"paper":"80mm","show_logo":true,"show_qr":true,"footer":"","terms":""}',
  working_hours jsonb not null default '{}',
  policies text not null default '',
  notify jsonb not null default '{"order_new":true,"order_ready":true,"order_overdue":true,"delivery_scheduled":true,"balance_due":true,"payment_received":true,"low_stock":true,"closing_ready":true,"assigned":true}',
  wa_api_enabled boolean not null default false,
  wa_auto jsonb not null default '{"order_received":false,"order_ready":false,"pickup_reminder":false,"out_for_delivery":false,"delivered":false,"payment_received":false,"balance_reminder":false}',
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- staff
create table profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  full_name text not null default '' check (length(full_name) <= 120),
  phone text,
  role text not null default 'laundry' check (role in ('owner','manager','receptionist','laundry','delivery')),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- customers
create sequence customer_code_seq;
create table customers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default 'C-' || lpad(nextval('customer_code_seq')::text, 5, '0'),
  name text not null check (length(btrim(name)) between 2 and 120),
  phone text not null,
  phone2 text,
  whatsapp text,
  address text not null default '' check (length(address) <= 500),
  notes text not null default '' check (length(notes) <= 2000),
  status text not null default 'active' check (status in ('active','vip','inactive','blocked')),
  lang text check (lang in ('ku','ar','en')),
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  loyalty_points int not null default 0 check (loyalty_points >= 0),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index customers_phone_unique on customers(phone) where deleted_at is null;
create index customers_name_trgm on customers using gin (name gin_trgm_ops);
create index customers_phone_trgm on customers using gin (phone gin_trgm_ops);

-- ---------------------------------------------------------------- catalogue
create table garments (
  id uuid primary key default gen_random_uuid(),
  name_ku text not null check (btrim(name_ku) <> ''), name_ar text not null default '', name_en text not null default '',
  active boolean not null default true, sort int not null default 0, created_at timestamptz not null default now()
);
create table services (
  id uuid primary key default gen_random_uuid(),
  name_ku text not null check (btrim(name_ku) <> ''), name_ar text not null default '', name_en text not null default '',
  category text not null default 'other' check (category in ('wash','dry_clean','iron','steam_iron','household','special','other')),
  description text not null default '',
  price numeric(14,2) not null default 0 check (price >= 0),
  processing_hours int not null default 48 check (processing_hours between 1 and 2000),
  active boolean not null default true, sort int not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table service_prices (
  service_id uuid not null references services(id) on delete cascade,
  garment_id uuid not null references garments(id) on delete cascade,
  price numeric(14,2) not null check (price >= 0),
  primary key (service_id, garment_id)
);
create table order_statuses (
  key text primary key check (key ~ '^[a-z0-9_]{2,40}$'),
  name_ku text not null check (btrim(name_ku) <> ''), name_ar text not null default '', name_en text not null default '',
  kind text not null default 'open' check (kind in ('open','ready','out','delivered','cancelled')),
  color text not null default '#64748b' check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort int not null default 0, active boolean not null default true,
  is_system boolean not null default false
);

-- ---------------------------------------------------------------- orders
create sequence order_no_seq;
create table orders (
  id uuid primary key default gen_random_uuid(),
  seq bigint not null unique default nextval('order_no_seq'),
  order_no text not null unique,
  qr_token uuid not null unique default gen_random_uuid(),
  client_token uuid unique,
  fingerprint text not null default '',
  customer_id uuid not null references customers(id),
  status text not null default 'received' references order_statuses(key),
  received_at timestamptz not null default now(),
  due_at timestamptz not null,
  ready_at timestamptz, delivered_at timestamptz, cancelled_at timestamptz,
  express boolean not null default false,
  subtotal numeric(14,2) not null default 0,
  discount_type text not null default 'amount' check (discount_type in ('amount','percent')),
  discount_value numeric(14,2) not null default 0 check (discount_value >= 0),
  discount_amount numeric(14,2) not null default 0,
  loyalty_discount numeric(14,2) not null default 0,
  express_fee numeric(14,2) not null default 0,
  extra_charges numeric(14,2) not null default 0 check (extra_charges >= 0),
  extra_note text not null default '',
  delivery_fee numeric(14,2) not null default 0,
  adjustment numeric(14,2) not null default 0 check (adjustment >= 0), -- price reduced by a compensating refund
  tax_rate numeric(5,2) not null default 0,
  tax_amount numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0 check (total >= 0),
  paid numeric(14,2) not null default 0,         -- maintained from the payments ledger only
  instructions text not null default '' check (length(instructions) <= 2000),
  assigned_to uuid references profiles(id),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_customer on orders(customer_id, received_at desc);
create index orders_status on orders(status, due_at);
create index orders_received on orders(received_at desc);
create index orders_assigned on orders(assigned_to);

create table order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  service_id uuid references services(id) on delete set null,
  garment_id uuid references garments(id) on delete set null,
  service_name jsonb not null, garment_name jsonb,
  qty numeric(10,2) not null check (qty > 0 and qty <= 10000),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  line_total numeric(14,2) not null,
  note text not null default '' check (length(note) <= 500),
  sort int not null default 0
);
create index order_items_order on order_items(order_id);
create index order_items_service on order_items(service_id);

create table order_status_history (
  id bigint generated always as identity primary key,
  order_id uuid not null references orders(id) on delete cascade,
  from_status text, to_status text not null,
  note text not null default '',
  changed_by uuid references profiles(id),
  changed_by_name text not null default '',
  created_at timestamptz not null default now()
);
create index osh_order on order_status_history(order_id, id);

-- ---------------------------------------------------------------- money ledger (append-only)
-- cash_delta   : effect on real money held by the business
-- order_delta  : effect on what the customer has paid towards the order
-- credit_delta : effect on the customer's stored credit
create sequence payment_no_seq;
create table payments (
  id uuid primary key default gen_random_uuid(),
  receipt_no text not null unique default 'P-' || lpad(nextval('payment_no_seq')::text, 6, '0'),
  client_token uuid unique,
  customer_id uuid not null references customers(id),
  order_id uuid references orders(id),
  kind text not null check (kind in ('payment','refund','credit_in','credit_out','credit_apply','credit_return','reversal')),
  method text not null check (method in ('cash','card','bank','other','credit')),
  amount numeric(14,2) not null check (amount > 0),
  cash_delta numeric(14,2) not null default 0,
  order_delta numeric(14,2) not null default 0,
  credit_delta numeric(14,2) not null default 0,
  reversal_of uuid unique references payments(id),
  adjusts_price boolean not null default false, -- compensating refund: the order total drops too
  note text not null default '' check (length(note) <= 500),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  check (order_delta = 0 or order_id is not null)
);
create index payments_order on payments(order_id);
create index payments_customer on payments(customer_id, created_at desc);
create index payments_created on payments(created_at desc);

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''), phone text, address text not null default '', notes text not null default '',
  active boolean not null default true, created_at timestamptz not null default now()
);
create table expenses (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('detergents','electricity','water','rent','salaries','maintenance','transport','supplies','other')),
  amount numeric(14,2) not null check (amount <> 0), -- negative only on reversals
  method text not null default 'cash' check (method in ('cash','card','bank','other')),
  note text not null default '' check (length(note) <= 500),
  supplier_id uuid references suppliers(id),
  spent_on date not null,
  reversal_of uuid unique references expenses(id),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  check (amount > 0 or reversal_of is not null)
);
create index expenses_date on expenses(spent_on desc);

create table inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  category text not null default 'other' check (category in ('detergent','softener','chemical','packaging','hanger','other')),
  unit text not null default '', stock numeric(14,3) not null default 0 check (stock >= 0),
  min_stock numeric(14,3) not null default 0 check (min_stock >= 0),
  last_cost numeric(14,2) not null default 0, active boolean not null default true,
  created_at timestamptz not null default now()
);
create table inventory_txns (
  id bigint generated always as identity primary key,
  item_id uuid not null references inventory_items(id),
  type text not null check (type in ('purchase','usage','adjust')),
  qty numeric(14,3) not null check (qty <> 0),
  unit_cost numeric(14,2) not null default 0, total_cost numeric(14,2) not null default 0,
  supplier_id uuid references suppliers(id), expense_id uuid references expenses(id),
  note text not null default '', created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);
create index inv_txn_item on inventory_txns(item_id, id desc);

create table loyalty_txns (
  id bigint generated always as identity primary key,
  customer_id uuid not null references customers(id), order_id uuid references orders(id),
  points int not null check (points <> 0), reason text not null check (reason in ('earned','redeemed','returned','manual')),
  note text not null default '', created_by uuid references profiles(id), created_at timestamptz not null default now()
);
create unique index loyalty_once on loyalty_txns(order_id, reason) where reason in ('earned','redeemed');

create table closings (
  day date primary key,
  summary jsonb not null, expected_cash numeric(14,2) not null, counted_cash numeric(14,2) not null,
  difference numeric(14,2) not null, note text not null default '',
  closed_by uuid references profiles(id), created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- pickup & delivery
create table deliveries (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id), order_id uuid references orders(id),
  type text not null check (type in ('pickup','delivery')),
  address text not null default '', scheduled_at timestamptz not null,
  employee_id uuid references profiles(id),
  fee numeric(14,2) not null default 0 check (fee >= 0),
  status text not null default 'scheduled' check (status in ('scheduled','en_route','completed','failed','cancelled')),
  notes text not null default '', completed_at timestamptz,
  created_by uuid references profiles(id), created_at timestamptz not null default now()
);
create index deliveries_sched on deliveries(scheduled_at);
create index deliveries_emp on deliveries(employee_id, status);
create index deliveries_order on deliveries(order_id);

-- ---------------------------------------------------------------- communication
create table message_templates (
  key text not null check (key ~ '^[a-z0-9_]{2,40}$'),
  lang text not null check (lang in ('ku','ar','en')),
  body text not null check (length(btrim(body)) between 1 and 1000),
  wa_template_name text check (wa_template_name is null or (wa_template_name ~ '^[a-z0-9_]+$' and length(wa_template_name) <= 512)),
  wa_template_lang text, wa_params text[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (key, lang)
);
create table messages (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references customers(id), order_id uuid references orders(id),
  direction text not null default 'out' check (direction in ('out','in')),
  channel text not null default 'whatsapp' check (channel in ('whatsapp','sms')),
  mode text not null check (mode in ('click_to_chat','cloud_api')),
  template_key text, lang text, to_phone text not null, body text not null default '',
  has_document boolean not null default false,
  -- link_opened: the chat was opened on the employee's device. It says nothing about sending.
  status text not null check (status in ('link_opened','queued','sending','accepted','sent','delivered','read','failed','received')),
  provider_message_id text unique, error text,
  dedupe_key text unique,
  sent_at timestamptz, delivered_at timestamptz, read_at timestamptz,
  created_by uuid references profiles(id), created_at timestamptz not null default now(),
  check (mode = 'cloud_api' or status = 'link_opened')
);
create index messages_customer on messages(customer_id, created_at desc);
create index messages_order on messages(order_id);
create index messages_queue on messages(status) where status = 'queued';

create table notifications (
  id bigint generated always as identity primary key,
  type text not null, order_id uuid references orders(id) on delete cascade, customer_id uuid references customers(id) on delete cascade,
  data jsonb not null default '{}', roles text[] not null default '{owner,manager,receptionist}',
  user_id uuid references profiles(id), dedupe_key text unique, pushed_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_created on notifications(id desc);
create table notification_reads (
  user_id uuid primary key references profiles(id) on delete cascade, last_read_id bigint not null default 0
);
create table push_subscriptions (
  endpoint text primary key check (endpoint ~ '^https://'), user_id uuid not null references profiles(id) on delete cascade,
  p256dh text not null, auth text not null, lang text not null default 'ku', created_at timestamptz not null default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(), actor uuid, actor_name text not null default '',
  action text not null, entity text not null, entity_id text not null default '',
  changes jsonb not null default '{}'
);
create index audit_at on audit_log(id desc);
create index audit_entity on audit_log(entity, entity_id);
