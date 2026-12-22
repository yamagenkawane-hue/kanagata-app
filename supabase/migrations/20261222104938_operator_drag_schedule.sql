begin;

-- The server replays the gestures. This RPC can only update the scheduling
-- columns of existing pending tasks, never insert a job or change its owner.
create function app_private.save_drag(session_hash text,actor_id uuid,changes jsonb,expected bigint)
returns bigint language plpgsql security definer set search_path='' as $$
declare
  actor uuid; item jsonb; old_task public.tasks; machine uuid; first_at timestamptz;
  last_at timestamptz; requested timestamptz; next_revision bigint;
begin
  if session_hash is not null then
    actor := (app_private.operator_request('member',session_hash,null,null,null)->>'id')::uuid;
  elsif exists(select 1 from public.profiles where user_id=actor_id and role='operator' and is_active) then
    actor := actor_id;
  end if;
  if actor is null then raise exception 'Invalid session' using errcode='42501'; end if;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('kplan.operator_only','on',true);
  perform app_private.lock_revision(expected);
  if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) not between 1 and 10000 then
    raise exception '変更する予定を確認してください。';
  end if;

  for item in select value from jsonb_array_elements(changes) loop
    select t.* into old_task from public.tasks t join public.parts p on t.part_id=p.id
      left join public.products x on x.id=p.product_id
      where t.id=(item->>'id')::uuid and t.status='pending' and t.actual_start is null
        and not p.is_archived and (p.scope='repair' or not x.is_archived)
        and not exists(select 1 from public.work_logs w where w.task_id=t.id and not w.is_deleted)
      for update of t;
    if not found then raise exception '実績のない未着手予定を選択してください。'; end if;
    machine := nullif(item->>'equipmentId','')::uuid;
    first_at := (item->>'plannedStart')::timestamptz;
    last_at := (item->>'plannedEnd')::timestamptz;
    requested := (item->>'earliestStart')::timestamptz;
    if old_task.is_fixed then
      if (machine,first_at,last_at,requested) is distinct from
         (old_task.equipment_id,old_task.planned_start,old_task.planned_end,old_task.requested_start)
        then raise exception '固定予定は移動できません。'; end if;
      -- Relative rank may change when a different task is moved around a fixed slot.
      update public.tasks set priority_order=(item->>'priority')::integer where id=old_task.id;
      continue;
    end if;
    if machine is distinct from old_task.equipment_id and
      (old_task.equipment_id is null or not exists(
        select 1 from public.equipment where id=machine and is_active and process_code=old_task.process_code
      )) then raise exception '同一工程の機械を選択してください。'; end if;
    if (first_at<>old_task.planned_start and mod(extract(epoch from first_at),1800)<>0)
      or requested>first_at or jsonb_typeof(item->'segments') is distinct from 'array'
      or not (select min(s)=first_at and max(e)=last_at and sum(extract(epoch from e-s))=old_task.duration_minutes*60
        from (select (value->>'start')::timestamptz s,(value->>'end')::timestamptz e
              from jsonb_array_elements(item->'segments')) ranges)
      or jsonb_array_length(item->'segments')=0 then raise exception '予定時刻と所要時間を確認してください。'; end if;
    update public.tasks set equipment_id=machine,requested_start=requested,planned_start=first_at,planned_end=last_at,
      priority_order=(item->>'priority')::integer where id=old_task.id;
    delete from public.task_segments where task_id=old_task.id;
    insert into public.task_segments(task_id,start_at,end_at)
      select old_task.id,(value->>'start')::timestamptz,(value->>'end')::timestamptz
        from jsonb_array_elements(item->'segments');
  end loop;
  perform app_private.normalize_priorities();
  update public.schedule_state set revision=revision+1 where id=true returning revision into next_revision;
  return next_revision;
end $$;

create function public.save_drag(session_hash text,actor_id uuid,changes jsonb,expected bigint)
returns bigint language sql security invoker set search_path='' as $$
  select app_private.save_drag(session_hash,actor_id,changes,expected);
