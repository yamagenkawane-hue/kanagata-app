begin;

alter table public.bom_items add column arrival_status text;
update public.bom_items set arrival_status='scheduled'
  where procurement in ('purchase','outsource');

-- Only an explicit undecided/received choice permits a missing date for external items.
alter table public.bom_items
  drop constraint bom_procurement_check,
  add constraint bom_procurement_check check (
    (procurement='internal' and cardinality(processes)>0 and arrival_date is null and arrival_status is null) or
    (procurement='unknown' and cardinality(processes)=0 and arrival_date is null and arrival_status is null) or
    (procurement in ('purchase','outsource') and cardinality(processes)=0 and arrival_status is not null and (
      (arrival_status='scheduled' and arrival_date is not null) or
      (arrival_status in ('undecided','received') and arrival_date is null)
    ))
  );

-- Preserve the existing catalog checks, audit, permissions and optimistic locking.
do $migration$
declare definition text;
begin
  definition:=pg_get_functiondef('public.manage_entity_before_categories(text,jsonb,bigint)'::regprocedure);
  definition:=replace(definition,'procurement,arrival_date,is_archived) values(target,',
    'procurement,arrival_date,arrival_status,is_archived) values(target,');
  definition:=replace(definition,$old$nullif(payload->>'arrivalDate','')::date,coalesce($old$,
    $new$nullif(payload->>'arrivalDate','')::date,
      coalesce(payload->>'arrivalStatus',case when payload->>'procurement' in ('purchase','outsource') then 'scheduled' end),
      coalesce($new$);
  definition:=replace(definition,'arrival_date=excluded.arrival_date,is_archived=',
    'arrival_date=excluded.arrival_date,arrival_status=excluded.arrival_status,is_archived=');
  if position('arrival_date,arrival_status,is_archived' in definition)=0 or position('arrivalStatus' in definition)=0
    or position('excluded.arrival_status' in definition)=0 then raise exception 'Unexpected BOM upsert'; end if;
  execute definition;

  definition:=pg_get_functiondef('public.read_planning()'::regprocedure);
  definition:=replace(definition,$old$'arrivalDate',b.arrival_date$old$,
    $new$'arrivalDate',b.arrival_date,'arrivalStatus',b.arrival_status$new$);
  if position('b.arrival_status' in definition)=0 then raise exception 'Unexpected BOM read'; end if;
  execute definition;

  definition:=pg_get_functiondef('app_private.check_mold_registration()'::regprocedure);
  definition:=replace(definition,'select b.name into missing from public.bom_items b cross join lateral',
    $new$select b.name into missing from public.bom_items b
      where b.product_id=mold and not b.is_archived and b.arrival_status='undecided' order by b.name limit 1;
    if found then raise exception '%は入荷日未定です。BOM設定を確認してください。',missing; end if;
    select b.name into missing from public.bom_items b cross join lateral$new$);
  if position('b.arrival_status' in definition)=0 then raise exception 'Unexpected mold registration check'; end if;
  execute definition;
end $migration$;
update public.schedule_state set revision=revision+1 where id=true;
commit;
