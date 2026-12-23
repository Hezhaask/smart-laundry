-- Business logic. Every money or workflow change goes through these functions,
-- which check the caller's role inside the database.

-- ================================================================ identity
create or replace function my_role() returns text
language sql stable security definer set search_path = public as
$$ select role from profiles where id = auth.uid() and active $$;

create or replace function is_role(variadic roles text[]) returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select role from profiles where id = auth.uid() and active) = any(roles), false) $$;

create or replace function require_role(variadic roles text[]) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce((select role from profiles where id = auth.uid() and active) = any(roles), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end $$;

create or replace function my_name() returns text
language sql stable security definer set search_path = public as
$$ select coalesce((select full_name from profiles where id = auth.uid()), '') $$;

create or replace function biz_date(t timestamptz) returns date
language sql stable security definer set search_path = public as
$$ select (t at time zone (select timezone from settings where id = 1))::date $$;

create or replace function money_round(v numeric) returns numeric
language sql stable security definer set search_path = public as
$$ select round(v, (select currency_decimals from settings where id = 1)) $$;

-- New auth users get an inactive profile. Only the very first user becomes the owner.
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare first boolean;
begin
  perform pg_advisory_xact_lock(74201);
  first := not exists (select 1 from profiles);
  insert into profiles(id, full_name, role, active)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'full_name',''), split_part(coalesce(new.email,''),'@',1)),
          case when first then 'owner' else 'laundry' end, first);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

create or replace function guard_profiles() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.phone is distinct from old.phone then new.phone := normalize_phone(new.phone); end if;
  if old.role = 'owner' and old.active and (new.role <> 'owner' or not new.active)
     and not exists (select 1 from profiles where role = 'owner' and active and id <> old.id) then
    raise exception 'last_owner';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger profiles_guard before update on profiles for each row execute function guard_profiles();

-- ================================================================ generic triggers
create or replace function touch_updated() returns trigger language plpgsql set search_path = public as
$$ begin new.updated_at := now(); return new; end $$;
create trigger t_touch before update on settings for each row execute function touch_updated();
create trigger t_touch before update on services for each row execute function touch_updated();
create trigger t_touch before update on orders for each row execute function touch_updated();
create trigger t_touch before update on message_templates for each row execute function touch_updated();

create or replace function customers_clean() returns trigger
language plpgsql set search_path = public as $$
begin
  new.name := regexp_replace(btrim(new.name), '\s+', ' ', 'g');
  if tg_op = 'INSERT' or new.phone is distinct from old.phone then new.phone := normalize_phone(new.phone); end if;
  if tg_op = 'INSERT' or new.phone2 is distinct from old.phone2 then new.phone2 := normalize_phone(new.phone2); end if;
  if tg_op = 'INSERT' or new.whatsapp is distinct from old.whatsapp then new.whatsapp := normalize_phone(new.whatsapp); end if;
  if new.phone is null then raise exception 'invalid_phone'; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger customers_clean before insert or update on customers for each row execute function customers_clean();

create or replace function suppliers_clean() returns trigger language plpgsql set search_path = public as
$$ begin if tg_op = 'INSERT' or new.phone is distinct from old.phone then new.phone := normalize_phone(new.phone); end if; return new; end $$;
create trigger suppliers_clean before insert or update on suppliers for each row execute function suppliers_clean();

create or replace function audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb; d jsonb; k text; rid text;
begin
  o := case when tg_op <> 'INSERT' then to_jsonb(old) - 'logo' - 'updated_at' else '{}'::jsonb end;
  n := case when tg_op <> 'DELETE' then to_jsonb(new) - 'logo' - 'updated_at' else '{}'::jsonb end;
  if tg_op = 'UPDATE' then
    d := '{}';
    for k in select jsonb_object_keys(n) loop
      if n->k is distinct from o->k then d := d || jsonb_build_object(k, jsonb_build_array(o->k, n->k)); end if;
    end loop;
    if d = '{}' then return null; end if;
  else d := case when tg_op = 'INSERT' then n else o end;
  end if;
  rid := coalesce(n->>'id', o->>'id', n->>'key', o->>'key', n->>'service_id', o->>'service_id', n->>'day', '');
  insert into audit_log(actor, actor_name, action, entity, entity_id, changes)
  values (auth.uid(), my_name(), lower(tg_op), tg_table_name, rid, d);
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['settings','profiles','customers','garments','services','service_prices','order_statuses','orders',
    'payments','suppliers','expenses','inventory_items','inventory_txns','loyalty_txns','closings','deliveries','message_templates'] loop
    execute format('create trigger z_audit after insert or update or delete on %I for each row execute function audit_row()', t);
  end loop; end $$;

-- Financial, history and audit rows can never be edited or removed, by anyone using the API.
create or replace function append_only() returns trigger language plpgsql set search_path = public as
$$ begin raise exception 'append_only'; end $$;
do $$ declare t text; begin
  foreach t in array array['payments','expenses','inventory_txns','loyalty_txns','order_status_history','audit_log'] loop
    execute format('create trigger a_append_only before update or delete on %I for each row execute function append_only()', t);
  end loop; end $$;

create or replace function loyalty_apply() returns trigger
language plpgsql security definer set search_path = public as
$$ begin update customers set loyalty_points = loyalty_points + new.points where id = new.customer_id; return null;
   exception when check_violation then raise exception 'not_enough_points'; end $$;
create trigger loyalty_apply after insert on loyalty_txns for each row execute function loyalty_apply();

create or replace function guard_status() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.is_system then raise exception 'system_status'; end if;
    return old;
  end if;
  if old.is_system and (new.key <> old.key or new.kind <> old.kind or not new.is_system or
     (not new.active and old.key in ('received','ready','out_for_delivery','delivered','cancelled'))) then raise exception 'system_status'; end if;
  return new;
end $$;
create trigger guard_status before update or delete on order_statuses for each row execute function guard_status();

-- ================================================================ notifications & messages
create or replace function notify(p_type text, p_order uuid, p_customer uuid, p_data jsonb, p_dedupe text default null,
  p_user uuid default null, p_roles text[] default '{owner,manager,receptionist}') returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce((select (notify->>p_type)::boolean from settings where id = 1), true) then
    insert into notifications(type, order_id, customer_id, data, dedupe_key, user_id, roles)
    values (p_type, p_order, p_customer, p_data, p_dedupe, p_user, case when p_user is null then p_roles else '{}' end)
    on conflict (dedupe_key) do nothing;
  end if;
end $$;

create or replace function fmt_money(v numeric) returns text
language sql stable security definer set search_path = public as
$$ select to_char(money_round(v), 'FM999,999,999,990' || case when currency_decimals > 0 then '.' || repeat('0', currency_decimals) else '' end)
   || ' ' || currency_symbol from settings where id = 1 $$;