$$;
revoke all on function public.save_drag(text,uuid,jsonb,bigint),
  app_private.save_drag(text,uuid,jsonb,bigint) from public,anon,authenticated;
grant execute on function public.save_drag(text,uuid,jsonb,bigint),
  app_private.save_drag(text,uuid,jsonb,bigint) to service_role;

-- Keep the legacy RPC logs. Record row-level history in the same transaction
-- and ignore version-only updates made by normalization and bulk plan saves.
create function app_private.record_history() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  prev jsonb; curr jsonb; obj jsonb; actor uuid := auth.uid(); who text;
  kind text := tg_table_name; target uuid; label text; action text;
  skip text[] := array['version','updated_at','created_at','updated_by','created_by','calendar_snapshot'];
begin
  if tg_table_name='change_logs' then
    -- register_login_profile is called with the service key, including at bootstrap.
    actor:=new.actor_id;
    kind:='profiles';
    curr:=jsonb_build_object('user_id',new.entity_id,'display_name',new.after_data->>'name','role',new.after_data->>'role');
  else
    if actor is null then return null; end if;
    if tg_op<>'INSERT' then prev:=to_jsonb(old)-skip; end if;
    if tg_op<>'DELETE' then curr:=to_jsonb(new)-skip; end if;
  end if;
  if prev is not distinct from curr then return null; end if;
  obj:=coalesce(curr,prev);
  target:=coalesce(nullif(obj->>'user_id','')::uuid,
    case when length(obj->>'id')=36 then (obj->>'id')::uuid end,
    (obj->>'part_id')::uuid,gen_random_uuid());
  select display_name into who from public.profiles where user_id=actor;
  action:=case when prev is null then '登録' when curr is null
      or (curr->>'is_deleted'='true' and prev->>'is_deleted'='false')
      or (curr->>'is_archived'='true' and prev->>'is_archived'='false') then '削除'
    when curr->>'is_active'='false' and prev->>'is_active'='true' then '停止'
    when (curr->>'is_archived'='false' and prev->>'is_archived'='true')
      or (curr->>'is_active'='true' and prev->>'is_active'='false') then '再開'
    else '変更' end;
  if kind in ('tasks','work_logs') then
    select concat_ws(' / ',x.name,p.name,t.process_code) into label
      from public.tasks t join public.parts p on t.part_id=p.id left join public.products x on x.id=p.product_id
      where t.id=case when kind='tasks' then target else (obj->>'task_id')::uuid end;
  elsif kind in ('bom_items','parts') then
    select concat_ws(' / ',x.name,obj->>'name') into label from public.products x where x.id=(obj->>'product_id')::uuid;
  end if;
  label:=coalesce(label,obj->>'name',obj->>'display_name',obj->>'date',obj->>'kind',obj->>'code','');
  insert into public.change_logs(actor_id,entity_type,entity_id,before_data,after_data)
  values(actor,'history:'||kind,target,prev,
    jsonb_build_object('action',action,'actor',who,'label',label,'values',curr,
      'operator',coalesce(current_setting('kplan.operator_only',true)='on',false)));
  return null;
end $$;
revoke all on function app_private.record_history() from public,anon,authenticated;
do $migration$
declare relation text;
begin
  foreach relation in array array['products','parts','equipment','profiles','calendar_days','company_settings',
    'company_breaks','estimate_settings','bom_categories','bom_names','bom_items','process_definitions','tasks','work_logs']
  loop
    if to_regclass('public.'||relation) is not null then
      execute format('create trigger history_row after insert or update or delete on public.%I for each row execute function app_private.record_history()',relation);
    end if;
  end loop;
end $migration$;
create trigger history_repair after insert or update or delete on app_private.wire_repair_items
  for each row execute function app_private.record_history();
create trigger history_registration after insert on public.change_logs for each row
  when (new.entity_type='login_user') execute function app_private.record_history();
create index change_logs_history_time on public.change_logs(created_at desc,id desc) where entity_type like 'history:%';
commit;
