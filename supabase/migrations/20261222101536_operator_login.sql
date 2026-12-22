-- Name selection never creates a Supabase Auth session, even for an administrator.
begin;
create table app_private.operator_sessions (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  expires_at timestamptz not null
);
create index operator_session_expiry on app_private.operator_sessions(expires_at);
create index operator_session_user on app_private.operator_sessions(user_id);
alter table app_private.operator_sessions enable row level security;
revoke all on app_private.operator_sessions from public, anon, authenticated, service_role;

-- Keep the selected identity for work log attribution but cap the effective role.
create or replace function app_private.member_role() returns text
language sql stable security definer set search_path='' as $$
  select case when current_setting('kplan.operator_only',true)='on' then 'operator' else p.role end
  from public.profiles p where p.user_id=(select auth.uid()) and p.is_active;
$$;

create function app_private.operator_request(
  action text, session_hash text, member_id uuid, work jsonb, revision bigint
) returns jsonb language plpgsql security definer set search_path='' as $$
declare person record;
begin
  if action='list' then
    return (select coalesce(jsonb_agg(jsonb_build_object('id',p.user_id,'name',p.display_name)
      order by p.display_name,p.user_id),'[]'::jsonb)
      from public.profiles p join auth.users u on u.id=p.user_id
      where p.is_active and (u.banned_until is null or u.banned_until<=now()) and u.deleted_at is null);
  end if;
  if session_hash is null or session_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid session' using errcode='42501';
  end if;
  if action='logout' then
    delete from app_private.operator_sessions where token_hash=session_hash;
    return 'true'::jsonb;
  end if;
  if action='login' then
    delete from app_private.operator_sessions where expires_at<=now();
    insert into app_private.operator_sessions(token_hash,user_id,expires_at)
      select session_hash,p.user_id,now()+interval '12 hours'
      from public.profiles p join auth.users u on u.id=p.user_id
      where p.user_id=member_id and p.is_active and u.deleted_at is null
        and (u.banned_until is null or u.banned_until<=now());
    return to_jsonb(found);
  end if;
  select p.user_id,p.display_name into person from app_private.operator_sessions s
    join public.profiles p on p.user_id=s.user_id join auth.users u on u.id=p.user_id
    where s.token_hash=session_hash and s.expires_at>now() and p.is_active
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now());
  if not found then raise exception 'Invalid session' using errcode='42501'; end if;
  if action='member' then
    return jsonb_build_object('id',person.user_id,'name',person.display_name);
  end if;
  perform set_config('request.jwt.claim.sub',person.user_id::text,true);
  perform set_config('kplan.operator_only','on',true);
  if action='read' then return public.read_planning(); end if;
  if action='actual' then return to_jsonb(public.save_actual(work,revision,false)); end if;
  raise exception 'Invalid action' using errcode='42501';
end $$;

create function public.operator_request(
  action text, session_hash text default null, member_id uuid default null,
  work jsonb default null, revision bigint default null
) returns jsonb language sql security invoker set search_path='' as $$
  select app_private.operator_request(action,session_hash,member_id,work,revision);
$$;
revoke all on function app_private.operator_request(text,text,uuid,jsonb,bigint),
  public.operator_request(text,text,uuid,jsonb,bigint) from public,anon,authenticated;
grant usage on schema app_private to service_role;
grant execute on function app_private.operator_request(text,text,uuid,jsonb,bigint),
  public.operator_request(text,text,uuid,jsonb,bigint) to service_role;
-- Serialize password resets and promotions across the separate Auth and profile writes.
create table app_private.operator_changes (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  key_id uuid not null,
  actor uuid not null,
  until_at timestamptz not null
);
alter table app_private.operator_changes enable row level security;
revoke all on app_private.operator_changes from public,anon,authenticated,service_role;

create function app_private.check_promotion() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.role='admin' and (tg_op='INSERT' or old.role is distinct from 'admin')
     and auth.uid() is not null and current_setting('kplan.promotion',true) is distinct from new.user_id::text then
    raise exception '管理者用のIDとパスワードを設定してください' using errcode='42501';
  end if;
  if not new.is_active then delete from app_private.operator_sessions where user_id=new.user_id; end if;
  return new;
end $$;
revoke all on function app_private.check_promotion() from public,anon,authenticated;
-- The standalone PostgreSQL edition uses its own credential workflow.
do $$ begin
 if exists(select 1 from information_schema.columns where table_schema='auth' and table_name='users' and column_name='deleted_at') then
  create trigger require_admin_credentials before insert or update on public.profiles
    for each row execute function app_private.check_promotion();
 end if;
end $$;

create function app_private.operator_change(
  action text, actor_id uuid, target_id uuid, change_key uuid, details jsonb, revision bigint
) returns void language plpgsql security definer set search_path='' as $$
begin
  if action='release' then
    delete from app_private.operator_changes where user_id=target_id and key_id=change_key and actor=actor_id;
    return;
  end if;
  if not exists(select 1 from public.profiles where user_id=actor_id and is_active and role='admin') then
    raise exception '管理者でログインしてください' using errcode='42501';
  end if;
  perform set_config('request.jwt.claim.sub',actor_id::text,true);
  if revision is not null then perform app_private.lock_revision(revision); end if;
  perform 1 from public.profiles where user_id=target_id and role='operator' and (is_active or revision is not null) for update;
  if not found then raise exception '一般ユーザーを選択してください' using errcode='42501'; end if;
  if action='reserve' then
    delete from app_private.operator_changes where user_id=target_id and until_at<=now();
    insert into app_private.operator_changes values(target_id,change_key,actor_id,now()+interval '2 minutes');
  elsif action='promote' and revision is not null and exists(
    select 1 from app_private.operator_changes where user_id=target_id and key_id=change_key and actor=actor_id and until_at>now()
  ) then
    perform set_config('kplan.promotion',target_id::text,true);
    perform public.manage_entity('user',jsonb_build_object('id',target_id,'name',details->>'name',
      'active',(details->>'active')::boolean,'role','admin'),revision);
  else raise exception '操作をやり直してください' using errcode='42501';
  end if;
end $$;
create function public.operator_change(
  action text, actor_id uuid, target_id uuid, change_key uuid, details jsonb default null, revision bigint default null
) returns void language sql security invoker set search_path='' as $$
  select app_private.operator_change(action,actor_id,target_id,change_key,details,revision);
$$;
revoke all on function app_private.operator_change(text,uuid,uuid,uuid,jsonb,bigint),
  public.operator_change(text,uuid,uuid,uuid,jsonb,bigint) from public,anon,authenticated;
grant execute on function app_private.operator_change(text,uuid,uuid,uuid,jsonb,bigint),
  public.operator_change(text,uuid,uuid,uuid,jsonb,bigint) to service_role;
commit;