-- One renderer for both click-to-chat and the Cloud API, so the texts cannot drift apart.
create or replace function render_message_internal(p_key text, p_lang text, p_customer uuid, p_order uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t message_templates; c customers; o orders; s settings; vals jsonb; k text; v text; b text; debt numeric; l text;
begin
  select * into s from settings where id = 1;
  select * into c from customers where id = p_customer;
  if not found then raise exception 'not_found'; end if;
  l := coalesce(nullif(p_lang,''), c.lang, s.default_lang);
  select * into t from message_templates where key = p_key and lang = l;
  if not found then raise exception 'not_found'; end if;
  if p_order is not null then
    select * into o from orders where id = p_order and customer_id = p_customer;
    if not found then raise exception 'not_found'; end if;
  end if;
  select coalesce(sum(x.total - x.paid), 0) into debt from orders x join order_statuses st on st.key = x.status
    where x.customer_id = p_customer and st.kind <> 'cancelled';
  vals := jsonb_build_object(
    'customer', c.name, 'business', s.business_name, 'phone', coalesce(s.phones[1], ''), 'address', s.address,
    'order_no', coalesce(o.order_no, ''), 'total', coalesce(fmt_money(o.total), ''), 'paid', coalesce(fmt_money(o.paid), ''),
    'balance', coalesce(fmt_money(o.total - o.paid), fmt_money(debt)), 'debt', fmt_money(debt),
    'due', coalesce(to_char(o.due_at at time zone s.timezone, 'YYYY/MM/DD HH24:MI'), ''));
  b := t.body;
  for k, v in select * from jsonb_each_text(vals) loop b := replace(b, '{' || k || '}', v); end loop;
  return jsonb_build_object('body', b, 'lang', l, 'phone', coalesce(c.whatsapp, c.phone),
    'wa_template_name', t.wa_template_name, 'wa_template_lang', t.wa_template_lang,
    'params', (select coalesce(jsonb_agg(coalesce(vals->>p, '')order by i), '[]') from unnest(t.wa_params) with ordinality u(p, i)));
end $$;

create or replace function render_message(p_key text, p_customer uuid, p_order uuid default null, p_lang text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_role('owner','manager','receptionist');
  return render_message_internal(p_key, p_lang, p_customer, p_order);
end $$;

create or replace function enqueue_wa(p_key text, p_customer uuid, p_order uuid, p_dedupe text) returns void
language plpgsql security definer set search_path = public as $$
declare s settings; r jsonb;
begin
  select * into s from settings where id = 1;
  if not s.wa_api_enabled or not coalesce((s.wa_auto->>p_key)::boolean, false) then return; end if;
  r := render_message_internal(p_key, null, p_customer, p_order);
  insert into messages(customer_id, order_id, mode, template_key, lang, to_phone, body, status, dedupe_key, created_by)
  values (p_customer, p_order, 'cloud_api', p_key, r->>'lang', r->>'phone', r->>'body', 'queued', p_dedupe, auth.uid())
  on conflict (dedupe_key) do nothing;
exception when others then
  raise warning 'enqueue_wa: %', sqlerrm; -- a message problem must never block an order or payment
end $$;

create or replace function log_chat_opened(p_customer uuid, p_order uuid, p_key text, p_lang text, p_body text, p_phone text, p_channel text default 'whatsapp') returns uuid
language plpgsql security definer set search_path = public as $$
declare i uuid; ph text := normalize_phone(p_phone);
begin
  perform require_role('owner','manager','receptionist');
  if not exists (select 1 from customers where id = p_customer and ph in (phone, phone2, whatsapp)) then raise exception 'invalid_phone'; end if;
  if p_order is not null and not exists (select 1 from orders where id = p_order and customer_id = p_customer) then raise exception 'not_found'; end if;
  insert into messages(customer_id, order_id, channel, mode, template_key, lang, to_phone, body, status, created_by)
  values (p_customer, p_order, p_channel, 'click_to_chat', p_key, p_lang, ph, left(coalesce(p_body,''), 2000), 'link_opened', auth.uid())
  returning id into i;
  return i;
end $$;

-- Service role only: used by the edge functions.
create or replace function claim_wa_queue(p_limit int default 20) returns setof messages
language sql security definer set search_path = public as $$
  update messages set status = 'sending' where id in (
    select id from messages where status = 'queued' and created_at > now() - interval '2 days'
    order by created_at limit p_limit for update skip locked) returning * $$;

create or replace function wa_status(p_provider_id text, p_status text, p_at timestamptz, p_error text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare ranks jsonb := '{"queued":0,"sending":1,"accepted":2,"sent":3,"delivered":4,"read":5}';
begin
  if p_status not in ('sent','delivered','read','failed') then return false; end if;
  update messages set
    status = case when p_status = 'failed' and status in ('accepted','sending','sent') then 'failed'
                  when p_status <> 'failed' and status <> 'failed' and (ranks->>p_status)::int > (ranks->>status)::int then p_status
                  else status end,
    sent_at = case when p_status = 'sent' then coalesce(sent_at, p_at) else sent_at end,
    delivered_at = case when p_status = 'delivered' then coalesce(delivered_at, p_at) else delivered_at end,
    read_at = case when p_status = 'read' then coalesce(read_at, p_at) else read_at end,
    error = coalesce(p_error, error)
  where provider_message_id = p_provider_id and mode = 'cloud_api' and direction = 'out';
  return found;
end $$;

-- ================================================================ orders
create or replace function sync_paid(p_order uuid) returns void
language sql security definer set search_path = public as $$
  update orders set paid = (select coalesce(sum(order_delta), 0) from payments where order_id = p_order) where id = p_order $$;

create or replace function customer_credit(p_customer uuid) returns numeric
language sql stable security definer set search_path = public as
$$ select coalesce(sum(credit_delta), 0) from payments where customer_id = p_customer $$;

create or replace function recalc_order(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o orders; sub numeric; disc numeric; loy numeric; dfee numeric; net numeric; tax numeric; tot numeric; excess numeric;
begin
  select * into o from orders where id = p_order for update;
  select coalesce(sum(line_total), 0) into sub from order_items where order_id = p_order;
  select coalesce(sum(fee), 0) into dfee from deliveries where order_id = p_order and status not in ('cancelled','failed');
  disc := least(sub, case when o.discount_type = 'percent' then money_round(sub * least(o.discount_value, 100) / 100) else o.discount_value end);
  loy := least(o.loyalty_discount, sub - disc);
  net := sub - disc - loy + o.express_fee + o.extra_charges + dfee;
  tax := money_round(net * o.tax_rate / 100);
  tot := greatest(net + tax - o.adjustment, 0);
  update orders set subtotal = sub, discount_amount = disc, delivery_fee = dfee, tax_amount = tax, total = tot where id = p_order;
  perform sync_paid(p_order);
  -- Never leave money stuck on an order: an excess becomes customer credit.
  select paid - total into excess from orders where id = p_order;
  if excess > 0 then
    insert into payments(customer_id, order_id, kind, method, amount, order_delta, credit_delta, note, created_by)
    values (o.customer_id, p_order, 'credit_return', 'credit', excess, -excess, excess, 'order total reduced', auth.uid());
    perform sync_paid(p_order);
  end if;
end $$;

create or replace function list_price(p_service uuid, p_garment uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select price from service_prices where service_id = p_service and garment_id = p_garment),
                  (select price from services where id = p_service)) $$;

create or replace function write_items(p_order uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare it jsonb; sv services; g garments; keep jsonb; prev jsonb; lp numeric; up numeric; q numeric; n int := 0; may_override boolean;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then raise exception 'no_items'; end if;
  if jsonb_array_length(p_items) > 200 then raise exception 'invalid_input'; end if;
  may_override := is_role('owner','manager') or (select allow_price_override from settings where id = 1);
  select coalesce(jsonb_object_agg(id::text, to_jsonb(i)), '{}') into keep from order_items i where order_id = p_order;
  delete from order_items where order_id = p_order;
  for it in select * from jsonb_array_elements(p_items) loop
    sv := null; g := null; prev := keep->(it->>'id');
    select * into sv from services where id = (it->>'service_id')::uuid;
    if not found then raise exception 'service_unavailable'; end if;
    if nullif(it->>'garment_id','') is not null then
      select * into g from garments where id = (it->>'garment_id')::uuid;
      if not found then raise exception 'service_unavailable'; end if;
    end if;
    q := (it->>'qty')::numeric;
    if q is null or q <= 0 or q > 10000 then raise exception 'invalid_qty'; end if;
    -- An unchanged line keeps the price the customer was originally quoted.
    if prev is not null and prev->>'service_id' = sv.id::text and prev->>'garment_id' is not distinct from g.id::text then
      lp := (prev->>'unit_price')::numeric;
    else
      if not sv.active or (g.id is not null and not g.active) then raise exception 'service_unavailable'; end if;
      lp := list_price(sv.id, g.id);
    end if;
    up := coalesce((it->>'unit_price')::numeric, lp);
    if up < 0 then raise exception 'invalid_input'; end if;
    if up <> lp and not may_override then raise exception 'price_override_denied'; end if;
    if up = 0 and not may_override then raise exception 'price_not_set'; end if;
    insert into order_items(order_id, service_id, garment_id, service_name, garment_name, qty, unit_price, line_total, note, sort)
    values (p_order, sv.id, g.id, jsonb_build_object('ku', sv.name_ku, 'ar', sv.name_ar, 'en', sv.name_en),
      case when g.id is not null then jsonb_build_object('ku', g.name_ku, 'ar', g.name_ar, 'en', g.name_en) end,
      q, up, money_round(q * up), left(coalesce(it->>'note',''), 500), n);
    n := n + 1;
  end loop;
end $$;

create or replace function check_discount(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o orders; cap numeric;
begin
  if is_role('owner','manager') then return; end if;
  select * into o from orders where id = p_order;
  select greatest(c.discount_percent, s.staff_max_discount) into cap from customers c, settings s where c.id = o.customer_id and s.id = 1;
  if o.discount_amount > 0 and o.discount_amount > ceil(o.subtotal * cap / 100) then raise exception 'discount_too_high'; end if;
end $$;

create or replace function check_assignee(p_user uuid, variadic p_roles text[]) returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if p_user is not null and not exists (select 1 from profiles where id = p_user and active and role = any(p_roles)) then raise exception 'invalid_employee'; end if;
  return p_user;
end $$;

create or replace function create_order(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s settings; c customers; o_id uuid; tok uuid; fp text; sq bigint; dup text; pts int; due timestamptz; dep numeric; r orders; d jsonb; asg uuid;
begin
  perform require_role('owner','manager','receptionist');
  tok := nullif(p->>'client_token','')::uuid;
  if tok is not null then
    perform pg_advisory_xact_lock(hashtext(tok::text));
    select * into r from orders where client_token = tok;
    if found then return jsonb_build_object('id', r.id, 'order_no', r.order_no, 'existing', true); end if; -- double tap / retry
  end if;
  select * into s from settings where id = 1;
  select * into c from customers where id = (p->>'customer_id')::uuid and deleted_at is null for update;
  if not found then raise exception 'customer_not_found'; end if;
  if c.status = 'blocked' then raise exception 'customer_blocked'; end if;
  select md5(coalesce(string_agg(concat_ws('|', i->>'service_id', i->>'garment_id', i->>'qty', i->>'note'), ';' order by i->>'service_id', i->>'garment_id', i->>'qty', i->>'note'), ''))
    into fp from jsonb_array_elements(case when jsonb_typeof(p->'items') = 'array' then p->'items' else '[]' end) i;
  if not coalesce((p->>'confirm_duplicate')::boolean, false) then
    select order_no into dup from orders where customer_id = c.id and fingerprint = fp and status <> 'cancelled' and created_at > now() - interval '15 minutes' limit 1;
    if found then raise exception 'possible_duplicate' using detail = dup; end if;
  end if;
  due := coalesce(nullif(p->>'due_at','')::timestamptz, now() + make_interval(hours => s.default_processing_hours));
  if due < now() - interval '1 minute' then raise exception 'due_in_past'; end if;
  asg := check_assignee(nullif(p->>'assigned_to','')::uuid, 'owner','manager','receptionist','laundry');
  sq := nextval('order_no_seq');
  insert into orders(seq, order_no, client_token, fingerprint, customer_id, due_at, express, discount_type, discount_value, extra_charges, extra_note,
      tax_rate, instructions, assigned_to, created_by)
  values (sq, case when s.order_prefix <> '' then s.order_prefix || '-' else '' end || lpad(sq::text, 6, '0'), tok, fp, c.id, due,
      coalesce((p->>'express')::boolean, false), coalesce(nullif(p->>'discount_type',''), 'amount'), coalesce((p->>'discount_value')::numeric, 0),
      coalesce((p->>'extra_charges')::numeric, 0), left(coalesce(p->>'extra_note',''), 300),
      case when s.tax_enabled then s.tax_rate else 0 end, coalesce(p->>'instructions',''), asg, auth.uid())
  returning id into o_id;
  perform write_items(o_id, p->'items');
  update orders set express_fee = case when express then money_round((select sum(line_total) from order_items where order_id = o_id) * s.express_percent / 100) else 0 end where id = o_id;
  perform recalc_order(o_id);
  perform check_discount(o_id);

  pts := coalesce((p->>'redeem_points')::int, 0);
  if pts > 0 then
    if not s.loyalty_enabled or pts > c.loyalty_points then raise exception 'not_enough_points'; end if;
    select * into r from orders where id = o_id;
    if pts * s.loyalty_point_value > r.subtotal - r.discount_amount then raise exception 'too_many_points'; end if;
    insert into loyalty_txns(customer_id, order_id, points, reason, created_by) values (c.id, o_id, -pts, 'redeemed', auth.uid());
    update orders set loyalty_discount = pts * s.loyalty_point_value where id = o_id;
  end if;

  d := p->'delivery';
  if jsonb_typeof(d) = 'object' then
    perform schedule_delivery(d || jsonb_build_object('order_id', o_id, 'customer_id', c.id, 'type', 'delivery'));
  end if;
  if nullif(p->>'pickup_id','') is not null then -- goods collected by a pickup run
    update deliveries set order_id = o_id where id = (p->>'pickup_id')::uuid and customer_id = c.id and type = 'pickup' and order_id is null;
    if not found then raise exception 'not_found'; end if;
  end if;
  perform recalc_order(o_id);

  insert into order_status_history(order_id, to_status, changed_by, changed_by_name) values (o_id, 'received', auth.uid(), my_name());
  dep := coalesce((p->'payment'->>'amount')::numeric, 0);
  if dep > 0 then
    perform record_payment(o_id, dep, coalesce(p->'payment'->>'method', 'cash'), '', null);
  end if;
  select * into r from orders where id = o_id;
  perform notify('order_new', o_id, c.id, jsonb_build_object('order_no', r.order_no, 'customer', c.name, 'total', r.total));
  if asg is not null and asg <> auth.uid() then
    perform notify('assigned', o_id, null, jsonb_build_object('order_no', r.order_no), null, asg);
  end if;
  perform enqueue_wa('order_received', c.id, o_id, 'received:' || o_id);
  return jsonb_build_object('id', r.id, 'order_no', r.order_no, 'total', r.total, 'paid', r.paid);
end $$;

create or replace function order_kind(p_order uuid) returns text
language sql stable security definer set search_path = public as
$$ select s.kind from orders o join order_statuses s on s.key = o.status where o.id = p_order $$;

create or replace function update_order(p_order uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare o orders; s settings; asg uuid; k text;
begin
  perform require_role('owner','manager','receptionist');
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  k := order_kind(p_order);
  if k in ('delivered','cancelled') then raise exception 'order_closed'; end if;
  select * into s from settings where id = 1;
  if p ? 'assigned_to' then
    asg := check_assignee(nullif(p->>'assigned_to','')::uuid, 'owner','manager','receptionist','laundry');
    update orders set assigned_to = asg where id = p_order;
    if asg is not null and asg is distinct from o.assigned_to and asg <> auth.uid() then
      perform notify('assigned', p_order, null, jsonb_build_object('order_no', o.order_no), null, asg);
    end if;
  end if;
  if p ? 'due_at' then update orders set due_at = (p->>'due_at')::timestamptz where id = p_order; end if;
  if p ? 'instructions' then update orders set instructions = p->>'instructions' where id = p_order; end if;
  if p ? 'extra_charges' then update orders set extra_charges = (p->>'extra_charges')::numeric, extra_note = left(coalesce(p->>'extra_note', extra_note), 300) where id = p_order; end if;
  if p ? 'express' then update orders set express = (p->>'express')::boolean where id = p_order; end if;
  if p ? 'items' then perform write_items(p_order, p->'items'); end if;
  if p ? 'items' or p ? 'express' then
    update orders set express_fee = case when express then money_round((select sum(line_total) from order_items where order_id = p_order) * s.express_percent / 100) else 0 end where id = p_order;
  end if;
  if p ? 'discount_value' then
    update orders set discount_type = coalesce(p->>'discount_type', discount_type), discount_value = (p->>'discount_value')::numeric where id = p_order;
  end if;
  perform recalc_order(p_order);
  if (p ? 'discount_value' and (o.discount_value, o.discount_type) is distinct from ((p->>'discount_value')::numeric, coalesce(p->>'discount_type', o.discount_type)))
     or p ? 'items' and o.discount_type = 'amount' then perform check_discount(p_order); end if;
end $$;

create or replace function apply_status(p_order uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders; st order_statuses; c customers; pts int; s settings;
begin
  select * into o from orders where id = p_order for update;
  select * into st from order_statuses where key = p_status and active;
  if not found then raise exception 'invalid_status'; end if;
  if o.status = p_status then return; end if;
  select * into c from customers where id = o.customer_id;
  update orders set status = p_status,
    ready_at = case when st.kind = 'open' then null when st.kind = 'ready' then now() else ready_at end,
    delivered_at = case when st.kind = 'delivered' then now() else null end,
    cancelled_at = case when st.kind = 'cancelled' then now() end
  where id = p_order;
  insert into order_status_history(order_id, from_status, to_status, note, changed_by, changed_by_name)
  values (p_order, o.status, p_status, left(coalesce(p_note,''), 500), auth.uid(), my_name());
  if st.kind = 'ready' then
    perform notify('order_ready', p_order, c.id, jsonb_build_object('order_no', o.order_no, 'customer', c.name));
    perform enqueue_wa('order_ready', c.id, p_order, 'ready:' || p_order);
  elsif st.kind = 'out' then
    perform enqueue_wa('out_for_delivery', c.id, p_order, 'out:' || p_order || ':' || extract(epoch from now())::bigint);
  elsif st.kind = 'delivered' then
    perform enqueue_wa('delivered', c.id, p_order, 'delivered:' || p_order);
    select * into s from settings where id = 1;
    pts := floor((o.total - o.tax_amount) / s.loyalty_amount_per_point);
    if s.loyalty_enabled and pts > 0 then
      insert into loyalty_txns(customer_id, order_id, points, reason, created_by) values (c.id, p_order, pts, 'earned', auth.uid())
      on conflict (order_id, reason) where reason in ('earned','redeemed') do nothing;
    end if;
  elsif st.kind = 'cancelled' then
    select coalesce(sum(points), 0) into pts from loyalty_txns where order_id = p_order;
    if pts <> 0 then insert into loyalty_txns(customer_id, order_id, points, reason, created_by) values (c.id, p_order, -pts, 'returned', auth.uid()); end if;
    update deliveries set status = 'cancelled' where order_id = p_order and status in ('scheduled','en_route');
  end if;
end $$;

-- p_refund: when cancelling a paid order, where the money goes: 'credit', or cash/card/bank/other.
create or replace function set_order_status(p_order uuid, p_status text, p_note text default '', p_refund text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o orders; k_from text; k_to text; r text := my_role();
begin
  perform require_role('owner','manager','receptionist','laundry');
  select * into o from orders where id = p_order for update;
  if not found or (r = 'laundry' and o.assigned_to is distinct from auth.uid()) then raise exception 'not_found'; end if;
  k_from := order_kind(p_order);
  select kind into k_to from order_statuses where key = p_status and active;
  if k_to is null then raise exception 'invalid_status'; end if;
  if o.status = p_status then return; end if;
  if k_from = 'cancelled' then raise exception 'order_closed'; end if;
  if k_from = 'delivered' and r not in ('owner','manager') then raise exception 'forbidden' using errcode = '42501'; end if;
  if r = 'laundry' and (k_to not in ('open','ready') or k_from not in ('open','ready')) then raise exception 'forbidden' using errcode = '42501'; end if;
  if k_to = 'cancelled' and o.paid > 0 then
    if p_refund is null then raise exception 'refund_required' using detail = o.paid::text; end if;
    perform refund_order(p_order, o.paid, p_refund, 'order cancelled', false);
  end if;
  perform apply_status(p_order, p_status, p_note);
  if k_to = 'delivered' then
    update deliveries set status = 'completed', completed_at = now() where order_id = p_order and type = 'delivery' and status in ('scheduled','en_route');
  end if;
end $$;

-- ================================================================ payments
create or replace function record_payment(p_order uuid, p_amount numeric, p_method text, p_note text default '', p_token uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare o orders; a numeric := money_round(p_amount); i uuid; c customers;
begin
  perform require_role('owner','manager','receptionist');
  if p_token is not null then
    perform pg_advisory_xact_lock(hashtext(p_token::text));
    select id into i from payments where client_token = p_token; if found then return i; end if;
  end if;
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  if order_kind(p_order) = 'cancelled' then raise exception 'order_closed'; end if;
  if a is null or a <= 0 then raise exception 'invalid_amount'; end if;
  if a > o.total - o.paid then raise exception 'amount_exceeds_balance'; end if;
  select * into c from customers where id = o.customer_id for update;
  if p_method = 'credit' then
    if a > customer_credit(c.id) then raise exception 'not_enough_credit'; end if;
    insert into payments(client_token, customer_id, order_id, kind, method, amount, order_delta, credit_delta, note, created_by)
    values (p_token, c.id, p_order, 'credit_apply', 'credit', a, a, -a, coalesce(p_note,''), auth.uid()) returning id into i;
  else
    insert into payments(client_token, customer_id, order_id, kind, method, amount, cash_delta, order_delta, note, created_by)
    values (p_token, c.id, p_order, 'payment', p_method, a, a, a, coalesce(p_note,''), auth.uid()) returning id into i;
  end if;
  perform sync_paid(p_order);
  perform notify('payment_received', p_order, c.id, jsonb_build_object('order_no', o.order_no, 'customer', c.name, 'amount', a));
  perform enqueue_wa('payment_received', c.id, p_order, 'payment:' || i);
  return i;
end $$;

create or replace function refund_order(p_order uuid, p_amount numeric, p_method text, p_note text, p_reduce_price boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare o orders; a numeric := money_round(p_amount); i uuid;
begin
  if p_method = 'credit' and not p_reduce_price then perform require_role('owner','manager','receptionist');
  else perform require_role('owner','manager'); end if;
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  if a is null or a <= 0 then raise exception 'invalid_amount'; end if;
  if a > o.paid then raise exception 'amount_exceeds_paid'; end if;
  if btrim(coalesce(p_note,'')) = '' then raise exception 'reason_required'; end if;
  insert into payments(customer_id, order_id, kind, method, amount, cash_delta, order_delta, credit_delta, adjusts_price, note, created_by)
  values (o.customer_id, p_order, case when p_method = 'credit' then 'credit_return' else 'refund' end, p_method, a,
    case when p_method = 'credit' then 0 else -a end, -a, case when p_method = 'credit' then a else 0 end, p_reduce_price, p_note, auth.uid())
  returning id into i;
  if p_reduce_price then update orders set adjustment = adjustment + a where id = p_order; end if;
  perform sync_paid(p_order);
  if p_reduce_price then perform recalc_order(p_order); end if;
  return i;
end $$;

create or replace function reverse_payment(p_payment uuid, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare x payments; o orders; i uuid;
begin
  perform require_role('owner','manager');
  select * into x from payments where id = p_payment;
  if not found then raise exception 'not_found'; end if;
  if btrim(coalesce(p_note,'')) = '' then raise exception 'reason_required'; end if;
  if x.kind = 'reversal' or exists (select 1 from payments where reversal_of = x.id) then raise exception 'already_reversed'; end if;
  perform 1 from customers where id = x.customer_id for update;
  if x.order_id is not null then
    select * into o from orders where id = x.order_id for update;
    if order_kind(o.id) = 'cancelled' then raise exception 'order_closed'; end if;
  end if;
  if customer_credit(x.customer_id) - x.credit_delta < 0 then raise exception 'not_enough_credit'; end if;
  insert into payments(customer_id, order_id, kind, method, amount, cash_delta, order_delta, credit_delta, reversal_of, adjusts_price, note, created_by)
  values (x.customer_id, x.order_id, 'reversal', x.method, x.amount, -x.cash_delta, -x.order_delta, -x.credit_delta, x.id, x.adjusts_price, p_note, auth.uid())
  returning id into i;
  if x.order_id is not null then
    if x.adjusts_price then
      update orders set adjustment = greatest(adjustment - x.amount, 0) where id = x.order_id;
      update orders set total = greatest(subtotal - discount_amount - least(loyalty_discount, subtotal - discount_amount) + express_fee + extra_charges + delivery_fee + tax_amount - adjustment, 0) where id = x.order_id;
    end if;
    perform sync_paid(x.order_id);
    select * into o from orders where id = x.order_id;
    if o.paid < 0 or o.paid > o.total then raise exception 'reversal_conflict'; end if;
  end if;
  return i;
end $$;

create or replace function add_credit(p_customer uuid, p_amount numeric, p_method text, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare a numeric := money_round(p_amount); i uuid;
begin
  perform require_role('owner','manager','receptionist');
  if a is null or a <= 0 then raise exception 'invalid_amount'; end if;
  if p_method = 'credit' then raise exception 'invalid_input'; end if;
  perform 1 from customers where id = p_customer and deleted_at is null for update;
  if not found then raise exception 'customer_not_found'; end if;
  insert into payments(customer_id, kind, method, amount, cash_delta, credit_delta, note, created_by)
  values (p_customer, 'credit_in', p_method, a, a, a, coalesce(p_note,''), auth.uid()) returning id into i;
  return i;
end $$;

create or replace function pay_out_credit(p_customer uuid, p_amount numeric, p_method text, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare a numeric := money_round(p_amount); i uuid;
begin
  perform require_role('owner','manager');
  if a is null or a <= 0 then raise exception 'invalid_amount'; end if;
  if p_method = 'credit' then raise exception 'invalid_input'; end if;
  perform 1 from customers where id = p_customer for update;
  if a > customer_credit(p_customer) then raise exception 'not_enough_credit'; end if;
  insert into payments(customer_id, kind, method, amount, cash_delta, credit_delta, note, created_by)
  values (p_customer, 'credit_out', p_method, a, -a, -a, coalesce(p_note,''), auth.uid()) returning id into i;
  return i;
end $$;

-- Pays the oldest open orders first; anything left over becomes customer credit.
create or replace function pay_debt(p_customer uuid, p_amount numeric, p_method text, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare rest numeric := money_round(p_amount); o record; a numeric; n int := 0;
begin
  perform require_role('owner','manager','receptionist');
  if rest is null or rest <= 0 then raise exception 'invalid_amount'; end if;
  perform 1 from customers where id = p_customer for update;
  if not found then raise exception 'customer_not_found'; end if;
  if p_method = 'credit' and rest > customer_credit(p_customer) then raise exception 'not_enough_credit'; end if;
  for o in select x.id, x.total - x.paid as bal from orders x join order_statuses s on s.key = x.status
           where x.customer_id = p_customer and s.kind <> 'cancelled' and x.total > x.paid order by x.received_at loop
    exit when rest <= 0;
    a := least(rest, o.bal); perform record_payment(o.id, a, p_method, p_note); rest := rest - a; n := n + 1;
  end loop;
  if rest > 0 and p_method <> 'credit' then perform add_credit(p_customer, rest, p_method, p_note); end if;
  return jsonb_build_object('orders', n, 'credit', case when p_method = 'credit' then 0 else rest end);
end $$;

-- ================================================================ expenses & inventory
create or replace function add_expense(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare i uuid; a numeric := money_round((p->>'amount')::numeric);
begin
  perform require_role('owner','manager');
  if a is null or a <= 0 then raise exception 'invalid_amount'; end if;
  insert into expenses(category, amount, method, note, supplier_id, spent_on, created_by)
  values (p->>'category', a, coalesce(p->>'method','cash'), coalesce(p->>'note',''), nullif(p->>'supplier_id','')::uuid,
    coalesce(nullif(p->>'spent_on','')::date, biz_date(now())), auth.uid()) returning id into i;
  return i;
end $$;

create or replace function reverse_expense(p_expense uuid, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare x expenses; i uuid;
begin
  perform require_role('owner','manager');
  select * into x from expenses where id = p_expense;
  if not found then raise exception 'not_found'; end if;
  if btrim(coalesce(p_note,'')) = '' then raise exception 'reason_required'; end if;
  if x.reversal_of is not null or exists (select 1 from expenses where reversal_of = x.id) then raise exception 'already_reversed'; end if;
  insert into expenses(category, amount, method, note, supplier_id, spent_on, reversal_of, created_by)
  values (x.category, -x.amount, x.method, p_note, x.supplier_id, biz_date(now()), x.id, auth.uid()) returning id into i;
  return i;
end $$;

create or replace function move_stock(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare it inventory_items; q numeric := (p->>'qty')::numeric; t text := p->>'type'; cost numeric := coalesce((p->>'unit_cost')::numeric, 0); tot numeric; ex uuid; nw numeric;
begin
  perform require_role('owner','manager');
  select * into it from inventory_items where id = (p->>'item_id')::uuid for update;
  if not found then raise exception 'not_found'; end if;
  if q is null or q = 0 or (t <> 'adjust' and q < 0) or cost < 0 then raise exception 'invalid_qty'; end if;
  if t = 'usage' then q := -q; end if;
  if it.stock + q < 0 then raise exception 'not_enough_stock'; end if;
  tot := case when t = 'purchase' then money_round(q * cost) else 0 end;
  if t = 'purchase' and tot > 0 then
    ex := add_expense(jsonb_build_object('category', case when it.category in ('detergent','softener','chemical') then 'detergents' else 'supplies' end,
      'amount', tot, 'method', coalesce(p->>'method','cash'), 'supplier_id', p->>'supplier_id', 'note', it.name || ' x ' || q::float8));
  end if;
  insert into inventory_txns(item_id, type, qty, unit_cost, total_cost, supplier_id, expense_id, note, created_by)
  values (it.id, t, q, case when t = 'purchase' then cost else 0 end, tot, nullif(p->>'supplier_id','')::uuid, ex, coalesce(p->>'note',''), auth.uid());
  update inventory_items set stock = stock + q, last_cost = case when t = 'purchase' and cost > 0 then cost else last_cost end where id = it.id returning stock into nw;
  if q < 0 and nw <= it.min_stock and it.stock > it.min_stock then
    perform notify('low_stock', null, null, jsonb_build_object('item', it.name, 'stock', nw, 'unit', it.unit), null, null, '{owner,manager}');
  end if;
end $$;

-- ================================================================ pickup & delivery
create or replace function schedule_delivery(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare i uuid := nullif(p->>'id','')::uuid; o orders; cid uuid := nullif(p->>'customer_id','')::uuid; oid uuid := nullif(p->>'order_id','')::uuid; c customers; emp uuid; old deliveries; at timestamptz := (p->>'scheduled_at')::timestamptz;
begin
  perform require_role('owner','manager','receptionist');
  if at is null then raise exception 'invalid_input'; end if;
  emp := check_assignee(nullif(p->>'employee_id','')::uuid, 'owner','manager','receptionist','laundry','delivery');
  if i is not null then
    select * into old from deliveries where id = i for update;
    if not found then raise exception 'not_found'; end if;
    if old.status in ('completed','cancelled') then raise exception 'delivery_closed'; end if;
    oid := old.order_id; cid := old.customer_id;
  end if;
  if oid is not null then
    select * into o from orders where id = oid for update;
    if not found then raise exception 'not_found'; end if;
    if order_kind(oid) in ('cancelled','delivered') then raise exception 'order_closed'; end if;
    cid := o.customer_id;
  end if;
  select * into c from customers where id = cid and deleted_at is null;
  if not found then raise exception 'customer_not_found'; end if;
  if i is null then
    insert into deliveries(customer_id, order_id, type, address, scheduled_at, employee_id, fee, notes, created_by)
    values (cid, oid, p->>'type', coalesce(nullif(p->>'address',''), c.address), at, emp, coalesce((p->>'fee')::numeric, 0), coalesce(p->>'notes',''), auth.uid())
    returning id into i;
  else
    update deliveries set address = coalesce(p->>'address', address), scheduled_at = at, employee_id = emp, fee = coalesce((p->>'fee')::numeric, fee),
      notes = coalesce(p->>'notes', notes), status = 'scheduled' where id = i;
  end if;
  if oid is not null then perform recalc_order(oid); end if;
  if old.id is null then
    perform notify('delivery_scheduled', oid, cid, jsonb_build_object('customer', c.name, 'at', at, 'kind', p->>'type', 'order_no', coalesce(o.order_no,'')));
  end if;
  if emp is not null and emp is distinct from old.employee_id and emp <> auth.uid() then
    perform notify('assigned', null, null, jsonb_build_object('order_no', coalesce(o.order_no, c.name), 'delivery', true), null, emp);
  end if;
  return i;
end $$;

create or replace function set_delivery_status(p_delivery uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare d deliveries; r text := my_role(); k text;
begin
  perform require_role('owner','manager','receptionist','delivery');
  select * into d from deliveries where id = p_delivery for update;
  if not found or (r = 'delivery' and d.employee_id is distinct from auth.uid()) then raise exception 'not_found'; end if;
  if d.status in ('completed','cancelled') then raise exception 'delivery_closed'; end if;
  if p_status not in ('scheduled','en_route','completed','failed','cancelled') then raise exception 'invalid_status'; end if;
  if r = 'delivery' and p_status = 'cancelled' then raise exception 'forbidden' using errcode = '42501'; end if;
  if d.order_id is not null and d.type = 'delivery' then
    k := order_kind(d.order_id);
    if p_status in ('en_route','completed') and k = 'open' then raise exception 'order_not_ready'; end if;
  end if;
  update deliveries set status = p_status, completed_at = case when p_status = 'completed' then now() end,
    notes = case when btrim(coalesce(p_note,'')) <> '' then left(notes || case when notes <> '' then E'\n' else '' end || p_note, 2000) else notes end
  where id = p_delivery;
  if d.order_id is not null then
    if k <> 'delivered' or k is null then perform recalc_order(d.order_id); end if;
    if d.type = 'delivery' then
      if p_status = 'en_route' and k = 'ready' then perform apply_status(d.order_id, 'out_for_delivery', p_note);
      elsif p_status = 'completed' and k in ('ready','out') then perform apply_status(d.order_id, 'delivered', p_note);
      elsif p_status in ('failed','cancelled','scheduled') and k = 'out' then perform apply_status(d.order_id, 'ready', p_note); end if;
    end if;
  end if;
end $$;

-- Laundry and delivery staff have no table access at all: these two functions return only what the job needs.
create or replace function my_tasks() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_role('owner','manager','receptionist','laundry');
  return (select coalesce(jsonb_agg(t order by t.due_at), '[]') from (
    select o.id, o.order_no, o.qr_token, o.status, s.kind, o.due_at, o.express, o.instructions,
      (select jsonb_agg(jsonb_build_object('service', i.service_name, 'garment', i.garment_name, 'qty', i.qty, 'note', i.note) order by i.sort) from order_items i where i.order_id = o.id) items
    from orders o join order_statuses s on s.key = o.status where o.assigned_to = auth.uid() and s.kind in ('open','ready')) t);
end $$;

create or replace function my_deliveries() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_role('owner','manager','receptionist','delivery');
  return (select coalesce(jsonb_agg(t order by t.scheduled_at), '[]') from (
    select d.id, d.type, d.status, d.address, d.scheduled_at, d.notes, c.name customer, c.phone, coalesce(c.whatsapp, c.phone) whatsapp,
      o.order_no, s.kind order_kind, case when o.id is not null then o.total - o.paid end balance
    from deliveries d join customers c on c.id = d.customer_id left join orders o on o.id = d.order_id left join order_statuses s on s.key = o.status
    where d.employee_id = auth.uid() and (d.status in ('scheduled','en_route','failed') or d.completed_at > now() - interval '1 day')) t);
end $$;

create or replace function delete_customer(p_customer uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_role('owner','manager');
  if exists (select 1 from orders o join order_statuses s on s.key = o.status where o.customer_id = p_customer and
      ((s.kind <> 'cancelled' and o.total > o.paid) or s.kind in ('open','ready','out'))) or customer_credit(p_customer) <> 0 then raise exception 'customer_has_open_items'; end if;
  update customers set deleted_at = now() where id = p_customer and deleted_at is null; -- financial history is kept
end $$;

create or replace function adjust_points(p_customer uuid, p_points int, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_role('owner','manager');
  if btrim(coalesce(p_note,'')) = '' then raise exception 'reason_required'; end if;
  insert into loyalty_txns(customer_id, points, reason, note, created_by) values (p_customer, p_points, 'manual', p_note, auth.uid());
end $$;

-- ================================================================ reminders
create or replace function scan_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare s settings; r record; n int := 0;
begin
  if auth.uid() is not null then perform require_role('owner','manager','receptionist'); end if;
  if not pg_try_advisory_xact_lock(74202) then return 0; end if;
  select * into s from settings where id = 1;
  for r in select o.id, o.order_no, o.due_at, c.id cid, c.name from orders o join order_statuses st on st.key = o.status join customers c on c.id = o.customer_id
      where st.kind = 'open' and o.due_at < now() loop
    perform notify('order_overdue', r.id, r.cid, jsonb_build_object('order_no', r.order_no, 'customer', r.name, 'due', r.due_at), 'overdue:' || r.id || ':' || extract(epoch from r.due_at)::bigint);
    n := n + 1;
  end loop;
  for r in select o.id, c.id cid, floor(extract(epoch from now() - o.ready_at) / 86400 / s.pickup_reminder_days)::int nth
      from orders o join order_statuses st on st.key = o.status join customers c on c.id = o.customer_id
      where st.kind = 'ready' and o.ready_at < now() - make_interval(days => s.pickup_reminder_days) loop
    if r.nth <= 3 then perform enqueue_wa('pickup_reminder', r.cid, r.id, 'pickup:' || r.id || ':' || r.nth); end if;
  end loop;
  for r in select o.id, o.order_no, o.total - o.paid bal, c.id cid, c.name from orders o join order_statuses st on st.key = o.status join customers c on c.id = o.customer_id
      where st.kind = 'delivered' and o.total > o.paid and o.delivered_at < now() - interval '7 days' loop
    perform notify('balance_due', r.id, r.cid, jsonb_build_object('order_no', r.order_no, 'customer', r.name, 'amount', r.bal), 'debt:' || r.id || ':' || to_char(now(), 'YYYYMM'));
    perform enqueue_wa('balance_reminder', r.cid, r.id, 'debt:' || r.id || ':' || to_char(now(), 'YYYYMM'));
  end loop;
  return n;
end $$;

-- ================================================================ views (respect the caller's RLS)
create view order_list with (security_invoker = true) as
select o.*, s.kind, c.name customer_name, c.code customer_code, c.phone customer_phone, coalesce(c.phone2,'') customer_phone2, coalesce(c.whatsapp, c.phone) customer_whatsapp,
  case when s.kind = 'cancelled' then 0 else o.total - o.paid end balance,
  (s.kind = 'open' and o.due_at < now()) overdue,
  (select coalesce(sum(qty), 0) from order_items i where i.order_id = o.id) pieces
from orders o join order_statuses s on s.key = o.status join customers c on c.id = o.customer_id;

create view customer_list with (security_invoker = true) as
select c.*, coalesce(a.n, 0) total_orders, coalesce(a.v, 0) total_purchases, coalesce(p.paid, 0) total_payments, coalesce(a.bal, 0) balance, coalesce(p.credit, 0) credit,
  a.last_order, coalesce(a.n, 0) >= (select frequent_min_orders from settings where id = 1) frequent
from customers c
left join lateral (select count(*) n, sum(o.total) v, sum(o.total - o.paid) bal, max(o.received_at) last_order
  from orders o join order_statuses s on s.key = o.status where o.customer_id = c.id and s.kind <> 'cancelled') a on true
left join lateral (select sum(cash_delta) paid, sum(credit_delta) credit from payments where customer_id = c.id) p on true
where c.deleted_at is null;

create view payment_list with (security_invoker = true) as
select p.*, c.name customer_name, o.order_no, e.full_name employee, exists (select 1 from payments r where r.reversal_of = p.id) reversed
from payments p join customers c on c.id = p.customer_id left join orders o on o.id = p.order_id left join profiles e on e.id = p.created_by;

create view expense_list with (security_invoker = true) as
select x.*, s.name supplier, e.full_name employee, exists (select 1 from expenses r where r.reversal_of = x.id) reversed
from expenses x left join suppliers s on s.id = x.supplier_id left join profiles e on e.id = x.created_by;

create view delivery_list with (security_invoker = true) as
select d.*, c.name customer_name, c.phone customer_phone, coalesce(c.whatsapp, c.phone) customer_whatsapp, o.order_no, o.status order_status, e.full_name employee
from deliveries d join customers c on c.id = d.customer_id left join orders o on o.id = d.order_id left join profiles e on e.id = d.employee_id;

create view message_list with (security_invoker = true) as
select m.*, c.name customer_name, o.order_no, e.full_name employee
from messages m left join customers c on c.id = m.customer_id left join orders o on o.id = m.order_id left join profiles e on e.id = m.created_by;

-- Customers who should hear from the shop and have no message on record for that event yet.
create view message_todo with (security_invoker = true) as
with q as (
  select o.id order_id, o.order_no, c.id customer_id, c.name customer_name, coalesce(c.whatsapp, c.phone) phone, coalesce(c.lang, st.default_lang) lang, o.total - o.paid balance,
    case when s.kind = 'open' and o.received_at > now() - interval '1 day' then 'order_received'
         when s.kind = 'ready' and o.ready_at < now() - make_interval(days => st.pickup_reminder_days) then 'pickup_reminder'
         when s.kind = 'ready' then 'order_ready'
         when s.kind = 'out' then 'out_for_delivery'
         when s.kind = 'delivered' and o.total > o.paid and o.delivered_at < now() - interval '7 days' then 'balance_reminder' end key,
    coalesce(o.ready_at, o.received_at) since, st.pickup_reminder_days prd
  from orders o join order_statuses s on s.key = o.status join customers c on c.id = o.customer_id cross join settings st where s.kind <> 'cancelled')
select order_id, order_no, customer_id, customer_name, phone, lang, balance, key, since from q
where key is not null and not exists (select 1 from messages m where m.order_id = q.order_id and m.template_key = q.key and m.status <> 'failed'
  and (q.key not in ('pickup_reminder','balance_reminder') or m.created_at > now() - make_interval(days => greatest(q.prd, 1))));

-- ================================================================ dashboard & reports
create or replace function day_summary(p_day date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  perform require_role('owner','manager','receptionist');
  select jsonb_build_object('day', p_day,
    'orders', (select count(*) from orders o join order_statuses s on s.key = o.status where s.kind <> 'cancelled' and biz_date(o.received_at) = p_day),
    'order_value', (select coalesce(sum(total),0) from orders o join order_statuses s on s.key = o.status where s.kind <> 'cancelled' and biz_date(o.received_at) = p_day),
    'delivered', (select count(*) from orders where biz_date(delivered_at) = p_day),
    'collected', (select coalesce(sum(cash_delta),0) from payments where biz_date(created_at) = p_day),
    'refunds', (select coalesce(-sum(cash_delta),0) from payments where biz_date(created_at) = p_day and cash_delta < 0),
    'by_method', (select coalesce(jsonb_object_agg(method, v), '{}') from (select method, sum(cash_delta) v from payments where biz_date(created_at) = p_day and cash_delta <> 0 group by 1) z),
    'expenses', (select coalesce(sum(amount),0) from expenses where spent_on = p_day),
    'expected_cash', (select coalesce(sum(cash_delta),0) from payments where biz_date(created_at) = p_day and method = 'cash')
       - (select coalesce(sum(amount),0) from expenses where spent_on = p_day and method = 'cash')) into r;
  return r;
end $$;

create or replace function close_day(p_day date, p_counted numeric, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare s jsonb;
begin
  perform require_role('owner','manager','receptionist');
  if p_counted is null or p_counted < 0 then raise exception 'invalid_amount'; end if;
  if p_day > biz_date(now()) then raise exception 'invalid_input'; end if;
  if exists (select 1 from closings where day = p_day) and not is_role('owner','manager') then raise exception 'day_closed'; end if;
  s := day_summary(p_day);
  insert into closings(day, summary, expected_cash, counted_cash, difference, note, closed_by)
  values (p_day, s, (s->>'expected_cash')::numeric, p_counted, p_counted - (s->>'expected_cash')::numeric, coalesce(p_note,''), auth.uid())
  on conflict (day) do update set summary = excluded.summary, expected_cash = excluded.expected_cash, counted_cash = excluded.counted_cash,
    difference = excluded.difference, note = excluded.note, closed_by = excluded.closed_by, created_at = now();
  perform notify('closing_ready', null, null, jsonb_build_object('day', p_day, 'collected', s->'collected', 'difference', p_counted - (s->>'expected_cash')::numeric),
    'closing:' || p_day || ':' || extract(epoch from now())::bigint, null, '{owner,manager}');
end $$;

create or replace function dashboard() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t date := biz_date(now()); m date := date_trunc('month', biz_date(now()))::date; r jsonb; full_view boolean := is_role('owner','manager');
begin
  perform require_role('owner','manager','receptionist');
  with o as (select x.*, s.kind, biz_date(x.received_at) d from orders x join order_statuses s on s.key = x.status)
  select jsonb_build_object(
    'today', t,
    'customers', (select count(*) from customers where deleted_at is null),
    'orders_today', count(*) filter (where d = t and kind <> 'cancelled'),
    'processing', count(*) filter (where kind = 'open'), 'ready', count(*) filter (where kind = 'ready'),
    'out', count(*) filter (where kind = 'out'),
    'delivered', count(*) filter (where kind = 'delivered'), 'delivered_today', count(*) filter (where kind = 'delivered' and biz_date(delivered_at) = t),
    'overdue', count(*) filter (where kind = 'open' and due_at < now()),
    'value_today', coalesce(sum(total) filter (where d = t and kind <> 'cancelled'), 0),
    'outstanding', coalesce(sum(total - paid) filter (where kind <> 'cancelled'), 0),
    'collected_today', (select coalesce(sum(cash_delta),0) from payments where biz_date(created_at) = t),
    'by_status', (select coalesce(jsonb_agg(jsonb_build_object('key', s.key, 'n', (select count(*) from orders q where q.status = s.key)) order by s.sort), '[]') from order_statuses s where s.active)
  ) into r from o;
  r := r || jsonb_build_object(
    'services', (select coalesce(jsonb_agg(z), '[]') from (select (array_agg(i.service_name order by o.received_at desc))[1] name, sum(i.qty) qty from order_items i join orders o on o.id = i.order_id join order_statuses s on s.key = o.status
        where s.kind <> 'cancelled' and biz_date(o.received_at) > t - 90 group by i.service_id order by 2 desc limit 6) z),
    'recent_payments', (select coalesce(jsonb_agg(z), '[]') from (select p.id, p.receipt_no, p.kind, p.method, p.amount, p.cash_delta, p.created_at, p.customer_id, p.order_id, c.name customer, o.order_no
        from payments p join customers c on c.id = p.customer_id left join orders o on o.id = p.order_id order by p.created_at desc, p.receipt_no desc limit 6) z),
    'recent_orders', (select coalesce(jsonb_agg(z), '[]') from (select o.id, o.order_no, o.status, o.received_at, c.name customer, c.id customer_id from orders o join customers c on c.id = o.customer_id order by o.seq desc limit 6) z));
  if full_view then
    r := r || jsonb_build_object(
      'value_month', (select coalesce(sum(o.total),0) from orders o join order_statuses s on s.key = o.status where s.kind <> 'cancelled' and biz_date(o.received_at) >= m),
      'tax_month', (select coalesce(sum(o.tax_amount),0) from orders o join order_statuses s on s.key = o.status where s.kind <> 'cancelled' and biz_date(o.received_at) >= m),
      'collected_month', (select coalesce(sum(cash_delta),0) from payments where biz_date(created_at) >= m),
      'expenses_month', (select coalesce(sum(amount),0) from expenses where spent_on >= m and spent_on <= t),
      'daily', (select jsonb_agg(jsonb_build_object('d', g.d, 'collected', (select coalesce(sum(cash_delta),0) from payments where biz_date(created_at) = g.d),
          'value', (select coalesce(sum(o.total),0) from orders o join order_statuses s on s.key = o.status where s.kind <> 'cancelled' and biz_date(o.received_at) = g.d)) order by g.d)
          from (select x::date d from generate_series(t - 13, t, interval '1 day') x) g),
      'monthly', (select jsonb_agg(jsonb_build_object('d', to_char(g.d,'YYYY-MM'), 'collected', (select coalesce(sum(cash_delta),0) from payments where date_trunc('month', biz_date(created_at)) = g.d),
          'value', (select coalesce(sum(o.total),0) from orders o join order_statuses s on s.key = o.status where s.kind <> 'cancelled' and date_trunc('month', biz_date(o.received_at)) = g.d)) order by g.d)
          from (select x::date d from generate_series(m - interval '11 months', m, interval '1 month') x) g),
      'growth', (select jsonb_agg(jsonb_build_object('d', to_char(g.d,'YYYY-MM'), 'n', (select count(*) from customers where deleted_at is null and biz_date(created_at) < g.d + interval '1 month')) order by g.d)
          from (select x::date d from generate_series(m - interval '11 months', m, interval '1 month') x) g));
    r := r || jsonb_build_object('profit_month', (r->>'value_month')::numeric - (r->>'tax_month')::numeric - (r->>'expenses_month')::numeric);
  end if;
  return r;
end $$;

create or replace function report(p_type text, p_from date, p_to date, f jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare emp uuid := nullif(f->>'employee','')::uuid; cus uuid := nullif(f->>'customer','')::uuid; srv uuid := nullif(f->>'service','')::uuid; sts text := nullif(f->>'status',''); r jsonb; tz text;
  t0 timestamptz; t1 timestamptz;
begin
  perform require_role('owner','manager');
  if p_to < p_from or p_to - p_from > 3700 then raise exception 'invalid_input'; end if;
  select timezone into tz from settings where id = 1;
  t0 := p_from::timestamp at time zone tz; t1 := (p_to + 1)::timestamp at time zone tz;
  if p_type = 'orders' then
    select coalesce(jsonb_agg(z), '[]') into r from (select o.order_no, biz_date(o.received_at) date, c.name customer, c.phone, o.status, o.total, o.paid, case when s.kind = 'cancelled' then 0 else o.total - o.paid end balance
      from orders o join customers c on c.id = o.customer_id join order_statuses s on s.key = o.status
      where o.received_at >= t0 and o.received_at < t1 and (cus is null or o.customer_id = cus) and (sts is null or o.status = sts)
        and (emp is null or emp in (o.created_by, o.assigned_to)) and (srv is null or exists (select 1 from order_items i where i.order_id = o.id and i.service_id = srv)) order by o.seq) z;
  elsif p_type = 'orders_monthly' then
    select coalesce(jsonb_agg(z order by z.month), '[]') into r from (select to_char(biz_date(o.received_at), 'YYYY-MM') as month, count(*) orders, count(*) filter (where s.kind = 'cancelled') cancelled, coalesce(sum(o.total) filter (where s.kind <> 'cancelled'), 0) order_value
      from orders o join order_statuses s on s.key = o.status where o.received_at >= t0 and o.received_at < t1 and (cus is null or o.customer_id = cus) and (sts is null or o.status = sts)
        and (emp is null or emp in (o.created_by, o.assigned_to)) and (srv is null or exists (select 1 from order_items i where i.order_id = o.id and i.service_id = srv)) group by 1) z;
  elsif p_type = 'revenue' then
    select coalesce(jsonb_agg(z order by z.date), '[]') into r from (
      select g.d date, coalesce(a.n, 0) orders, coalesce(a.v, 0) order_value, coalesce(b.c, 0) collected, coalesce(b.rf, 0) refunds from (select x::date d from generate_series(p_from, p_to, interval '1 day') x) g
      left join (select biz_date(o.received_at) d, count(*) n, sum(o.total) v from orders o join order_statuses s on s.key = o.status where s.kind <> 'cancelled' and o.received_at >= t0 and o.received_at < t1 and (cus is null or o.customer_id = cus) and (sts is null or o.status = sts) and (emp is null or emp in (o.created_by, o.assigned_to)) and (srv is null or exists (select 1 from order_items i where i.order_id = o.id and i.service_id = srv)) group by 1) a on a.d = g.d
      left join (select biz_date(p.created_at) d, sum(p.cash_delta) c, -coalesce(sum(p.cash_delta) filter (where p.cash_delta < 0), 0) rf from payments p left join orders o on o.id = p.order_id where p.created_at >= t0 and p.created_at < t1 and (cus is null or p.customer_id = cus) and (emp is null or p.created_by = emp) and (sts is null or o.status = sts) and (srv is null or exists (select 1 from order_items i where i.order_id = o.id and i.service_id = srv)) group by 1) b on b.d = g.d
      where a.n is not null or b.c is not null) z;
  elsif p_type = 'payments' then
    select coalesce(jsonb_agg(z), '[]') into r from (select p.receipt_no, biz_date(p.created_at) date, c.name customer, o.order_no, p.kind, p.method, p.cash_delta amount, e.full_name employee, p.note
      from payments p join customers c on c.id = p.customer_id left join orders o on o.id = p.order_id left join profiles e on e.id = p.created_by
      where p.cash_delta <> 0 and p.created_at >= t0 and p.created_at < t1 and (cus is null or p.customer_id = cus) and (emp is null or p.created_by = emp) and (sts is null or o.status = sts) and (srv is null or exists (select 1 from order_items i where i.order_id = o.id and i.service_id = srv)) order by p.created_at) z;
  elsif p_type = 'debts' then -- current position, not limited by date
    select coalesce(jsonb_agg(z), '[]') into r from (select c.code, c.name customer, c.phone, count(*) orders, sum(o.total - o.paid) balance, min(biz_date(o.received_at)) oldest
      from orders o join order_statuses s on s.key = o.status join customers c on c.id = o.customer_id where s.kind <> 'cancelled' and o.total > o.paid and (cus is null or c.id = cus) and (sts is null or o.status = sts) group by c.id order by 5 desc) z;
  elsif p_type = 'expenses' then
    select coalesce(jsonb_agg(z), '[]') into r from (select x.spent_on date, x.category, x.amount, x.method, sp.name supplier, x.note, e.full_name employee
      from expenses x left join suppliers sp on sp.id = x.supplier_id left join profiles e on e.id = x.created_by where x.spent_on between p_from and p_to and (emp is null or x.created_by = emp) order by x.spent_on, x.created_at) z;
  elsif p_type = 'pnl' then
    with a as (select coalesce(sum(o.total),0) v, coalesce(sum(o.tax_amount),0) tax, coalesce(sum(o.discount_amount + o.loyalty_discount + o.adjustment),0) disc from orders o join order_statuses s on s.key = o.status where s.kind <> 'cancelled' and o.received_at >= t0 and o.received_at < t1),
    b as (select coalesce(sum(cash_delta),0) c from payments where created_at >= t0 and created_at < t1),
    e as (select category, sum(amount) v from expenses where spent_on between p_from and p_to group by 1)
    select jsonb_build_object('order_value', a.v, 'discounts', a.disc, 'tax', a.tax, 'revenue', a.v - a.tax, 'collected', b.c, 'expenses', (select coalesce(sum(v),0) from e),
      'by_category', (select coalesce(jsonb_object_agg(category, v), '{}') from e), 'profit', a.v - a.tax - (select coalesce(sum(v),0) from e), 'net_cash', b.c - (select coalesce(sum(v),0) from e)) into r from a, b;
  elsif p_type = 'employees' then
    select coalesce(jsonb_agg(z), '[]') into r from (select e.full_name employee, e.role,
      (select count(*) from orders o where o.created_by = e.id and o.received_at >= t0 and o.received_at < t1) orders_created,
      (select coalesce(sum(o.total),0) from orders o join order_statuses s on s.key = o.status where s.kind <> 'cancelled' and o.created_by = e.id and o.received_at >= t0 and o.received_at < t1) order_value,
      (select count(*) from orders o where o.assigned_to = e.id and o.received_at >= t0 and o.received_at < t1) assigned,
      (select count(*) from order_status_history h where h.changed_by = e.id and h.from_status is not null and h.created_at >= t0 and h.created_at < t1) status_changes,
      (select count(*) from deliveries d where d.employee_id = e.id and d.status = 'completed' and d.completed_at >= t0 and d.completed_at < t1) deliveries,
      (select coalesce(sum(cash_delta),0) from payments p where p.created_by = e.id and p.created_at >= t0 and p.created_at < t1) collected
      from profiles e where emp is null or e.id = emp order by e.full_name) z;
  elsif p_type = 'services' then
    select coalesce(jsonb_agg(z), '[]') into r from (select (array_agg(i.service_name order by o.received_at desc))[1] service, sum(i.qty) qty, count(distinct o.id) orders, sum(i.line_total) order_value
      from order_items i join orders o on o.id = i.order_id join order_statuses s on s.key = o.status where s.kind <> 'cancelled' and o.received_at >= t0 and o.received_at < t1 and (srv is null or i.service_id = srv) and (cus is null or o.customer_id = cus) and (sts is null or o.status = sts) and (emp is null or emp in (o.created_by, o.assigned_to))
      group by i.service_id order by 2 desc) z;
  elsif p_type = 'customers' then
    select coalesce(jsonb_agg(z), '[]') into r from (select c.code, c.name customer, c.phone, count(o.id) orders, sum(o.total) order_value, sum(o.paid) paid, sum(o.total - o.paid) balance, max(biz_date(o.received_at)) last_order
      from customers c join orders o on o.customer_id = c.id join order_statuses s on s.key = o.status where s.kind <> 'cancelled' and o.received_at >= t0 and o.received_at < t1 and (cus is null or c.id = cus) and (sts is null or o.status = sts) and (emp is null or emp in (o.created_by, o.assigned_to))
      group by c.id order by 5 desc) z;
  else raise exception 'invalid_input'; end if;
  return r;
end $$;

-- Full export for the owner (Settings → Backup).
create or replace function export_all() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t text; part jsonb; r jsonb := '{}';
begin
  perform require_role('owner');
  foreach t in array array['settings','profiles','customers','garments','services','service_prices','order_statuses','orders','order_items','order_status_history','payments','suppliers','expenses',
    'inventory_items','inventory_txns','loyalty_txns','closings','deliveries','message_templates','messages','audit_log'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from %I x', t) into part; r := r || jsonb_build_object(t, part);
  end loop;
  return jsonb_build_object('exported_at', now(), 'version', 1, 'tables', r);
end $$;
