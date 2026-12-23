begin;

alter table public.bom_items
  add column procurement text not null default 'internal',
  add column arrival_date date;
-- Existing empty routes do not distinguish purchased from subcontracted items.
update public.bom_items set procurement='unknown' where cardinality(processes)=0;
alter table public.bom_items
  drop constraint bom_items_plate_processes_check,
  add constraint bom_items_plate_processes_check check (
    procurement<>'internal' or kind<>'plate' or array['machining','grinding','wire']::text[] <@ processes),
  add constraint bom_procurement_check check (
    (procurement='internal' and cardinality(processes)>0 and arrival_date is null) or
    (procurement in ('purchase','outsource') and cardinality(processes)=0 and arrival_date is not null) or
    (procurement='unknown' and cardinality(processes)=0 and arrival_date is null));

-- Retain both the fixed-route and custom-process versions of the original trigger.
do $migration$
declare definition text;
begin
  definition:=pg_get_functiondef('app_private.bom_processing_only()'::regprocedure);
  definition:=regexp_replace(definition,'\mbegin\M',$patch$begin
    if new.procurement <> 'internal' then
      new.processes:='{}'::text[];
      return new;
    end if;$patch$,'i');
  if position('new.procurement' in definition)=0 then raise exception 'Unexpected BOM trigger'; end if;
  execute definition;

  -- Extend the existing upsert without bypassing role, revision or history checks.
  definition:=pg_get_functiondef('public.manage_entity_before_categories(text,jsonb,bigint)'::regprocedure);
  definition:=replace(definition,'notes,processes,is_archived) values(target,',
    'notes,processes,procurement,arrival_date,is_archived) values(target,');
  definition:=replace(definition,',selected_processes,coalesce(',
    $patch$,selected_processes,coalesce(payload->>'procurement','internal'),nullif(payload->>'arrivalDate','')::date,coalesce($patch$);
  definition:=replace(definition,'processes=excluded.processes,is_archived=',
    'processes=excluded.processes,procurement=excluded.procurement,arrival_date=excluded.arrival_date,is_archived=');
  if position('procurement,arrival_date,is_archived' in definition)=0 or position('arrivalDate' in definition)=0
    or position('excluded.procurement' in definition)=0 then raise exception 'Unexpected BOM upsert'; end if;
  execute definition;
end $migration$;
revoke all on function app_private.bom_processing_only() from public,anon,authenticated;

alter function public.read_planning() rename to read_planning_before_procurement;
revoke all on function public.read_planning_before_procurement() from public,anon,authenticated;
create function public.read_planning() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare snapshot jsonb;
begin
  snapshot:=public.read_planning_before_procurement();
  return jsonb_set(snapshot,'{bom}',coalesce((
    select jsonb_agg(item||jsonb_build_object('procurement',b.procurement,'arrivalDate',b.arrival_date) order by ord)
    from jsonb_array_elements(snapshot->'bom') with ordinality as entries(item,ord)
    join public.bom_items b on b.id=(item->>'id')::uuid
  ),'[]'::jsonb));
end $$;
revoke all on function public.read_planning() from public,anon;
grant execute on function public.read_planning() to authenticated;

-- Check only new mold tasks, after all lots and schedules in the batch are visible.
-- Later BOM changes may create warnings but must not erase or lock existing plans.
create function app_private.check_mold_registration() returns trigger
language plpgsql security definer set search_path='' as $$
declare mold uuid; start_at timestamp; last_assembly timestamptz; missing text;
begin
  select p.product_id, t.planned_start at time zone 'Asia/Tokyo' into mold,start_at
    from public.tasks t join public.parts p on p.id=t.part_id
    where t.id=new.id and p.scope='mold' and not p.is_archived;
  if mold is null then return null; end if;
  if new.process_code='trial' then
    select max(t.planned_end) into last_assembly from public.tasks t join public.parts p on p.id=t.part_id
      where p.product_id=mold and p.scope='mold' and not p.is_archived and t.process_code='assembly';
    if last_assembly is null then raise exception '先に型組の予定を登録してください。'; end if;
    if start_at::date <= (last_assembly at time zone 'Asia/Tokyo')::date then
      raise exception 'トライは型組終了の翌稼働日以降に登録してください。';
    end if;
  else
    if not exists(select 1 from public.bom_items where product_id=mold and not is_archived) then
      raise exception '型組の前にBOMを登録してください。';
    end if;
    if exists(select 1 from public.bom_items where product_id=mold and not is_archived
      and (procurement='unknown' or arrival_date>start_at::date)) then
      raise exception '調達区分と入荷予定日を確認してください。';
    end if;
    select b.name into missing from public.bom_items b cross join lateral unnest(b.processes) op(code)
      where b.product_id=mold and not b.is_archived and b.quantity>(
        select coalesce(sum(p.quantity),0) from public.parts p
        where p.product_id=mold and p.bom_id=b.id and not p.is_archived and p.scope='part'
          and exists(select 1 from public.tasks t where t.part_id=p.id and t.process_code=op.code))
      limit 1;
    if found then raise exception '%の必要工程を全数分ガントに登録してください。',missing; end if;
    if exists(select 1 from public.tasks t join public.parts p on p.id=t.part_id
      where p.product_id=mold and p.scope='part' and not p.is_archived and t.process_code not in ('assembly','trial')
      and coalesce(case when t.status='completed' then t.actual_end end,t.planned_end)>new.planned_start) then
      raise exception '型組は全加工終了後に登録してください。';
    end if;
  end if;
  if not exists(select 1 from public.calendar_days where date=start_at::date and is_working)
    or start_at::time<time '09:00' or start_at::time>=time '17:40'
    or (start_at::time>=time '12:00' and start_at::time<time '12:50')
    or (start_at::time>=time '15:00' and start_at::time<time '15:10') then
    raise exception '型組・トライは会社カレンダーの稼働時間内に開始してください。';
  end if;
  return null;
end $$;
revoke all on function app_private.check_mold_registration() from public,anon,authenticated;
create constraint trigger check_mold_registration after insert on public.tasks
  deferrable initially deferred for each row when (new.process_code in ('assembly','trial'))
  execute function app_private.check_mold_registration();
update public.schedule_state set revision=revision+1 where id=true;
commit;
