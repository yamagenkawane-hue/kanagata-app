begin;

create table app_private.machine_maintenance (
  id uuid primary key,
  equipment_id uuid not null references public.equipment(id),
  kind text not null check (kind in ('定期点検','故障','修理','清掃','その他')),
  start_at timestamptz not null,
  end_at timestamptz,
  worker_id uuid not null references public.profiles(user_id),
  notes text not null default '' check (length(notes)<=500),
  check (end_at is null or start_at<end_at)
);
create index maintenance_machine_start on app_private.machine_maintenance(equipment_id,start_at);
create index maintenance_worker on app_private.machine_maintenance(worker_id);
revoke all on app_private.machine_maintenance from public,anon,authenticated;
create trigger history_row after insert or update or delete on app_private.machine_maintenance
  for each row execute function app_private.record_history();

alter function public.read_planning() rename to read_planning_before_maintenance;
revoke all on function public.read_planning_before_maintenance() from public,anon,authenticated;
create function public.read_planning() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare snapshot jsonb;
begin
  snapshot:=public.read_planning_before_maintenance();
  return snapshot || jsonb_build_object('maintenance',coalesce((
    select jsonb_agg(jsonb_build_object('id',id,'equipmentId',equipment_id,'kind',kind,
      'start',start_at,'end',end_at,'workerId',worker_id,'notes',notes) order by start_at desc)
    from app_private.machine_maintenance),'[]'::jsonb));
end $$;
revoke all on function public.read_planning() from public,anon;
grant execute on function public.read_planning() to authenticated;

-- Validate the final intervals, including split shifts. Ignore untouched jobs held
-- during an open outage when the plan RPC upserts the entire snapshot.
create function app_private.check_machine_stop() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status<>'pending' or new.equipment_id is null then return null; end if;
  if tg_op='UPDATE' and (old.equipment_id,old.planned_start,old.planned_end,old.status,old.duration_minutes)
    is not distinct from (new.equipment_id,new.planned_start,new.planned_end,new.status,new.duration_minutes) then return null; end if;
  if exists(select 1 from app_private.machine_maintenance m
    left join public.task_segments s on s.task_id=new.id
    where m.equipment_id=new.equipment_id
    and tstzrange(m.start_at,m.end_at,'[)') && tstzrange(coalesce(s.start_at,new.planned_start),coalesce(s.end_at,new.planned_end),'[)'))
    then raise exception '機械メンテナンスと重なっています。別の日時か機械を選択してください。'; end if;
  return null;
end $$;
revoke all on function app_private.check_machine_stop() from public,anon,authenticated;
create constraint trigger check_machine_stop after insert or update on public.tasks
  deferrable initially deferred for each row execute function app_private.check_machine_stop();

-- Only the application server may supply replayed changes. Never accept
-- schedule changes from browser sessions directly.
create function app_private.save_maintenance(session_hash text,actor_id uuid,payload jsonb,changes jsonb,expected bigint)
returns bigint language plpgsql security definer set search_path='' as $$
declare
  actor uuid; target uuid:=(payload->>'id')::uuid; machine uuid; worker uuid; item jsonb;
  first_at timestamptz; last_at timestamptz; next_revision bigint;
begin
  if session_hash is not null then
    actor:=(app_private.operator_request('member',session_hash,null,null,null)->>'id')::uuid;
  else
    select user_id into actor from public.profiles where user_id=actor_id and is_active;
  end if;
  if actor is null then raise exception 'Invalid session' using errcode='42501'; end if;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  if session_hash is not null or exists(select 1 from public.profiles where user_id=actor and role='operator') then
    perform set_config('kplan.operator_only','on',true);
  end if;
  perform app_private.lock_revision(expected);
  if payload->>'action'='delete' then
    delete from app_private.machine_maintenance where id=target;
    if not found then raise exception '削除対象がありません。'; end if;
  else
    machine:=(payload->>'equipmentId')::uuid;
    worker:=(payload->>'workerId')::uuid;
    first_at:=(payload->>'start')::timestamptz;
    last_at:=(payload->>'end')::timestamptz;
    if not exists(select 1 from public.equipment where id=machine and is_active and process_code not in ('assembly','trial'))
      or not exists(select 1 from public.profiles where user_id=worker and is_active)
      then raise exception '機械と担当者を確認してください。'; end if;
    if exists(select 1 from app_private.machine_maintenance where equipment_id=machine and id<>target
      and tstzrange(start_at,end_at,'[)') && tstzrange(first_at,last_at,'[)'))
      then raise exception '別のメンテナンスと重なっています。'; end if;
    if payload->>'action'='create' then
      insert into app_private.machine_maintenance values(target,machine,payload->>'kind',first_at,last_at,worker,payload->>'notes');
    elsif payload->>'action'='update' then
      update app_private.machine_maintenance set equipment_id=machine,kind=payload->>'kind',
        start_at=first_at,end_at=last_at,worker_id=worker,notes=payload->>'notes' where id=target;
      if not found then raise exception '更新対象がありません。'; end if;
    else raise exception '操作を確認してください。'; end if;
    for item in select value from jsonb_array_elements(changes) loop
      update public.tasks t set planned_start=(item->>'plannedStart')::timestamptz,
        planned_end=(item->>'plannedEnd')::timestamptz
        where t.id=(item->>'id')::uuid and t.status='pending' and not t.is_fixed and t.actual_start is null
        and t.planned_start<(item->>'plannedStart')::timestamptz
        and not exists(select 1 from public.work_logs l where l.task_id=t.id and not l.is_deleted);
      if not found then raise exception '実績のない未着手予定のみ調整できます。'; end if;
      delete from public.task_segments where task_id=(item->>'id')::uuid;
      insert into public.task_segments(task_id,start_at,end_at)
        select (item->>'id')::uuid,(value->>'start')::timestamptz,(value->>'end')::timestamptz
        from jsonb_array_elements(item->'segments');
    end loop;
    if exists(select 1 from public.tasks t join public.parts p on p.id=t.part_id
      left join public.products x on x.id=p.product_id left join public.task_segments s on s.task_id=t.id
      where t.equipment_id=machine and not p.is_archived and (p.scope='repair' or not x.is_archived)
      and (t.status='running' or (last_at is not null and t.status='pending'))
      and tstzrange(first_at,last_at,'[)') && tstzrange(coalesce(s.start_at,t.planned_start),coalesce(s.end_at,t.planned_end),'[)'))
      then raise exception '停止時間内に加工予定が残っています。予定を確認してください。'; end if;
  end if;
  update public.schedule_state set revision=revision+1 where id=true returning revision into next_revision;
  return next_revision;
end $$;
create function public.save_maintenance(session_hash text,actor_id uuid,payload jsonb,changes jsonb,expected bigint)
returns bigint language sql security invoker set search_path='' as $$
  select app_private.save_maintenance(session_hash,actor_id,payload,changes,expected);
$$;
revoke all on function public.save_maintenance(text,uuid,jsonb,jsonb,bigint),
  app_private.save_maintenance(text,uuid,jsonb,jsonb,bigint) from public,anon,authenticated;
grant execute on function public.save_maintenance(text,uuid,jsonb,jsonb,bigint),
  app_private.save_maintenance(text,uuid,jsonb,jsonb,bigint) to service_role;
do $$ begin
  if exists(select 1 from pg_roles where rolname='kplan_app') then
    grant usage on schema app_private to kplan_app;
    grant execute on function public.read_planning(),public.save_maintenance(text,uuid,jsonb,jsonb,bigint),
      app_private.save_maintenance(text,uuid,jsonb,jsonb,bigint) to kplan_app;
  end if;
end $$;
commit;
