begin;

alter table public.parts alter column product_id drop not null;
alter table public.parts drop constraint parts_scope_check;
alter table public.parts add constraint parts_scope_check check (
  (scope in ('part','mold') and product_id is not null) or
  (scope='repair' and product_id is null and bom_id is null and
   required_processes is not null and required_processes=array['wire']::text[])
);

create table app_private.wire_repair_items (
  part_id uuid not null references public.parts(id) on delete cascade,
  position integer not null check (position > 0),
  kind text not null check (kind in ('パンチ','ダイ','曲げコマ','プレート追加工','シム加工')),
  mold_id uuid references public.products(id),
  mold_name text not null check (length(btrim(mold_name)) between 1 and 120),
  quantity integer not null check (quantity between 1 and 1000000),
  due_date date,
  primary key(part_id, position)
);
revoke all on app_private.wire_repair_items from public, anon, authenticated;

-- Keep resource checks on the same physical task rows, including jobs without a parent mold.
do $migration$
declare proc regprocedure; definition text;
begin
  foreach proc in array array[
    'app_private.normalize_priorities()'::regprocedure,
    'public.manage_entity_before_categories(text,jsonb,bigint)'::regprocedure,
    'public.commit_plan_before_trial_next_day(jsonb,bigint,boolean)'::regprocedure,
    'public.save_actual(jsonb,bigint,boolean)'::regprocedure,
    'public.resolve_machine_overlap(jsonb,bigint)'::regprocedure
  ] loop
    definition:=pg_get_functiondef(proc);
    if position('join public.products x on x.id=p.product_id' in definition)=0 then
      raise exception '予定の対象金型判定を確認してください: %',proc;
    end if;
    definition:=replace(definition,'join public.products x on x.id=p.product_id','left join public.products x on x.id=p.product_id');
    definition:=replace(definition,'not x.is_archived','not coalesce(x.is_archived,false)');
    execute definition;
  end loop;
end $migration$;

alter function public.commit_plan(jsonb,bigint,boolean) rename to commit_plan_before_wire_repairs;
revoke all on function public.commit_plan_before_wire_repairs(jsonb,bigint,boolean) from public,anon,authenticated;
create function public.commit_plan(payload jsonb, expected bigint, accept_overlap boolean default false)
returns bigint language plpgsql security definer set search_path='' as $$
declare job jsonb; item jsonb; job_id uuid; mold_id_value uuid; mold_label text; item_count integer;
  was_dirty boolean; added_repair boolean:=false; saved_revision bigint;
begin
  perform app_private.lock_revision(expected);
  if app_private.member_role() is distinct from 'admin' then raise exception '管理者のみ操作できます' using errcode='42501'; end if;
  select needs_recalculation into was_dirty from public.schedule_state where id=true;
  for job in select value from jsonb_array_elements(payload->'parts') where value->>'scope'='repair' loop
    job_id:=(job->>'id')::uuid;
    if exists(select 1 from public.parts where id=job_id and scope='repair') then continue; end if;
    if jsonb_typeof(job->'repairItems') is distinct from 'array' or jsonb_array_length(job->'repairItems') not between 1 and 100 then
      raise exception '修理部品は加工ごとに1〜100行指定してください';
    end if;
    if (select count(*) from jsonb_array_elements(payload->'tasks') t where t->>'partId'=job_id::text and t->>'process'='wire')<>1 then
      raise exception '修理加工にはワイヤー予定が1件必要です';
    end if;
    added_repair:=true;
    insert into public.parts(id,name,quantity,scope,required_processes)
      values(job_id,job->>'name',1,'repair',array['wire']);
    item_count:=0;
    for item in select value from jsonb_array_elements(job->'repairItems') loop
      mold_id_value:=nullif(item->>'moldId','')::uuid;
      mold_label:=btrim(item->>'moldName');
      if mold_id_value is not null then
        select name into strict mold_label from public.products where id=mold_id_value and not is_archived;
      end if;
      item_count:=item_count+1;
      insert into app_private.wire_repair_items(part_id,position,kind,mold_id,mold_name,quantity,due_date)
        values(job_id,item_count,item->>'kind',mold_id_value,mold_label,(item->>'quantity')::integer,nullif(item->>'dueDate','')::date);
    end loop;
  end loop;
  saved_revision:=public.commit_plan_before_wire_repairs(payload,expected,accept_overlap);
  if added_repair and was_dirty then update public.schedule_state set needs_recalculation=true where id=true; end if;
  return saved_revision;
end $$;
revoke all on function public.commit_plan(jsonb,bigint,boolean) from public,anon;
grant execute on function public.commit_plan(jsonb,bigint,boolean) to authenticated;

alter function public.read_planning() rename to read_planning_before_wire_repairs;
revoke all on function public.read_planning_before_wire_repairs() from public,anon,authenticated;
create function public.read_planning() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare snapshot jsonb;
begin
  snapshot:=public.read_planning_before_wire_repairs();
  return jsonb_set(snapshot,'{parts}',coalesce((
    select jsonb_agg(case when part->>'scope'='repair' then part || jsonb_build_object(
      'productId','','repairItems',(select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'kind',i.kind,'moldId',i.mold_id,'moldName',coalesce(m.name,i.mold_name),'quantity',i.quantity,'dueDate',i.due_date
      )) order by i.position) from app_private.wire_repair_items i left join public.products m on m.id=i.mold_id where i.part_id=(part->>'id')::uuid)
    ) else part end order by pos)
    from jsonb_array_elements(snapshot->'parts') with ordinality as parts(part,pos)
  ),'[]'::jsonb));
end $$;
revoke all on function public.read_planning() from public,anon;
grant execute on function public.read_planning() to authenticated;
commit;
