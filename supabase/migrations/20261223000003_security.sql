-- Row level security and grants. Anonymous visitors can read nothing.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
  end loop;
  for t in select viewname from pg_views where schemaname = 'public' loop
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('grant select on %I to authenticated, service_role', t);
  end loop;
end $$;
grant usage on schema public to anon, authenticated, service_role;
grant usage on all sequences in schema public to service_role;
grant usage on sequence customer_code_seq to authenticated;

-- ---- read access
grant select on settings, profiles, customers, garments, services, service_prices, order_statuses, orders, order_items, order_status_history, payments,
  suppliers, expenses, inventory_items, inventory_txns, loyalty_txns, closings, deliveries, message_templates, messages, notifications, notification_reads, audit_log, push_subscriptions to authenticated;

-- (select fn()) lets Postgres evaluate the role once per query instead of once per row.
create policy r_settings on settings for select to authenticated using ((select my_role()) is not null);
create policy r_statuses on order_statuses for select to authenticated using ((select my_role()) is not null);
create policy r_profiles on profiles for select to authenticated using (id = (select auth.uid()) or (select is_role('owner','manager','receptionist')));
create policy r_notifications on notifications for select to authenticated using ((user_id = (select auth.uid()) and (select my_role()) is not null) or (user_id is null and (select my_role()) = any(roles)));
create policy r_reads on notification_reads for select to authenticated using (user_id = (select auth.uid()));
create policy r_push on push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
do $$ declare t text; begin
  foreach t in array array['customers','garments','services','service_prices','orders','order_items','order_status_history','payments','loyalty_txns','closings','deliveries','message_templates','messages'] loop
    execute format('create policy r_front on %I for select to authenticated using ((select is_role(''owner'',''manager'',''receptionist'')))', t);
  end loop;
  foreach t in array array['suppliers','expenses','inventory_items','inventory_txns'] loop
    execute format('create policy r_mgmt on %I for select to authenticated using ((select is_role(''owner'',''manager'')))', t);
  end loop;
end $$;
create policy r_audit on audit_log for select to authenticated using ((select is_role('owner','manager')));

-- ---- direct writes (only non-financial data; column grants protect computed fields)
grant insert (name, phone, phone2, whatsapp, address, notes, status, lang, discount_percent, created_by) on customers to authenticated;
grant update (name, phone, phone2, whatsapp, address, notes, status, lang, discount_percent) on customers to authenticated;
create policy w_customers_i on customers for insert to authenticated with check ((select is_role('owner','manager','receptionist')) and created_by = (select auth.uid())
  and ((select is_role('owner','manager')) or discount_percent = 0));
create policy w_customers_u on customers for update to authenticated using (deleted_at is null and (select is_role('owner','manager','receptionist'))) with check (deleted_at is null);
-- A receptionist may edit customers but not give them a standing discount or unblock them.
create or replace function guard_customer_edit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and (new.discount_percent <> old.discount_percent or (old.status = 'blocked' and new.status <> 'blocked'))
     and not is_role('owner','manager') then raise exception 'forbidden' using errcode = '42501'; end if;
  return new;
end $$;
create trigger guard_customer_edit before update on customers for each row execute function guard_customer_edit();

grant insert, update, delete on garments, services, service_prices to authenticated;
create policy w_garments on garments for all to authenticated using ((select is_role('owner','manager'))) with check ((select is_role('owner','manager')));
create policy w_services on services for all to authenticated using ((select is_role('owner','manager'))) with check ((select is_role('owner','manager')));
create policy w_prices on service_prices for all to authenticated using ((select is_role('owner','manager'))) with check ((select is_role('owner','manager')));

grant insert (key, name_ku, name_ar, name_en, kind, color, sort, active), update (name_ku, name_ar, name_en, kind, color, sort, active), delete on order_statuses to authenticated;
create policy w_statuses on order_statuses for all to authenticated using ((select is_role('owner'))) with check ((select is_role('owner')));

grant update on settings to authenticated;
create policy w_settings on settings for update to authenticated using ((select is_role('owner'))) with check ((select is_role('owner')));

grant update (full_name, phone, role, active) on profiles to authenticated;
create policy w_profiles on profiles for update to authenticated using ((select is_role('owner'))) with check ((select is_role('owner')));

grant insert (name, phone, address, notes, active), update (name, phone, address, notes, active) on suppliers to authenticated;
create policy w_suppliers_i on suppliers for insert to authenticated with check ((select is_role('owner','manager')));
create policy w_suppliers_u on suppliers for update to authenticated using ((select is_role('owner','manager')));
grant insert (name, category, unit, min_stock, active), update (name, category, unit, min_stock, active) on inventory_items to authenticated;
create policy w_items_i on inventory_items for insert to authenticated with check ((select is_role('owner','manager')));
create policy w_items_u on inventory_items for update to authenticated using ((select is_role('owner','manager')));

grant insert (key, lang, body, wa_template_name, wa_template_lang, wa_params), update (body, wa_template_name, wa_template_lang, wa_params) on message_templates to authenticated;
create policy w_templates_i on message_templates for insert to authenticated with check ((select is_role('owner','manager')));
create policy w_templates_u on message_templates for update to authenticated using ((select is_role('owner','manager')));

grant insert, update on notification_reads to authenticated;
create policy w_reads_i on notification_reads for insert to authenticated with check (user_id = (select auth.uid()));
create policy w_reads_u on notification_reads for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant insert, update, delete on push_subscriptions to authenticated;
create policy w_push on push_subscriptions for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and (select my_role()) is not null);

-- ---- function access: closed by default, then opened one by one
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop; end $$;
alter default privileges in schema public revoke execute on functions from public;
grant execute on function my_role(), is_role(text[]), normalize_phone(text), render_message(text,uuid,uuid,text), log_chat_opened(uuid,uuid,text,text,text,text,text),
  create_order(jsonb), update_order(uuid,jsonb), set_order_status(uuid,text,text,text), record_payment(uuid,numeric,text,text,uuid), refund_order(uuid,numeric,text,text,boolean),
  reverse_payment(uuid,text), add_credit(uuid,numeric,text,text), pay_out_credit(uuid,numeric,text,text), pay_debt(uuid,numeric,text,text), add_expense(jsonb), reverse_expense(uuid,text),
  move_stock(jsonb), schedule_delivery(jsonb), set_delivery_status(uuid,text,text), my_tasks(), my_deliveries(), delete_customer(uuid), adjust_points(uuid,int,text), scan_reminders(),
  day_summary(date), close_day(date,numeric,text), dashboard(), report(text,date,date,jsonb), export_all() to authenticated;
