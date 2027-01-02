-- Pitwall Party: database structure snapshot, taken Dec 14, 2026 from the Supabase project "Public Apps".
-- Structure only: no data and no secret values. Run on a new, empty Supabase project.

set check_function_bodies = off;

create extension if not exists pg_cron;

create extension if not exists pg_net;

create extension if not exists pg_stat_statements;

create extension if not exists pgcrypto;

create extension if not exists supabase_vault;

create extension if not exists "uuid-ossp";

create type public.ledger_kind as enum ('payment_in', 'payout');

create type public.pick_source as enum ('submitted', 'carried_over', 'admin');

create type public.race_status as enum ('scheduled', 'open', 'locked', 'results_pending', 'final', 'cancelled');

create type public.result_status as enum ('classified', 'nc', 'dnf', 'dns', 'dq');

create sequence if not exists public.announcements_id_seq;

create sequence if not exists public.app_notices_id_seq;

create sequence if not exists public.audit_log_id_seq;

create sequence if not exists public.automation_requests_id_seq;

create sequence if not exists public.driver_replacements_id_seq;

create sequence if not exists public.drivers_id_seq;

create sequence if not exists public.inbox_id_seq;

create sequence if not exists public.leagues_id_seq;

create sequence if not exists public.notification_queue_id_seq;

create sequence if not exists public.payments_id_seq;

create sequence if not exists public.privilege_groups_id_seq;

create sequence if not exists public.push_subscriptions_id_seq;

create sequence if not exists public.races_id_seq;

create sequence if not exists public.season_adjustments_id_seq;

create sequence if not exists public.seasons_id_seq;

create table public.announcements (
  id integer not null,
  created_at timestamp with time zone not null,
  created_by uuid,
  title text not null,
  body text not null,
  push_count integer not null,
  email_count integer not null,
  nobody_count integer not null,
  league_id integer not null
);

create table public.app_meta (
  key text not null,
  value text not null
);

create table public.app_notices (
  id bigint not null,
  at timestamp with time zone not null,
  kind text not null,
  year integer,
  text text not null,
  dismissed boolean not null
);

create table public.audit_log (
  id bigint not null,
  at timestamp with time zone not null,
  user_id uuid,
  table_name text not null,
  op text not null,
  row_data jsonb
);

create table public.automation_requests (
  id bigint not null,
  kind text not null,
  season_id integer,
  race_id integer,
  round integer,
  year integer,
  request_id bigint not null,
  created_at timestamp with time zone not null,
  handled boolean not null
);

create table public.driver_replacements (
  id integer not null,
  season_id integer not null,
  out_driver_id integer not null,
  in_driver_id integer not null,
  effective_round integer not null
);

create table public.drivers (
  id integer not null,
  code text,
  name text not null,
  headshot_url text,
  team text,
  nickname text,
  vegas_odds numeric
);

create table public.fia_standings (
  season_id integer not null,
  after_round integer not null,
  driver_id integer not null,
  points numeric not null,
  tiebreak_points numeric not null
);

create table public.inbox (
  id bigint not null,
  owner_id uuid not null,
  kind text not null,
  title text not null,
  body text not null,
  url text,
  race_id integer,
  created_at timestamp with time zone not null
);

create table public.invites (
  email text not null,
  display_name text not null,
  season_id integer,
  created_by uuid,
  created_at timestamp with time zone not null,
  claimed_by uuid,
  claimed_at timestamp with time zone,
  league_id integer not null,
  make_admin boolean not null
);

create table public.league_members (
  league_id integer not null,
  user_id uuid not null,
  role text not null,
  permissions text[] not null,
  group_id integer
);

create table public.leagues (
  id integer not null,
  name text not null,
  admin_email text,
  created_by uuid,
  created_at timestamp with time zone not null,
  is_test boolean not null,
  use_team_names boolean not null default false
);

create table public.notif_config (
  id integer not null,
  vapid_public text,
  vapid_private text,
  function_url text,
  secret text,
  app_url text,
  remind_hours integer[] not null
);

create table public.notification_queue (
  id bigint not null,
  owner_id uuid not null,
  race_id integer,
  kind text not null,
  window_hours integer,
  channel text not null,
  title text not null,
  body text not null,
  url text not null,
  to_address text,
  status text not null,
  attempts integer not null,
  error text,
  created_at timestamp with time zone not null,
  claimed_at timestamp with time zone,
  sent_at timestamp with time zone
);

create table public.payments (
  id bigint not null,
  season_id integer not null,
  owner_id uuid not null,
  kind ledger_kind not null,
  amount numeric(10,2) not null,
  paid_on date not null,
  note text
);

create table public.picks (
  race_id integer not null,
  owner_id uuid not null,
  row_rank integer not null,
  source pick_source not null,
  submitted_at timestamp with time zone not null
);

create table public.privilege_groups (
  id integer not null,
  name text not null,
  description text not null,
  scope text not null,
  is_admin boolean not null,
  is_system boolean not null,
  perms jsonb not null,
  created_at timestamp with time zone not null
);

create table public.profiles (
  user_id uuid not null,
  display_name text not null,
  is_admin boolean not null,
  permissions text[] not null,
  notify_email boolean not null,
  notify_push boolean not null,
  timezone text not null,
  created_at timestamp with time zone not null,
  approved boolean not null,
  is_placeholder boolean not null,
  notify_results boolean not null,
  remind_hours integer[],
  spoiler_guard boolean not null,
  is_principal boolean not null,
  group_id integer
);

create table public.push_subscriptions (
  id bigint not null,
  owner_id uuid not null,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamp with time zone not null
);

create table public.race_entries (
  race_id integer not null,
  driver_id integer not null
);

create table public.races (
  id integer not null,
  season_id integer not null,
  round integer not null,
  name text not null,
  fp1_start timestamp with time zone,
  race_start timestamp with time zone,
  pick_deadline timestamp with time zone,
  pot_pct numeric(8,4) not null,
  status race_status not null,
  sheet_published boolean not null,
  pot_moved_pct numeric(8,4) not null,
  locality text,
  country text,
  is_sprint boolean not null
);

create table public.recap_cache (
  season_id integer not null,
  data jsonb not null,
  built_at timestamp with time zone not null
);

create table public.results (
  race_id integer not null,
  session_type text not null,
  driver_id integer not null,
  finish_position integer not null,
  status result_status not null,
  raw_position_text text,
  raw_status text,
  needs_review boolean not null
);

create table public.season_adjustments (
  id bigint not null,
  season_id integer not null,
  owner_id uuid not null,
  amount numeric not null,
  reason text not null
);

create table public.season_owners (
  season_id integer not null,
  owner_id uuid not null,
  next_status text not null
);

create table public.season_scoring (
  season_id integer not null,
  session_type text not null,
  enabled boolean not null,
  points_table integer[] not null,
  triple_bonus numeric not null,
  pot_mode text not null,
  sprint_pot_pct numeric not null,
  quad_bonus numeric not null
);

create table public.seasons (
  id integer not null,
  year integer not null,
  buy_in numeric(10,2) not null,
  retainer numeric(10,2) not null,
  podium_prizes numeric[] not null,
  picks_per_owner integer not null,
  multipliers numeric[] not null,
  pot_min_pct numeric(8,4) not null,
  pot_max_pct numeric(8,4) not null,
  pot_step numeric(8,4) not null,
  timezone text not null,
  created_at timestamp with time zone not null,
  review_results boolean not null,
  review_sheets boolean not null,
  redistribute_unscored_pot boolean not null,
  pick_deadline_before_fp1 interval not null,
  first_order text not null,
  league_id integer not null
);

create table public.sheet_rows (
  race_id integer not null,
  row_rank integer not null,
  multiplier numeric not null,
  driver_id integer not null
);

create table public.sprint_picks (
  race_id integer not null,
  owner_id uuid not null,
  row_rank integer not null
);

create table public.user_flags (
  owner_id uuid not null,
  key text not null,
  value text not null
);

CREATE OR REPLACE FUNCTION public.add_league_member(p_league integer, p_user uuid, p_role text DEFAULT 'member'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_g int;
begin
  if not (is_principal() or exists (select 1 from league_members where league_id = p_league and user_id = auth.uid() and role = 'admin')) then raise exception 'Not allowed'; end if;
  if p_role not in ('admin', 'member') then raise exception 'Unknown role'; end if;
  if exists (select 1 from profiles where user_id = p_user and is_principal) and not is_principal() then raise exception 'Not allowed'; end if;
  select id into v_g from privilege_groups where scope = 'league' and name = case when p_role = 'admin' then 'League Admin' else 'User' end;
  insert into league_members (league_id, user_id, role, group_id) values (p_league, p_user, p_role, v_g)
    on conflict (league_id, user_id) do update set role = excluded.role, group_id = excluded.group_id;
  perform apply_member_group(p_league, p_user);
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_set_picks(p_race_id integer, p_owner uuid, p_rows integer[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_perm_race('picks', p_race_id) then raise exception 'Not allowed'; end if;
  delete from picks where race_id = p_race_id and owner_id = p_owner;
  insert into picks (race_id, owner_id, row_rank, source) select p_race_id, p_owner, x, 'admin' from unnest(p_rows) x;
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_set_sprint_pick(p_race_id integer, p_owner uuid, p_row_rank integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_perm_race('picks', p_race_id) then raise exception 'Not allowed'; end if;
  if not exists (select 1 from picks where race_id = p_race_id and owner_id = p_owner and row_rank = p_row_rank) then raise exception 'That is not one of the owner''s picks'; end if;
  insert into sprint_picks values (p_race_id, p_owner, p_row_rank) on conflict (race_id, owner_id) do update set row_rank = excluded.row_rank;
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_user_directory()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_pr boolean := is_principal(); v_all boolean; v_view int[]; v_edit int[]; v_rows jsonb; v_lg jsonb; v_years jsonb;
begin
  v_all := v_pr or exists (select 1 from profiles where user_id = auth.uid() and group_id is not null and (is_admin or 'users' = any (permissions) or 'view:users' = any (permissions)));
  select coalesce(array_agg(x), '{}') into v_view from my_view_leagues('users') x;
  select coalesce(array_agg(x), '{}') into v_edit from my_perm_leagues('users') x;
  if not (v_all or coalesce(array_length(v_view, 1), 0) > 0) then raise exception 'Not allowed'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'is_test', l.is_test, 'can_assign', l.id = any (v_edit)) order by l.id), '[]')
    into v_lg from leagues l where (v_all or l.id = any (v_view)) and (v_pr or not l.is_test);
  select coalesce(jsonb_agg(distinct s.year order by s.year desc), '[]') into v_years from seasons s where s.league_id in (select (e ->> 'id')::int from jsonb_array_elements(v_lg) e);
  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by lower(t.display_name)), '[]') into v_rows from (
    select p.user_id, p.display_name, u.email, p.approved, p.is_placeholder, p.is_principal, p.group_id as app_group,
           (select coalesce(jsonb_agg(jsonb_build_object('league_id', lm.league_id, 'league', l.name, 'group_id', lm.group_id, 'role', lm.role,
                     'years', (select coalesce(jsonb_agg(distinct s.year order by s.year), '[]') from season_owners so join seasons s on s.id = so.season_id
                                where so.owner_id = p.user_id and s.league_id = lm.league_id)) order by l.id), '[]')
              from league_members lm join leagues l on l.id = lm.league_id
             where lm.user_id = p.user_id and (v_all or lm.league_id = any (v_view)) and (v_pr or not l.is_test)) as leagues
      from profiles p left join auth.users u on u.id = p.user_id
     where v_all or exists (select 1 from league_members lm where lm.user_id = p.user_id and lm.league_id = any (v_view))
  ) t;
  return jsonb_build_object('users', v_rows, 'leagues', v_lg, 'years', v_years, 'principal', v_pr, 'can_assign_app', v_pr);
end $function$
;

CREATE OR REPLACE FUNCTION public.apply_member_group(p_league integer, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update league_members lm
     set role = case when g.is_admin then 'admin' else 'member' end,
         permissions = group_perm_array(g.perms)
    from privilege_groups g
   where g.id = lm.group_id and lm.league_id = p_league and lm.user_id = p_user;
end $function$
;

CREATE OR REPLACE FUNCTION public.apply_profile_group(p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update profiles p
     set is_admin = (select bool_and(coalesce(g.perms ->> k, '') = 'edit') from unnest(valid_perm_keys()) k),
         permissions = group_perm_array(g.perms)
    from privilege_groups g
   where g.id = p.group_id and p.user_id = p_user and not p.is_principal;
end $function$
;

CREATE OR REPLACE FUNCTION public.audit_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into audit_log (user_id, table_name, op, row_data)
  values (auth.uid(), tg_table_name, tg_op, case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end);
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.auto_ingest_results(p_race_id integer, p_body jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare res jsonb := p_body #> '{MRData,RaceTable,Races,0,Results}'; x jsonb; rows jsonb;
begin
  if res is null or jsonb_array_length(res) = 0 then return 0; end if;
  for x in select * from jsonb_array_elements(res) loop
    insert into drivers (code, name, team)
    values (x #>> '{Driver,code}', trim(coalesce(x #>> '{Driver,givenName}', '') || ' ' || coalesce(x #>> '{Driver,familyName}', '')), x #>> '{Constructor,name}')
    on conflict (code) do nothing;
  end loop;
  select jsonb_agg(jsonb_build_object('code', e #>> '{Driver,code}', 'position', e->>'position', 'position_text', e->>'positionText', 'status', e->>'status'))
    into rows from jsonb_array_elements(res) e;
  return import_race_results(p_race_id, rows, 'race');
end $function$
;

CREATE OR REPLACE FUNCTION public.auto_ingest_sprint(p_race_id integer, p_body jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare res jsonb := p_body #> '{MRData,RaceTable,Races,0,SprintResults}'; x jsonb; rows jsonb;
begin
  if res is null or jsonb_array_length(res) = 0 then return 0; end if;
  for x in select * from jsonb_array_elements(res) loop
    insert into drivers (code, name, team)
    values (x #>> '{Driver,code}', trim(coalesce(x #>> '{Driver,givenName}', '') || ' ' || coalesce(x #>> '{Driver,familyName}', '')), x #>> '{Constructor,name}')
    on conflict (code) do nothing;
  end loop;
  select jsonb_agg(jsonb_build_object('code', e #>> '{Driver,code}', 'position', e->>'position', 'position_text', e->>'positionText', 'status', e->>'status'))
    into rows from jsonb_array_elements(res) e;
  return import_race_results(p_race_id, rows, 'sprint');
end $function$
;

CREATE OR REPLACE FUNCTION public.auto_ingest_standings(p_season_id integer, p_round integer, p_body jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare st jsonb := p_body #> '{MRData,StandingsTable,StandingsLists,0,DriverStandings}'; rows jsonb;
begin
  if st is null or jsonb_array_length(st) = 0 then return 0; end if;
  if coalesce((p_body #>> '{MRData,StandingsTable,StandingsLists,0,round}')::int, -1) <> p_round then return 0; end if;
  select jsonb_agg(jsonb_build_object('code', e #>> '{Driver,code}', 'points', (e->>'points')::numeric,
                   'tiebreak_points', case when (e->>'points')::numeric = 0 then 1.0 / nullif((e->>'position')::numeric, 0) else 0 end))
    into rows from jsonb_array_elements(st) e where exists (select 1 from drivers d where d.code = e #>> '{Driver,code}');
  if rows is null then return 0; end if;
  return import_fia_standings(p_season_id, p_round, rows);
end $function$
;

CREATE OR REPLACE FUNCTION public.auto_log(p_op text, p_data jsonb)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  insert into audit_log (user_id, table_name, op, row_data) values (null, 'automation', p_op, p_data)
$function$
;

CREATE OR REPLACE FUNCTION public.auto_meta(p_key text, p_val text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  insert into app_meta values (p_key, p_val) on conflict (key) do update set value = excluded.value
$function$
;

CREATE OR REPLACE FUNCTION public.auto_request(p_kind text, p_url text, p_season integer, p_race integer, p_round integer, p_year integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id bigint;
begin
  v_id := net.http_get(url := p_url, timeout_milliseconds := 15000);
  insert into automation_requests (kind, season_id, race_id, round, year, request_id) values (p_kind, p_season, p_race, p_round, p_year, v_id);
end $function$
;

CREATE OR REPLACE FUNCTION public.automation_tick()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; q record; resp record; body jsonb; n int; v_done jsonb := '{}'::jsonb; k int := 0; v_year int; v_has_races boolean; v_ok boolean;
  base constant text := 'https://api.jolpi.ca/ergast/f1/';
begin
  if not is_service() then raise exception 'Scheduler only'; end if;

  for r in select id, round from races where status = 'open' and pick_deadline <= now() and not is_test_season(season_id) loop
    begin perform do_lock_race(r.id); k := k + 1;
    exception when others then perform auto_log('error', jsonb_build_object('step', 'lock', 'race_id', r.id, 'error', sqlerrm)); end;
  end loop;
  v_done := v_done || jsonb_build_object('locked', k);

  for q in select * from automation_requests where not handled order by id loop
    select * into resp from net._http_response where id = q.request_id;
    if not found then
      if q.created_at < now() - interval '1 hour' then update automation_requests set handled = true where id = q.id; end if;
      continue;
    end if;
    update automation_requests set handled = true where id = q.id;
    begin
      if resp.status_code is distinct from 200 then
        perform auto_log('error', jsonb_build_object('step', q.kind, 'race_id', q.race_id, 'status', resp.status_code, 'error', coalesce(resp.error_msg, 'bad answer from the F1 data service')));
        if q.kind in ('calendar', 'drivers') then perform auto_meta('chk_' || q.kind || '_' || q.year, now()::text || '|error'); end if;
        continue;
      end if;
      body := resp.content::jsonb;
      if q.kind = 'results' then
        n := auto_ingest_results(q.race_id, body);
        if n > 0 then perform auto_log('results_loaded', jsonb_build_object('race_id', q.race_id, 'drivers', n)); end if;
        perform auto_meta('chk_results', now()::text || '|' || case when n > 0 then 'loaded' else 'not published yet' end || '|' || q.round);
      elsif q.kind = 'standings' then
        n := auto_ingest_standings(q.season_id, q.round, body);
        if n > 0 then perform auto_log('standings_loaded', jsonb_build_object('season_id', q.season_id, 'after_round', q.round)); end if;
      elsif q.kind = 'calendar' then
        v_ok := jsonb_array_length(coalesce(body #> '{MRData,RaceTable,Races}', '[]'::jsonb)) > 0;
        perform auto_meta('chk_calendar_' || q.year, now()::text || '|' || case when v_ok then 'published' else 'not published yet' end);
        if v_ok and not exists (select 1 from app_notices where kind = 'calendar' and year = q.year) then
          insert into app_notices (kind, year, text) values ('calendar', q.year, q.year || ' race calendar is now published. Load it in Admin > Races.') on conflict do nothing;
          perform notify_admins(q.year || ' race calendar is published', 'Open Admin, then Races, to load it.', '#/admin/schedule');
        end if;
      elsif q.kind = 'sprint' then
        n := auto_ingest_sprint(q.race_id, body);
        if n > 0 then perform auto_log('sprint_loaded', jsonb_build_object('race_id', q.race_id, 'drivers', n)); end if;
        perform auto_meta('chk_sprint', now()::text || '|' || case when n > 0 then 'loaded' else 'not published yet' end || '|' || q.round);
      elsif q.kind = 'drivers' then
        v_ok := jsonb_array_length(coalesce(body #> '{MRData,StandingsTable,StandingsLists,0,DriverStandings}', '[]'::jsonb)) > 0
             or jsonb_array_length(coalesce(body #> '{MRData,DriverTable,Drivers}', '[]'::jsonb)) > 0;
        perform auto_meta('chk_drivers_' || q.year, now()::text || '|' || case when v_ok then 'published' else 'not published yet' end);
        if v_ok and not exists (select 1 from app_notices where kind = 'drivers' and year = q.year) then
          insert into app_notices (kind, year, text) values ('drivers', q.year, q.year || ' driver list is now published. Load it in Admin > Grid.') on conflict do nothing;
          perform notify_admins(q.year || ' driver list is published', 'Open Admin, then Grid, to load it.', '#/admin/grid');
        end if;
      end if;
    exception when others then
      perform auto_log('error', jsonb_build_object('step', q.kind, 'race_id', q.race_id, 'error', sqlerrm));
    end;
  end loop;

  for r in
    select ra.id, ra.round, ra.season_id, s.year from races ra join seasons s on s.id = ra.season_id
     where not is_test_season(ra.season_id) and ra.sheet_published and ra.status in ('open', 'locked') and ra.race_start < now() - interval '2 hours' and ra.race_start > now() - interval '21 days'
       and not exists (select 1 from automation_requests a where a.kind = 'results' and a.race_id = ra.id and (not a.handled or a.created_at > now() - interval '30 minutes'))
       and (select count(*) from automation_requests a where a.kind = 'results' and a.race_id = ra.id) < 12
  loop
    begin perform auto_request('results', base || r.year || '/' || r.round || '/results.json?limit=100', r.season_id, r.id, r.round, r.year);
    exception when others then perform auto_log('error', jsonb_build_object('step', 'request results', 'race_id', r.id, 'error', sqlerrm)); end;
  end loop;

  for r in
    select ra.id, ra.round, ra.season_id, s.year from races ra join seasons s on s.id = ra.season_id
     where not is_test_season(ra.season_id) and ra.status in ('results_pending', 'final') and ra.race_start > now() - interval '21 days'
       and not exists (select 1 from fia_standings f where f.season_id = ra.season_id and f.after_round >= ra.round)
       and not exists (select 1 from automation_requests a where a.kind = 'standings' and a.season_id = ra.season_id and a.round = ra.round and (not a.handled or a.created_at > now() - interval '30 minutes'))
       and (select count(*) from automation_requests a where a.kind = 'standings' and a.season_id = ra.season_id and a.round = ra.round) < 12
  loop
    begin perform auto_request('standings', base || r.year || '/' || r.round || '/driverStandings.json?limit=100', r.season_id, r.id, r.round, r.year);
    exception when others then perform auto_log('error', jsonb_build_object('step', 'request standings', 'round', r.round, 'error', sqlerrm)); end;
  end loop;

  for r in
    select ra.id, ra.round, ra.season_id, s.year from races ra join seasons s on s.id = ra.season_id
      join season_scoring sc on sc.season_id = ra.season_id and sc.session_type = 'sprint' and sc.enabled
     where not is_test_season(ra.season_id) and ra.is_sprint and ra.status in ('open', 'locked', 'results_pending') and ra.race_start < now() + interval '24 hours' and ra.race_start > now() - interval '21 days'
       and not exists (select 1 from results x where x.race_id = ra.id and x.session_type = 'sprint')
       and not exists (select 1 from automation_requests a where a.kind = 'sprint' and a.race_id = ra.id and (not a.handled or a.created_at > now() - interval '30 minutes'))
       and (select count(*) from automation_requests a where a.kind = 'sprint' and a.race_id = ra.id) < 12
  loop
    begin perform auto_request('sprint', base || r.year || '/' || r.round || '/sprint.json?limit=100', r.season_id, r.id, r.round, r.year);
    exception when others then perform auto_log('error', jsonb_build_object('step', 'request sprint', 'race_id', r.id, 'error', sqlerrm)); end;
  end loop;

  for r in select id from seasons where not is_test_season(id) loop perform run_automation(r.id); end loop;

  for v_year in
    select distinct y from (
      select s.year as y from seasons s where not exists (select 1 from races where season_id = s.id) and s.year >= extract(year from now())::int
      union
      select max(s.year) + 1 from seasons s where s.year = (select max(year) from seasons) and exists (select 1 from races where season_id = s.id)
    ) t where y is not null
  loop
    if not exists (select 1 from automation_requests where kind = 'calendar' and year = v_year and created_at > now() - interval '1 day')
       and not exists (select 1 from app_notices where kind = 'calendar' and year = v_year) then
      begin perform auto_request('calendar', base || v_year || '.json?limit=100', null, null, null, v_year);
      exception when others then perform auto_log('error', jsonb_build_object('step', 'request calendar', 'year', v_year, 'error', sqlerrm)); end;
    end if;
    if not exists (select 1 from automation_requests where kind = 'drivers' and year = v_year and created_at > now() - interval '1 day')
       and not exists (select 1 from app_notices where kind = 'drivers' and year = v_year) then
      begin perform auto_request('drivers', base || v_year || '/drivers.json?limit=100', null, null, null, v_year);
      exception when others then perform auto_log('error', jsonb_build_object('step', 'request drivers', 'year', v_year, 'error', sqlerrm)); end;
    end if;
  end loop;

  delete from automation_requests where handled and created_at < now() - interval '14 days';
  return v_done;
end $function$
;

CREATE OR REPLACE FUNCTION public.autopilot_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j jsonb := '{}'::jsonb; m record;
begin
  if not is_service() and not exists (select 1 from profiles where user_id = auth.uid() and (is_admin or permissions && array['schedule','settings'])) then raise exception 'Not allowed'; end if;
  for m in select key, value from app_meta where key like 'chk\_%' loop j := j || jsonb_build_object(m.key, m.value); end loop;
  return j;
end $function$
;

CREATE OR REPLACE FUNCTION public.build_sheet(p_race_id integer, p_forced jsonb DEFAULT '{}'::jsonb, p_replace boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_race races; v_season seasons; v_after int; v_n int; v_order int[]; v_final int[];
        v_i int := 1; d int; k text; v_rank int; v_id int; v_mode text;
begin
  select * into v_race from races where id = p_race_id;
  if not found then raise exception 'Unknown race'; end if;
  select * into v_season from seasons where id = v_race.season_id;
  v_mode := case when v_race.round = (select min(round) from races where season_id = v_race.season_id and status <> 'cancelled') then coalesce(v_season.first_order, 'last_season') else 'last_season' end;
  perform ensure_entries(p_race_id);      -- no grid saved for this race? use the nearest race's grid
  if exists (select 1 from picks where race_id = p_race_id) and not p_replace then
    raise exception 'Picks already exist for this race; pass p_replace => true to rebuild the sheet and clear them';
  end if;
  select count(*) into v_n from race_entries where race_id = p_race_id;
  if v_n = 0 then raise exception 'Add the race entry list (who is on the grid) first'; end if;
  if cardinality(v_season.multipliers) <> v_n then
    raise exception 'The season multiplier list has % values but % drivers are entered. Edit the list or the entries.',
                    cardinality(v_season.multipliers), v_n;
  end if;
  select max(after_round) into v_after from fia_standings
   where season_id = v_race.season_id and after_round <= v_race.round - 1;

  select array_agg(driver_id order by (case when v_mode = 'random' then rnd end), (case when v_mode = 'vegas' then odds end) nulls last, pts desc, tb desc, cb desc, driver_id) into v_order from (
    select e.driver_id, dr.vegas_odds as odds, random() as rnd, coalesce(fs.points, 0) as pts, coalesce(fs.tiebreak_points, 0) as tb,
           array(select coalesce((select count(*) from results r join races x on x.id = r.race_id
                                   where x.season_id = v_race.season_id and x.round <= coalesce(v_after, 0)
                                     and r.session_type = 'race' and r.status = 'classified'
                                     and r.driver_id = e.driver_id and r.finish_position = g), 0)
                   from generate_series(1, 30) g order by g) as cb
    from race_entries e
    join drivers dr on dr.id = e.driver_id
    left join fia_standings fs on fs.season_id = v_race.season_id and fs.after_round = v_after and fs.driver_id = e.driver_id
    where e.race_id = p_race_id
  ) q;

  v_final := array_fill(0, array[v_n]);
  for k, v_rank in select key, value::int from jsonb_each_text(p_forced) loop
    select id into v_id from drivers where code = k;
    if v_id is null or not exists (select 1 from race_entries where race_id = p_race_id and driver_id = v_id) then
      raise exception 'Forced driver % is not on the entry list', k; end if;
    if v_rank < 1 or v_rank > v_n or v_final[v_rank] <> 0 then raise exception 'Bad forced row % for %', v_rank, k; end if;
    v_final[v_rank] := v_id;
  end loop;
  foreach d in array v_order loop
    if d = any (v_final) then continue; end if;
    while v_final[v_i] <> 0 loop v_i := v_i + 1; end loop;
    v_final[v_i] := d;
  end loop;

  delete from picks where race_id = p_race_id;
  delete from sheet_rows where race_id = p_race_id;
  insert into sheet_rows (race_id, row_rank, multiplier, driver_id)
  select p_race_id, i, v_season.multipliers[i], v_final[i] from generate_series(1, v_n) i;
  update races set sheet_published = false where id = p_race_id;
  return v_n;
end $function$
;

CREATE OR REPLACE FUNCTION public.cancel_invite(p_email text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (has_perm('owners') or exists (select 1 from invites i where i.email = lower(trim(p_email)) and i.league_id in (select my_perm_leagues('owners')))) then raise exception 'Not allowed'; end if;
  delete from invites where email = lower(trim(p_email)) and claimed_by is null;
end $function$
;

CREATE OR REPLACE FUNCTION public.cancel_race(p_race_id integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_race races; v_pot numeric; v_ids int[];
begin
  if not has_perm_race('schedule', p_race_id) then raise exception 'Not allowed'; end if;
  select * into v_race from races where id = p_race_id;
  if v_race.status in ('final','cancelled') then raise exception 'Race is already %', v_race.status; end if;
  select array_agg(id order by round) into v_ids from races
   where season_id = v_race.season_id and id <> p_race_id and status in ('scheduled','open','locked','results_pending');
  if v_ids is null then raise exception 'No remaining races to move the pot to; use cancel_season'; end if;
  v_pot := v_race.pot_pct;
  update races set status = 'cancelled', pot_pct = 0 where id = p_race_id;
  perform spread_pot(v_ids, v_pot);
end $function$
;

CREATE OR REPLACE FUNCTION public.cancel_race_refund(p_race_id integer)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_race races; v_money numeric; v_owners int;
begin
  if not has_perm_race('schedule', p_race_id) then raise exception 'Not allowed'; end if;
  select * into v_race from races where id = p_race_id;
  if v_race.status in ('final','cancelled') then raise exception 'Race is already %', v_race.status; end if;
  select count(*) into v_owners from season_owners where season_id = v_race.season_id;
  v_money := season_available_purse(v_race.season_id) * v_race.pot_pct / 100;
  if v_owners > 0 and v_money > 0 then
    insert into season_adjustments (season_id, owner_id, amount, reason)
    select v_race.season_id, owner_id, v_money / v_owners, 'Race cancelled: round ' || v_race.round || ' pot returned'
      from season_owners where season_id = v_race.season_id;
  end if;
  update races set status = 'cancelled', pot_pct = 0 where id = p_race_id;
  return v_money;
end $function$
;

CREATE OR REPLACE FUNCTION public.cancel_season(p_season_id integer)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_pct numeric; v_money numeric; v_owners int;
begin
  if not has_perm_season('schedule', p_season_id) then raise exception 'Not allowed'; end if;
  select coalesce(sum(pot_pct), 0) into v_pct from races
   where season_id = p_season_id and status in ('scheduled','open','locked','results_pending');
  select count(*) into v_owners from season_owners where season_id = p_season_id;
  v_money := season_available_purse(p_season_id) * v_pct / 100;
  insert into season_adjustments (season_id, owner_id, amount, reason)
  select p_season_id, owner_id, v_money / v_owners, 'Season cancelled: share of remaining race pots'
    from season_owners where season_id = p_season_id;
  update races set status = 'cancelled', pot_pct = 0
   where season_id = p_season_id and status in ('scheduled','open','locked','results_pending');
  return v_money;
end $function$
;

CREATE OR REPLACE FUNCTION public.carry_over_picks(p_race_id integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_perm_race('picks', p_race_id) then raise exception 'Not allowed'; end if;
  return do_carry_over(p_race_id);
end $function$
;

CREATE OR REPLACE FUNCTION public.create_league(p_name text, p_admin_email text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id int; v_admin uuid; v_email text := lower(trim(coalesce(p_admin_email, '')));
begin
  if not is_principal() then raise exception 'Only the principal admin can create leagues'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Give the league a name'; end if;
  select u.id into v_admin from auth.users u join profiles p on p.user_id = u.id where lower(u.email) = v_email limit 1;
  insert into leagues (name, admin_email, created_by) values (trim(p_name), nullif(v_email, ''), auth.uid()) returning id into v_id;
  insert into league_members (league_id, user_id, role) values (v_id, auth.uid(), 'admin') on conflict do nothing;
  if v_admin is not null then
    insert into league_members (league_id, user_id, role) values (v_id, v_admin, 'admin') on conflict (league_id, user_id) do update set role = 'admin';
  elsif v_email <> '' then
    insert into invites (email, display_name, season_id, league_id, make_admin, created_by)
    values (v_email, split_part(v_email, '@', 1), null, v_id, true, auth.uid())
    on conflict (email) do update set league_id = excluded.league_id, make_admin = true;
  end if;
  return v_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.create_placeholder_owner(p_name text, p_season_id integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare v_id uuid; v_name text := trim(p_name);
begin
  if not (case when p_season_id is null then is_principal() else has_perm_season('owners', p_season_id) end) then raise exception 'Not allowed'; end if;
  if v_name = '' then raise exception 'A placeholder needs a name'; end if;
  select user_id into v_id from profiles where is_placeholder and lower(display_name) = lower(v_name);
  if v_id is null then
    v_id := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
                            created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change, banned_until)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated',
            'placeholder-' || substr(v_id::text, 1, 8) || '@placeholder.invalid', '',
            '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('display_name', v_name, 'placeholder', true),
            now(), now(), '', '', '', '', now() + interval '200 years');
    insert into league_members (league_id, user_id, role) select league_id, v_id, 'member' from seasons where id = p_season_id on conflict do nothing;
    update profiles set is_placeholder = true, approved = true, display_name = v_name, is_admin = false, permissions = '{}' where user_id = v_id;
  end if;
  if p_season_id is not null then insert into season_owners (season_id, owner_id) values (p_season_id, v_id) on conflict do nothing; end if;
  return v_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.create_practice_league(p_source_season integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_src seasons; v_lid int; v_sid int; r record; v_rid int;
begin
  if not is_principal() then raise exception 'Only the principal admin can use practice mode'; end if;
  select * into v_src from seasons where id = p_source_season;
  if not found then raise exception 'Season not found'; end if;
  if exists (select 1 from leagues where is_test) then raise exception 'A practice league already exists. Delete it first.'; end if;
  insert into leagues (name, admin_email, created_by, is_test) values ('Practice ' || v_src.year, null, auth.uid(), true) returning id into v_lid;
  insert into league_members (league_id, user_id, role) values (v_lid, auth.uid(), 'admin');
  insert into seasons (year, buy_in, retainer, podium_prizes, picks_per_owner, multipliers, pot_min_pct, pot_max_pct, pot_step, timezone, review_results, review_sheets, redistribute_unscored_pot, pick_deadline_before_fp1, first_order, league_id)
    select year, buy_in, retainer, podium_prizes, picks_per_owner, multipliers, pot_min_pct, pot_max_pct, pot_step, timezone, review_results, review_sheets, redistribute_unscored_pot, pick_deadline_before_fp1, first_order, v_lid
      from seasons where id = p_source_season returning id into v_sid;
  delete from season_scoring where season_id = v_sid;
  insert into season_scoring (season_id, session_type, enabled, points_table, triple_bonus, pot_mode, sprint_pot_pct, quad_bonus)
    select v_sid, session_type, enabled, points_table, triple_bonus, pot_mode, sprint_pot_pct, quad_bonus from season_scoring where season_id = p_source_season;
  insert into season_owners (season_id, owner_id, next_status) select v_sid, owner_id, 'undecided' from season_owners where season_id = p_source_season;
  for r in select * from races where season_id = p_source_season order by round loop
    insert into races (season_id, round, name, fp1_start, race_start, pick_deadline, pot_pct, status, sheet_published, locality, country, is_sprint)
      values (v_sid, r.round, r.name, r.fp1_start, r.race_start, r.pick_deadline, r.pot_pct, (case when r.status = 'cancelled' then 'cancelled' else 'scheduled' end)::race_status, false, r.locality, r.country, r.is_sprint)
      returning id into v_rid;
    insert into race_entries (race_id, driver_id) select v_rid, driver_id from race_entries where race_id = r.id;
  end loop;
  insert into fia_standings (season_id, after_round, driver_id, points, tiebreak_points)
    select v_sid, after_round, driver_id, points, tiebreak_points from fia_standings where season_id = p_source_season;
  insert into driver_replacements (season_id, out_driver_id, in_driver_id, effective_round)
    select v_sid, out_driver_id, in_driver_id, effective_round from driver_replacements where season_id = p_source_season;
  return v_lid;
end $function$
;

CREATE OR REPLACE FUNCTION public.delete_all_placeholders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare r record; n int := 0;
begin
  if not has_perm('owners') then raise exception 'Not allowed'; end if;
  for r in select user_id from profiles where is_placeholder loop perform delete_placeholder(r.user_id); n := n + 1; end loop;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.delete_placeholder(p_placeholder uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
begin
  if not (has_perm('owners') or exists (select 1 from league_members lm where lm.user_id = p_placeholder and lm.league_id in (select my_perm_leagues('owners')))) then raise exception 'Not allowed'; end if;
  if not exists (select 1 from profiles where user_id = p_placeholder and is_placeholder) then raise exception 'That is not a placeholder'; end if;
  perform reassign_owner_rows(p_placeholder, null);
  delete from profiles where user_id = p_placeholder;
  delete from auth.users where id = p_placeholder;
end $function$
;

CREATE OR REPLACE FUNCTION public.delete_practice_league(p_league integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_sids int[]; v_rids int[];
begin
  if not is_principal() then raise exception 'Only the principal admin can use practice mode'; end if;
  if not exists (select 1 from leagues where id = p_league and is_test) then raise exception 'That is not a practice league'; end if;
  select coalesce(array_agg(id), '{}') into v_sids from seasons where league_id = p_league;
  select coalesce(array_agg(id), '{}') into v_rids from races where season_id = any (v_sids);
  delete from notification_queue where race_id = any (v_rids);
  delete from inbox where race_id = any (v_rids);
  delete from automation_requests where season_id = any (v_sids);
  delete from sprint_picks where race_id = any (v_rids);
  delete from picks where race_id = any (v_rids);
  delete from results where race_id = any (v_rids);
  delete from sheet_rows where race_id = any (v_rids);
  delete from race_entries where race_id = any (v_rids);
  delete from races where season_id = any (v_sids);
  delete from driver_replacements where season_id = any (v_sids);
  delete from fia_standings where season_id = any (v_sids);
  delete from season_adjustments where season_id = any (v_sids);
  delete from payments where season_id = any (v_sids);
  delete from season_owners where season_id = any (v_sids);
  delete from season_scoring where season_id = any (v_sids);
  delete from recap_cache where season_id = any (v_sids);
  delete from invites where season_id = any (v_sids);
  delete from seasons where league_id = p_league;
  delete from announcements where league_id = p_league;
  delete from invites where league_id = p_league;
  delete from league_members where league_id = p_league;
  delete from leagues where id = p_league;
end $function$
;

CREATE OR REPLACE FUNCTION public.delete_privilege_group(p_id integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare g privilege_groups; v_user int;
begin
  if not is_principal() then raise exception 'Only the principal admin can delete groups.'; end if;
  select * into g from privilege_groups where id = p_id; if not found then raise exception 'Group not found'; end if;
  if g.is_system then raise exception 'The built-in groups cannot be deleted.'; end if;
  if g.scope = 'league' then
    select id into v_user from privilege_groups where name = 'User';
    update league_members set group_id = v_user where group_id = p_id;
    perform apply_member_group(league_id, user_id) from league_members where group_id = v_user;
  else
    update profiles set group_id = null, is_admin = false, permissions = '{}' where group_id = p_id and not is_principal;
  end if;
  delete from privilege_groups where id = p_id;
  perform log_privilege('delete_group', jsonb_build_object('group', p_id, 'name', g.name));
end $function$
;

CREATE OR REPLACE FUNCTION public.do_carry_over(p_race_id integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_race races; o uuid; v_prev int; pr record; d int; rr int; hops int; n int := 0;
begin
  select * into v_race from races where id = p_race_id;
  for o in select so.owner_id from season_owners so
            where so.season_id = v_race.season_id
              and not exists (select 1 from picks p where p.race_id = p_race_id and p.owner_id = so.owner_id)
  loop
    select r2.id into v_prev from races r2
     where r2.season_id = v_race.season_id and r2.round < v_race.round and r2.status <> 'cancelled'
       and exists (select 1 from picks p where p.race_id = r2.id and p.owner_id = o)
     order by r2.round desc limit 1;
    if v_prev is null then continue; end if;
    for pr in select row_rank from picks where race_id = v_prev and owner_id = o loop
      select driver_id into d from sheet_rows where race_id = v_prev and row_rank = pr.row_rank;
      rr := null; hops := 0;
      loop
        select row_rank into rr from sheet_rows where race_id = p_race_id and driver_id = d;
        exit when rr is not null or hops >= 5;
        select in_driver_id into d from driver_replacements
         where season_id = v_race.season_id and out_driver_id = d order by effective_round desc limit 1;
        exit when d is null;
        hops := hops + 1;
      end loop;
      if rr is not null then
        insert into picks (race_id, owner_id, row_rank, source) values (p_race_id, o, rr, 'carried_over') on conflict do nothing;
        n := n + 1;
      end if;
    end loop;
  end loop;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.do_finalize(p_race_id integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not exists (select 1 from results where race_id = p_race_id) then raise exception 'No results entered'; end if;
  update results set needs_review = false where race_id = p_race_id;
  update races set status = 'final' where id = p_race_id;
  perform redistribute_unscored(p_race_id);
  begin
    perform queue_results_notice(p_race_id);
  exception when others then
    perform auto_log('error', jsonb_build_object('step', 'results alerts', 'race_id', p_race_id, 'error', sqlerrm));
  end;
end $function$
;

CREATE OR REPLACE FUNCTION public.do_lock_race(p_race_id integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare n int;
begin
  update races set status = 'locked' where id = p_race_id and status in ('scheduled','open');
  if not found then raise exception 'Race is not open'; end if;
  select do_carry_over(p_race_id) into n;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.do_publish_sheet(p_race_id integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not exists (select 1 from sheet_rows where race_id = p_race_id) then raise exception 'Generate the sheet first'; end if;
  update races set sheet_published = true, status = case when status = 'scheduled' then 'open' else status end
   where id = p_race_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.ensure_entries(p_race_id integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_race races; v_src int;
begin
  select * into v_race from races where id = p_race_id;
  if not found or exists (select 1 from race_entries where race_id = p_race_id) then return 0; end if;
  select r.id into v_src from races r
   where r.season_id = v_race.season_id and r.id <> p_race_id
     and exists (select 1 from race_entries e where e.race_id = r.id)
   order by (r.round < v_race.round) desc, abs(r.round - v_race.round) limit 1;
  if v_src is null then return 0; end if;
  insert into race_entries (race_id, driver_id) select p_race_id, driver_id from race_entries where race_id = v_src;
  return 1;
end $function$
;

CREATE OR REPLACE FUNCTION public.export_backup()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t text; r jsonb; tabs jsonb := '{}';
begin
  if not (is_service() or exists (select 1 from profiles where user_id = auth.uid() and is_admin)) then
    raise exception 'Only the admin can make a backup';
  end if;
  foreach t in array array['drivers','seasons','season_scoring','season_owners','races','race_entries','sheet_rows','picks','results',
                           'fia_standings','driver_replacements','payments','season_adjustments','invites','profiles'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into r;
    tabs := tabs || jsonb_build_object(t, r);
  end loop;
  insert into app_meta (key, value) values ('last_backup', now()::text)
  on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('app', 'f1-fantasy-league', 'schema', (select value from app_meta where key = 'schema_version'),
                            'exported_at', now(), 'headshot_pattern', coalesce((select value from app_meta where key = 'headshot_pattern'), ''), 'tables', tabs);
end $function$
;

CREATE OR REPLACE FUNCTION public.finalize_race(p_race_id integer, p_acknowledge_reviews boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_season int;
begin
  if not has_perm_race('results', p_race_id) then raise exception 'Not allowed'; end if;
  if not exists (select 1 from results where race_id = p_race_id) then raise exception 'No results entered'; end if;
  if exists (select 1 from results where race_id = p_race_id and needs_review) and not p_acknowledge_reviews then
    raise exception '% result(s) are flagged for review; check them, then finalize with p_acknowledge_reviews => true',
                    (select count(*) from results where race_id = p_race_id and needs_review);
  end if;
  perform do_finalize(p_race_id);
  select season_id into v_season from races where id = p_race_id;
  perform run_automation(v_season);
end $function$
;

CREATE OR REPLACE FUNCTION public.generate_pots(p_season_id integer, p_min numeric DEFAULT NULL::numeric, p_max numeric DEFAULT NULL::numeric, p_step numeric DEFAULT NULL::numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s seasons; v_ids int[]; v_n int; v_fixed numeric; v_total int; v_lo int; v_hi int;
        units int[]; w float8[]; remaining int; i int; tot float8; r float8; acc float8; done boolean;
begin
  if not has_perm_season('schedule', p_season_id) then raise exception 'Not allowed'; end if;
  select * into s from seasons where id = p_season_id;
  p_min := coalesce(p_min, s.pot_min_pct); p_max := coalesce(p_max, s.pot_max_pct); p_step := coalesce(p_step, s.pot_step);
  if p_step <= 0 then raise exception 'Step must be positive'; end if;
  select array_agg(id order by round) into v_ids from races where season_id = p_season_id and status = 'scheduled';
  v_n := coalesce(cardinality(v_ids), 0);
  if v_n = 0 then raise exception 'No unplayed races to give pots to'; end if;
  select coalesce(sum(pot_pct), 0) into v_fixed from races where season_id = p_season_id and status not in ('scheduled','cancelled');
  v_total := round((100 - v_fixed) / p_step);
  v_lo := round(p_min / p_step); v_hi := round(p_max / p_step);
  if abs((100 - v_fixed) / p_step - v_total) > 1e-6 or abs(p_min / p_step - v_lo) > 1e-6 or abs(p_max / p_step - v_hi) > 1e-6 then
    raise exception 'Step % does not divide evenly into the min, max and the % to hand out', p_step, 100 - v_fixed; end if;
  if v_lo * v_n > v_total or v_hi * v_n < v_total then
    raise exception '% races cannot add up to % using between % and % each', v_n, 100 - v_fixed, p_min, p_max; end if;
  units := array_fill(v_lo, array[v_n]);
  w := array(select random() + 0.05 from generate_series(1, v_n));
  remaining := v_total - v_lo * v_n;
  while remaining > 0 loop
    tot := 0;
    for i in 1..v_n loop if units[i] < v_hi then tot := tot + w[i]; end if; end loop;
    r := random() * tot; acc := 0; done := false;
    for i in 1..v_n loop
      if units[i] < v_hi then
        acc := acc + w[i];
        if acc >= r then units[i] := units[i] + 1; done := true; exit; end if;
      end if;
    end loop;
    if not done then                                                 -- float round-off guard
      for i in reverse v_n..1 loop if units[i] < v_hi then units[i] := units[i] + 1; exit; end if; end loop;
    end if;
    remaining := remaining - 1;
  end loop;
  for i in 1..v_n loop update races set pot_pct = units[i] * p_step where id = v_ids[i]; end loop;
end $function$
;

CREATE OR REPLACE FUNCTION public.generate_sheet(p_race_id integer, p_forced jsonb DEFAULT '{}'::jsonb, p_replace boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_perm_race('sheets', p_race_id) then raise exception 'Not allowed'; end if;
  return build_sheet(p_race_id, p_forced, p_replace);
end $function$
;

CREATE OR REPLACE FUNCTION public.get_notify_admin()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c notif_config;
begin
  if not (has_perm('settings') or exists (select 1 from my_perm_leagues('settings'))) then raise exception 'Not allowed'; end if;
  select * into c from notif_config where id = 1;
  return jsonb_build_object('remind_hours', c.remind_hours, 'app_url', c.app_url,
    'owners',       (select count(*) from profiles where approved and not is_placeholder),
    'push_owners',  (select count(distinct owner_id) from push_subscriptions ps join profiles p on p.user_id = ps.owner_id where p.notify_push),
    'email_owners', (select count(*) from profiles where approved and not is_placeholder and notify_email),
    'pending',      (select count(*) from notification_queue where status = 'pending'));
end $function$
;

CREATE OR REPLACE FUNCTION public.get_recap(p_season integer, p_rebuild boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_done boolean; v_cached jsonb; v_out jsonb;
        v_tot jsonb; v_rp jsonb; v_osp jsonb; v_dr jsonb; v_bs jsonb; v_fav jsonb; v_td jsonb;
begin
  if not (is_principal() or p_season in (select s.id from seasons s where s.league_id in (select my_league_ids()))) then raise exception 'Not allowed'; end if;
  v_done := exists (select 1 from races where season_id = p_season and status = 'final')
        and not exists (select 1 from races where season_id = p_season and status not in ('final', 'cancelled'));
  if not v_done then raise exception 'The recap opens once the season is complete'; end if;
  if not (p_rebuild and has_perm_season('settings', p_season)) then
    select data into v_cached from recap_cache where season_id = p_season;
    if v_cached is not null then return v_cached; end if;
  end if;

  drop table if exists _rp;
  create temp table _rp on commit drop as select * from v_recap_picks where season_id = p_season;

  select coalesce(jsonb_agg(to_jsonb(t)), '[]') into v_tot from (select owner_id, display_name, earned, podium_prize, season_rank, season_complete from v_owner_season_totals where season_id = p_season) t;
  select coalesce(jsonb_agg(to_jsonb(t)), '[]') into v_rp from (select race_id, round, owner_id, display_name, points, payout from v_owner_race_points where season_id = p_season and race_status = 'final') t;
  select coalesce(jsonb_agg(to_jsonb(t)), '[]') into v_osp from (
    select owner_id, sum(n_picks) as picks, sum(n_scoring) as scoring, count(*) filter (where bonus_points > 0) as trips
      from v_owner_session_points where session_type = 'race' and race_id in (select id from races where season_id = p_season and status = 'final') group by owner_id) t;
  select coalesce(jsonb_agg(to_jsonb(t)), '[]') into v_dr from (
    select d.code, d.name, count(*) as picks, count(*) filter (where x.pts > 0) as scored, sum(x.pay) / count(*) as avg_pay
      from _rp x join drivers d on d.id = x.driver_id group by x.driver_id, d.code, d.name) t;
  select coalesce(jsonb_agg(to_jsonb(t)), '[]') into v_bs from (
    select distinct on (p.owner_id) p.owner_id, ra.round, d.code, d.name, v.finish_position, v.base_points, v.multiplier, v.driver_points as pts
      from picks p join races ra on ra.id = p.race_id and ra.status = 'final' and ra.season_id = p_season
      join sheet_rows sr on sr.race_id = p.race_id and sr.row_rank = p.row_rank
      join v_session_scores v on v.race_id = p.race_id and v.session_type = 'race' and v.driver_id = sr.driver_id
      join drivers d on d.id = sr.driver_id
     order by p.owner_id, v.driver_points desc, ra.round) t;
  select coalesce(jsonb_agg(to_jsonb(t)), '[]') into v_fav from (
    select distinct on (g.owner_id) g.owner_id, d.code, d.name, g.picks, g.pts
      from (select owner_id, driver_id, count(*) as picks, sum(pts) as pts from _rp group by owner_id, driver_id) g
      join drivers d on d.id = g.driver_id order by g.owner_id, g.picks desc, g.pts desc, d.name) t;
  select coalesce(jsonb_agg(to_jsonb(t)), '[]') into v_td from (
    select x.round, d.code, d.name, max(x.pts) as pts, count(*) as owners
      from _rp x join drivers d on d.id = x.driver_id group by x.round, x.driver_id, d.code, d.name order by max(x.pts) desc limit 1) t;

  v_out := jsonb_build_object('tot', v_tot, 'rp', v_rp, 'osp', v_osp, 'dr', v_dr, 'bs', v_bs, 'fav', v_fav, 'td', v_td, 'built_at', now());
  insert into recap_cache (season_id, data, built_at) values (p_season, v_out, now())
    on conflict (season_id) do update set data = excluded.data, built_at = excluded.built_at;
  return v_out;
end $function$
;

CREATE OR REPLACE FUNCTION public.get_reminder_defaults()
 RETURNS integer[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(remind_hours, '{}') from notif_config where id = 1
$function$
;

CREATE OR REPLACE FUNCTION public.get_vapid_public()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select vapid_public from notif_config where id = 1 $function$
;

CREATE OR REPLACE FUNCTION public.group_perm_array(p_perms jsonb)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select coalesce(array_agg(case when e.value = 'edit' then e.key else 'view:' || e.key end order by e.key), '{}')
    from jsonb_each_text(coalesce(p_perms, '{}'::jsonb)) e
   where e.value in ('edit', 'view') and e.key = any (valid_perm_keys())
$function$
;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_inv invites; v_first boolean;
begin
  select * into v_inv from invites where email = lower(new.email) and claimed_by is null;
  v_first := not exists (select 1 from profiles where is_admin);
  insert into profiles (user_id, display_name, approved, is_admin)
  values (new.id,
          coalesce(v_inv.display_name, nullif(new.raw_user_meta_data->>'display_name', ''), split_part(new.email, '@', 1)),
          (v_inv.email is not null) or v_first,
          v_first)
  on conflict do nothing;
  if v_inv.email is not null then
    insert into league_members (league_id, user_id, role) values (v_inv.league_id, new.id, case when v_inv.make_admin then 'admin' else 'member' end) on conflict do nothing;
    update invites set claimed_by = new.id, claimed_at = now() where email = v_inv.email;
    if v_inv.season_id is not null then
      insert into season_owners (season_id, owner_id) values (v_inv.season_id, new.id) on conflict do nothing;
    end if;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.has_perm(p text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select is_service()
      or exists (select 1 from profiles
                 where user_id = auth.uid() and (is_admin or p = any(permissions)))
$function$
;

CREATE OR REPLACE FUNCTION public.has_perm_league(p text, lid integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select lid in (select my_perm_leagues(p))
$function$
;

CREATE OR REPLACE FUNCTION public.has_perm_race(p text, rid integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from races r join seasons s on s.id = r.season_id where r.id = rid and s.league_id in (select my_perm_leagues(p)))
$function$
;

CREATE OR REPLACE FUNCTION public.has_perm_season(p text, sid integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from seasons s where s.id = sid and s.league_id in (select my_perm_leagues(p)))
$function$
;

CREATE OR REPLACE FUNCTION public.has_view_perm(p text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select has_perm(p) or exists (select 1 from profiles where user_id = auth.uid() and ('view:' || p) = any (permissions))
$function$
;

CREATE OR REPLACE FUNCTION public.import_fia_standings(p_season_id integer, p_after_round integer, p_rows jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb; v_driver int; v_n int := 0;
begin
  if not has_perm_season('results', p_season_id) then raise exception 'Not allowed'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    select id into v_driver from drivers where code = r->>'code';
    if v_driver is null then raise exception 'Unknown driver code: %', r->>'code'; end if;
    insert into fia_standings (season_id, after_round, driver_id, points, tiebreak_points)
    values (p_season_id, p_after_round, v_driver, coalesce((r->>'points')::numeric, 0), coalesce((r->>'tiebreak_points')::numeric, 0))
    on conflict (season_id, after_round, driver_id) do update
      set points = excluded.points, tiebreak_points = excluded.tiebreak_points;
    v_n := v_n + 1;
  end loop;
  perform run_automation(p_season_id);
  return v_n;
end $function$
;

CREATE OR REPLACE FUNCTION public.import_race_results(p_race_id integer, p_rows jsonb, p_session text DEFAULT 'race'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb; v_driver int; v_st result_status; v_n int := 0; v_pos int; v_season int; s seasons;
begin
  if not has_perm_race('results', p_race_id) then raise exception 'Not allowed'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    select id into v_driver from drivers where code = r->>'code';
    if v_driver is null then raise exception 'Unknown driver code: %', r->>'code'; end if;
    v_st  := normalize_status(r->>'position_text', r->>'status');
    v_pos := coalesce((r->>'position')::int, 999);
    insert into results (race_id, session_type, driver_id, finish_position, status, raw_position_text, raw_status, needs_review)
    values (p_race_id, p_session, v_driver, v_pos, v_st, r->>'position_text', r->>'status',
            v_st in ('dnf','nc','dq') and (r->>'position_text') ~ '^\d+$')
    on conflict (race_id, session_type, driver_id) do update
      set finish_position = excluded.finish_position, status = excluded.status,
          raw_position_text = excluded.raw_position_text, raw_status = excluded.raw_status,
          needs_review = excluded.needs_review;
    v_n := v_n + 1;
  end loop;
  update races set status = 'results_pending' where id = p_race_id and status in ('scheduled','open','locked');
  -- review OFF: once every driver on the grid has a result, the race is finalized on the spot
  select season_id into v_season from races where id = p_race_id;
  select * into s from seasons where id = v_season;
  if not s.review_results and p_session = 'race'
     and exists (select 1 from race_entries where race_id = p_race_id)
     and not exists (select 1 from race_entries e where e.race_id = p_race_id
                      and not exists (select 1 from results x where x.race_id = e.race_id and x.driver_id = e.driver_id and x.session_type = 'race'))
     and (select status from races where id = p_race_id) = 'results_pending' then
    perform do_finalize(p_race_id);
    perform run_automation(v_season);
  end if;
  return v_n;
end $function$
;

CREATE OR REPLACE FUNCTION public.inbox_add_all(p_kind text, p_title text, p_body text, p_url text, p_race integer, p_league integer DEFAULT NULL::integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare n int;
begin
  if p_race is not null and exists (select 1 from inbox where kind = p_kind and race_id = p_race and title = p_title) then return 0; end if;
  insert into inbox (owner_id, kind, title, body, url, race_id)
    select pr.user_id, p_kind, p_title, p_body, p_url, p_race from profiles pr
     where pr.approved and not pr.is_placeholder
       and (case when p_race is not null then exists (select 1 from season_owners so join races ra on ra.season_id = so.season_id where ra.id = p_race and so.owner_id = pr.user_id)
                 when p_league is not null then exists (select 1 from league_members lm where lm.league_id = p_league and lm.user_id = pr.user_id)
                 else true end);
  get diagnostics n = row_count; return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.invite_owner(p_email text, p_name text, p_season_id integer DEFAULT NULL::integer, p_league_id integer DEFAULT NULL::integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_email text := lower(trim(p_email)); v_uid uuid; v_league int;
begin
  select league_id into v_league from seasons where id = p_season_id;
  v_league := coalesce(v_league, p_league_id, 1);
  if not has_perm_league('owners', v_league) then raise exception 'Not allowed'; end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That does not look like an email address'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the owner''s name'; end if;
  insert into invites (email, display_name, season_id, league_id, created_by)
  values (v_email, trim(p_name), p_season_id, v_league, auth.uid())
  on conflict (email) do update set display_name = excluded.display_name, season_id = excluded.season_id, league_id = excluded.league_id;
  select id into v_uid from auth.users where lower(email) = v_email;
  if v_uid is not null then
    insert into league_members (league_id, user_id, role) values (v_league, v_uid, 'member') on conflict do nothing;
    update profiles set approved = true, display_name = trim(p_name) where user_id = v_uid;
    update invites set claimed_by = v_uid, claimed_at = coalesce(claimed_at, now()) where email = v_email;
    if p_season_id is not null then insert into season_owners (season_id, owner_id) values (p_season_id, v_uid) on conflict do nothing; end if;
    return 'joined';
  end if;
  return 'invited';
end $function$
;

CREATE OR REPLACE FUNCTION public.is_member()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select is_service() or exists (select 1 from profiles where user_id = auth.uid() and approved)
$function$
;

CREATE OR REPLACE FUNCTION public.is_principal()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select is_service() or exists (select 1 from profiles where user_id = auth.uid() and is_principal)
$function$
;

CREATE OR REPLACE FUNCTION public.is_service()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select coalesce(nullif(current_setting('role', true), 'none'), session_user)
         in ('postgres', 'service_role', 'supabase_admin')
$function$
;

CREATE OR REPLACE FUNCTION public.is_test_season(sid integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((select l.is_test from seasons s join leagues l on l.id = s.league_id where s.id = sid), false)
$function$
;

CREATE OR REPLACE FUNCTION public.lock_due_races()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; n int := 0;
begin
  if not is_service() then raise exception 'Scheduler only'; end if;
  for r in select id from races where status = 'open' and pick_deadline <= now() loop
    perform do_lock_race(r.id); n := n + 1;
  end loop;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.lock_race(p_race_id integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_perm_race('schedule', p_race_id) then raise exception 'Not allowed'; end if;
  return do_lock_race(p_race_id);
end $function$
;

CREATE OR REPLACE FUNCTION public.log_privilege(p_what text, p_detail jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into audit_log (user_id, table_name, op, row_data) values (auth.uid(), 'privileges', 'UPDATE', jsonb_build_object('what', p_what) || coalesce(p_detail, '{}'::jsonb));
exception when others then null;
end $function$
;

CREATE OR REPLACE FUNCTION public.merge_placeholder(p_placeholder uuid, p_real uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
begin
  if not (has_perm('owners') or exists (select 1 from league_members lm where lm.user_id = p_placeholder and lm.league_id in (select my_perm_leagues('owners')))) then raise exception 'Not allowed'; end if;
  if not exists (select 1 from profiles where user_id = p_placeholder and is_placeholder) then raise exception 'That is not a placeholder'; end if;
  if not exists (select 1 from profiles where user_id = p_real and not is_placeholder) then raise exception 'Pick a real account to merge into'; end if;
  perform reassign_owner_rows(p_placeholder, p_real);
  delete from profiles where user_id = p_placeholder;
  delete from auth.users where id = p_placeholder;
end $function$
;

CREATE OR REPLACE FUNCTION public.my_admin_league_ids()
 RETURNS SETOF integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select league_id from league_members where user_id = auth.uid() and role = 'admin'
$function$
;

CREATE OR REPLACE FUNCTION public.my_league_ids()
 RETURNS SETOF integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select league_id from league_members where user_id = auth.uid()
$function$
;

CREATE OR REPLACE FUNCTION public.my_perm_leagues(p text)
 RETURNS SETOF integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select l.id from leagues l where is_service() or exists (select 1 from profiles where user_id = auth.uid() and is_principal)
  union
  select lm.league_id from league_members lm
   where lm.user_id = auth.uid() and ((lm.role = 'admin' and lm.group_id is null) or p = any (lm.permissions))
  union
  select l.id from leagues l
   where not l.is_test and exists (select 1 from profiles where user_id = auth.uid() and group_id is not null and (is_admin or p = any (permissions)))
$function$
;

CREATE OR REPLACE FUNCTION public.my_view_leagues(p text)
 RETURNS SETOF integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select l.id from leagues l where is_service() or exists (select 1 from profiles where user_id = auth.uid() and is_principal)
  union
  select lm.league_id from league_members lm
   where lm.user_id = auth.uid() and ((lm.role = 'admin' and lm.group_id is null) or p = any (lm.permissions) or ('view:' || p) = any (lm.permissions))
  union
  select l.id from leagues l
   where not l.is_test and exists (select 1 from profiles where user_id = auth.uid() and group_id is not null and (is_admin or p = any (permissions) or ('view:' || p) = any (permissions)))
$function$
;

CREATE OR REPLACE FUNCTION public.next_season_of(p_season integer)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select n.id from seasons c join seasons n on n.league_id = c.league_id and n.year = c.year + 1 where c.id = p_season
$function$
;

CREATE OR REPLACE FUNCTION public.normalize_status(position_text text, status_text text)
 RETURNS result_status
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
declare pt text := upper(coalesce(trim(position_text), '')); st text := lower(coalesce(trim(status_text), ''));
begin
  if pt in ('D','E') or st ~ 'disqualif|excluded' then return 'dq'; end if;
  if pt in ('W','F') or st ~ 'did not start|withdrew|did not qualify|dns' then return 'dns'; end if;
  if pt = 'N' or st ~ 'not classified' then return 'nc'; end if;
  if pt = 'R' then return 'dnf'; end if;
  if st = '' or st = 'finished' or st ~ '^\+\d+ laps?$' or st = 'lapped' then return 'classified'; end if;
  return 'dnf';                           -- anything else (accident, engine, ...) = retired
end $function$
;

CREATE OR REPLACE FUNCTION public.notify_admins(p_title text, p_body text, p_url text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o record; n int := 0;
begin
  for o in select pr.user_id, pr.notify_email, pr.notify_push, u.email from profiles pr join auth.users u on u.id = pr.user_id
            where pr.approved and not pr.is_placeholder and (pr.is_admin or 'settings' = any(pr.permissions))
  loop
    insert into inbox (owner_id, kind, title, body, url) values (o.user_id, 'admin', p_title, p_body, p_url);
    if o.notify_push and exists (select 1 from push_subscriptions ps where ps.owner_id = o.user_id) then
      insert into notification_queue (owner_id, kind, channel, title, body, url) values (o.user_id, 'announcement', 'push', p_title, p_body, p_url); n := n + 1; end if;
    if o.notify_email and o.email is not null then
      insert into notification_queue (owner_id, kind, channel, title, body, to_address, url) values (o.user_id, 'announcement', 'email', p_title, p_body, o.email, p_url); n := n + 1; end if;
  end loop;
  if n > 0 then perform notify_dispatch(); end if;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.notify_dispatch()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c notif_config;
begin
  select * into c from notif_config where id = 1;
  update notification_queue set status = 'skipped', error = 'Practice league' where status = 'pending' and race_id in (select id from races where is_test_season(season_id));
  if c.function_url is null or c.secret is null then return; end if;
  if not exists (select 1 from notification_queue where status = 'pending') then return; end if;
  perform net.http_post(url := c.function_url,
                        headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', c.secret),
                        body := '{}'::jsonb);
end $function$
;

CREATE OR REPLACE FUNCTION public.nudge_unpicked(p_race_id integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_race races; v_need int; o record; v_t text; v_b text; v_n int := 0; v_push int := 0; v_email int := 0; v_none int := 0; v_last text; v_got boolean;
begin
  if not (has_perm_race('settings', p_race_id) or has_perm_race('picks', p_race_id)) then raise exception 'Not allowed'; end if;
  select * into v_race from races where id = p_race_id;
  if is_test_season(v_race.season_id) then raise exception 'Reminders are switched off in the practice league'; end if;
  if not found or v_race.status <> 'open' or v_race.pick_deadline is null or v_race.pick_deadline <= now() then raise exception 'Picks are not open for this race'; end if;
  select value into v_last from app_meta where key = 'nudge_' || p_race_id;
  if v_last is not null and v_last::timestamptz > now() - interval '30 minutes' then raise exception 'Owners were nudged less than 30 minutes ago'; end if;
  select picks_per_owner into v_need from seasons where id = v_race.season_id;
  v_t := 'Picks still needed: ' || regexp_replace(v_race.name, ' Grand Prix$', ' GP');
  for o in
    select so.owner_id, pr.timezone, pr.notify_email, pr.notify_push, u.email
      from season_owners so join profiles pr on pr.user_id = so.owner_id and pr.approved and not pr.is_placeholder
      join auth.users u on u.id = pr.user_id
     where so.season_id = v_race.season_id
       and (select count(*) from picks p where p.race_id = p_race_id and p.owner_id = so.owner_id) < v_need
  loop
    v_n := v_n + 1; v_got := false;
    v_b := 'Picks lock ' || to_char(v_race.pick_deadline at time zone o.timezone, 'FMDy FMMon FMDD "at" FMHH12:MI AM') || '. Open the app to choose your drivers.';
    insert into inbox (owner_id, kind, title, body, url, race_id) values (o.owner_id, 'nudge', v_t, v_b, '#/picks', p_race_id);
    if o.notify_push and exists (select 1 from push_subscriptions ps where ps.owner_id = o.owner_id) then
      insert into notification_queue (owner_id, race_id, kind, channel, title, body, url) values (o.owner_id, p_race_id, 'announcement', 'push', v_t, v_b, '#/picks'); v_push := v_push + 1; v_got := true; end if;
    if o.notify_email and o.email is not null then
      insert into notification_queue (owner_id, race_id, kind, channel, title, body, to_address, url) values (o.owner_id, p_race_id, 'announcement', 'email', v_t, v_b, o.email, '#/picks'); v_email := v_email + 1; v_got := true; end if;
    if not v_got then v_none := v_none + 1; end if;
  end loop;
  insert into app_meta values ('nudge_' || p_race_id, now()::text) on conflict (key) do update set value = excluded.value;
  if v_push + v_email > 0 then perform notify_dispatch(); end if;
  return jsonb_build_object('owners', v_n, 'push', v_push, 'email', v_email, 'inapp_only', v_none);
end $function$
;

CREATE OR REPLACE FUNCTION public.ordinal_text(n integer)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select n::text || case when n % 100 in (11, 12, 13) then 'th'
                         else case n % 10 when 1 then 'st' when 2 then 'nd' when 3 then 'rd' else 'th' end end
$function$
;

CREATE OR REPLACE FUNCTION public.perms_cover(a text[], b text[])
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select not exists (
    select 1 from unnest(coalesce(b, '{}')) x
     where not (case when x like 'view:%' then substr(x, 6) = any (coalesce(a, '{}')) or x = any (coalesce(a, '{}'))
                     else x = any (coalesce(a, '{}')) end))
$function$
;

CREATE OR REPLACE FUNCTION public.pick_counts(p_race_id integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_season int; v_total int; v_in int; v_carried int;
begin
  if not is_member() then raise exception 'Not allowed'; end if;
  select season_id into v_season from races where id = p_race_id;
  select count(*) into v_total from season_owners where season_id = v_season;
  select count(distinct owner_id) into v_in from picks where race_id = p_race_id and source in ('submitted', 'admin');
  select count(distinct owner_id) into v_carried from picks p where race_id = p_race_id and source = 'carried_over'
     and not exists (select 1 from picks q where q.race_id = p.race_id and q.owner_id = p.owner_id and q.source in ('submitted', 'admin'));
  return jsonb_build_object('picked', v_in, 'carried', v_carried, 'total', v_total);
end $function$
;

CREATE OR REPLACE FUNCTION public.picks_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare v_season int; v_max int;
begin
  select r.season_id, s.picks_per_owner into v_season, v_max
  from races r join seasons s on s.id = r.season_id where r.id = new.race_id;
  if not exists (select 1 from season_owners where season_id = v_season and owner_id = new.owner_id) then
    raise exception 'Owner is not part of this season';
  end if;
  if (select count(*) from picks where race_id = new.race_id and owner_id = new.owner_id) >= v_max then
    raise exception 'An owner can only have % picks per race', v_max;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.ping()
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$ select 'ok'::text $function$
;

CREATE OR REPLACE FUNCTION public.practice_step(p_season integer, p_whole_race boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare rc races; v_steps text[] := '{}'; k int := 0; v_need int; o record; v_rows jsonb; v_sprint boolean;
begin
  if not is_principal() then raise exception 'Only the principal admin can use practice mode'; end if;
  if not is_test_season(p_season) then raise exception 'This only works in the practice league'; end if;
  select picks_per_owner into v_need from seasons where id = p_season;
  loop
    select * into rc from races where season_id = p_season and status not in ('final', 'cancelled') order by round limit 1;
    if not found then return jsonb_build_object('done', true, 'steps', to_jsonb(v_steps)); end if;
    v_sprint := rc.is_sprint and exists (select 1 from season_scoring where season_id = p_season and session_type = 'sprint' and enabled);
    if rc.status = 'scheduled' then
      perform ensure_entries(rc.id);
      if rc.pick_deadline is null or rc.pick_deadline <= now() then update races set pick_deadline = now() + interval '2 hours' where id = rc.id; end if;
      perform build_sheet(rc.id);
      perform do_publish_sheet(rc.id);
      v_steps := v_steps || ('R' || rc.round || ': sheet published');
    elsif rc.status = 'open' then
      for o in select owner_id from season_owners where season_id = p_season loop
        insert into picks (race_id, owner_id, row_rank, source)
          select rc.id, o.owner_id, sr.row_rank, 'admin' from sheet_rows sr
           where sr.race_id = rc.id and not exists (select 1 from picks p where p.race_id = rc.id and p.owner_id = o.owner_id and p.row_rank = sr.row_rank)
           order by random() limit greatest(0, v_need - (select count(*) from picks p where p.race_id = rc.id and p.owner_id = o.owner_id));
        if v_sprint then
          insert into sprint_picks (race_id, owner_id, row_rank)
            select rc.id, o.owner_id, (select p.row_rank from picks p where p.race_id = rc.id and p.owner_id = o.owner_id order by random() limit 1)
             where not exists (select 1 from sprint_picks s where s.race_id = rc.id and s.owner_id = o.owner_id)
               and exists (select 1 from picks p where p.race_id = rc.id and p.owner_id = o.owner_id);
        end if;
      end loop;
      perform do_lock_race(rc.id);
      v_steps := v_steps || ('R' || rc.round || ': picks made and locked');
    else
      if v_sprint then
        select jsonb_agg(jsonb_build_object('code', code, 'position', ord, 'position_text', ord::text, 'status', 'Finished') order by ord) into v_rows
          from (select d.code, row_number() over (order by random()) as ord from race_entries e join drivers d on d.id = e.driver_id where e.race_id = rc.id) q;
        perform import_race_results(rc.id, v_rows, 'sprint');
      end if;
      select jsonb_agg(case when ord > n - 2 then jsonb_build_object('code', code, 'position_text', 'R', 'status', 'Retired')
                            else jsonb_build_object('code', code, 'position', ord, 'position_text', ord::text, 'status', 'Finished') end order by ord) into v_rows
        from (select d.code, row_number() over (order by random()) as ord, count(*) over () as n from race_entries e join drivers d on d.id = e.driver_id where e.race_id = rc.id) q;
      perform import_race_results(rc.id, v_rows, 'race');
      if (select status from races where id = rc.id) <> 'final' then perform do_finalize(rc.id); end if;
      v_steps := v_steps || ('R' || rc.round || ': results in, race final');
      if p_whole_race then exit; end if;
    end if;
    k := k + 1;
    exit when not p_whole_race or k >= 4;
  end loop;
  return jsonb_build_object('done', false, 'steps', to_jsonb(v_steps));
end $function$
;

CREATE OR REPLACE FUNCTION public.publish_sheet(p_race_id integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_perm_race('sheets', p_race_id) then raise exception 'Not allowed'; end if;
  perform do_publish_sheet(p_race_id);
end $function$
;

CREATE OR REPLACE FUNCTION public.queue_results_notice(p_race_id integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_race races; v_title text; v_body text; o record; v_n int := 0;
begin
  select * into v_race from races where id = p_race_id;
  if not found or v_race.status <> 'final' or is_test_season(v_race.season_id) then return 0; end if;
  if exists (select 1 from notification_queue where kind = 'results' and race_id = p_race_id) then return 0; end if;
  v_title := regexp_replace(v_race.name, ' Grand Prix$', ' GP') || ': results are in';
  v_body := 'The results are posted. Open the app to see how your picks did.';
  for o in
    select so.owner_id, pr.notify_email, pr.notify_push, u.email
      from season_owners so
      join profiles pr on pr.user_id = so.owner_id and pr.approved and not pr.is_placeholder and pr.notify_results
      join auth.users u on u.id = pr.user_id
     where so.season_id = v_race.season_id
  loop
    if o.notify_push and exists (select 1 from push_subscriptions ps where ps.owner_id = o.owner_id) then
      insert into notification_queue (owner_id, race_id, kind, channel, title, body, url) values (o.owner_id, p_race_id, 'results', 'push', v_title, v_body, '#/race');
      v_n := v_n + 1;
    end if;
    if o.notify_email and o.email is not null then
      insert into notification_queue (owner_id, race_id, kind, channel, title, body, to_address, url) values (o.owner_id, p_race_id, 'results', 'email', v_title, v_body, o.email, '#/race');
      v_n := v_n + 1;
    end if;
  end loop;
  if v_n > 0 then perform notify_dispatch(); end if;
  return v_n;
end $function$
;

CREATE OR REPLACE FUNCTION public.reassign_owner_rows(p_from uuid, p_to uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare fk record; rw record; n int;
begin
  for fk in
    select c.conrelid::regclass::text as tbl, a.attname as col
      from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and c.conrelid <> 'public.profiles'::regclass
       and c.conrelid::regclass::text not in ('invites')
  loop
    if p_to is null then
      execute format('delete from %s where %I = $1', fk.tbl, fk.col) using p_from;
    else
      for rw in execute format('select ctid from %s where %I = $1', fk.tbl, fk.col) using p_from loop
        begin
          execute format('update %s set %I = $1 where ctid = $2', fk.tbl, fk.col) using p_to, rw.ctid;
        exception when unique_violation then
          execute format('delete from %s where ctid = $1', fk.tbl) using rw.ctid;
        end;
      end loop;
    end if;
  end loop;
  update invites set claimed_by = null where claimed_by = p_from;
  update invites set created_by = null where created_by = p_from;
end $function$
;

CREATE OR REPLACE FUNCTION public.recompute_group(p_group integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record;
begin
  for r in select league_id, user_id from league_members where group_id = p_group loop perform apply_member_group(r.league_id, r.user_id); end loop;
  for r in select user_id from profiles where group_id = p_group loop perform apply_profile_group(r.user_id); end loop;
end $function$
;

CREATE OR REPLACE FUNCTION public.redistribute_unscored(p_race_id integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_race races; s seasons; v_total numeric; v_ids int[]; v_pot numeric;
begin
  select * into v_race from races where id = p_race_id;
  select * into s from seasons where id = v_race.season_id;
  if not s.redistribute_unscored_pot or v_race.pot_pct <= 0 then return; end if;
  select coalesce(sum(points), 0) into v_total from v_owner_race_points where race_id = p_race_id;
  if v_total > 0 then return; end if;
  v_pot := v_race.pot_pct;
  select array_agg(id) into v_ids from races
   where season_id = v_race.season_id and id <> p_race_id and status in ('scheduled','open','locked','results_pending');
  if v_ids is not null then
    perform spread_pot(v_ids, v_pot);
  else
    insert into season_adjustments (season_id, owner_id, amount, reason)
    select s.id, owner_id, season_available_purse(s.id) * v_pot / 100 / (select count(*) from season_owners where season_id = s.id),
           'Unclaimed pot of ' || v_race.name || ': shared equally (no races left to move it to)'
      from season_owners where season_id = s.id;
  end if;
  update races set pot_moved_pct = v_pot, pot_pct = 0 where id = p_race_id;
  insert into audit_log (user_id, table_name, op, row_data)
  values (auth.uid(), 'automation', 'pot_redistributed', jsonb_build_object('race_id', p_race_id, 'pot_pct', v_pot, 'to_races', coalesce(cardinality(v_ids), 0)));
end $function$
;

CREATE OR REPLACE FUNCTION public.reminders_core()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c notif_config; r record; o record; v_win int; v_max int; v_mins int; v_left text; v_title text; v_body text; v_when text;
        v_new int := 0; v_ins int;
begin
  select * into c from notif_config where id = 1;
  update notification_queue set status = 'pending' where status = 'sending' and claimed_at < now() - interval '10 minutes';
  update notification_queue q set status = 'skipped', error = 'Picks had already locked'
    from races ra where q.race_id = ra.id and q.status = 'pending' and q.kind = 'reminder' and (ra.pick_deadline <= now() or ra.status <> 'open');
  v_max := greatest(coalesce((select max(x) from unnest(c.remind_hours) x), 0),
                    coalesce((select max(x) from profiles p, unnest(p.remind_hours) x), 0));
  if v_max > 0 then
    for r in
      select ra.id, ra.round, ra.name, ra.pick_deadline, ra.season_id, s.picks_per_owner
        from races ra join seasons s on s.id = ra.season_id
       where not is_test_season(ra.season_id) and ra.status = 'open' and ra.sheet_published and ra.pick_deadline > now()
         and ra.pick_deadline <= now() + v_max * interval '1 hour'
    loop
      v_mins := ceil(extract(epoch from (r.pick_deadline - now())) / 60);
      v_left := case when v_mins < 60 then v_mins || ' min'
                     when v_mins < 120 then 'about 1 hour'
                     when v_mins < 2880 then 'about ' || round(v_mins / 60.0) || ' hours'
                     else 'about ' || round(v_mins / 1440.0) || ' days' end;
      v_title := 'R' || r.round || ' ' || regexp_replace(r.name, ' Grand Prix$', ' GP') || ': picks lock in ' || v_left;
      for o in
        select so.owner_id, pr.timezone, pr.notify_email, pr.notify_push, pr.remind_hours as mine, u.email,
               (select count(*) from picks p where p.race_id = r.id and p.owner_id = so.owner_id) as n
          from season_owners so
          join profiles pr on pr.user_id = so.owner_id and pr.approved and not pr.is_placeholder
          join auth.users u on u.id = pr.user_id
         where so.season_id = r.season_id
           and (select count(*) from picks p where p.race_id = r.id and p.owner_id = so.owner_id) < r.picks_per_owner
      loop
        select min(x) into v_win from unnest(coalesce(o.mine, c.remind_hours)) x
         where r.pick_deadline - x * interval '1 hour' <= now();
        if v_win is null then continue; end if;
        v_when := to_char(r.pick_deadline at time zone o.timezone, 'FMDy FMMon FMDD "at" FMHH12:MI AM');
        v_body := case when o.n = 0 then 'You have not made your picks yet. They lock ' || v_when || '.'
                       else 'You have ' || o.n || ' of ' || r.picks_per_owner || ' picks in. They lock ' || v_when || '.' end;
        if o.notify_push and exists (select 1 from push_subscriptions ps where ps.owner_id = o.owner_id) then
          insert into notification_queue (owner_id, race_id, window_hours, channel, title, body)
          select o.owner_id, r.id, v_win, 'push', v_title, v_body
           where not exists (select 1 from notification_queue q where q.owner_id = o.owner_id and q.race_id = r.id and q.channel = 'push' and q.kind = 'reminder' and q.window_hours <= v_win)
          on conflict do nothing;
          get diagnostics v_ins = row_count; v_new := v_new + v_ins;
        end if;
        if o.notify_email and o.email is not null then
          insert into notification_queue (owner_id, race_id, window_hours, channel, title, body, to_address)
          select o.owner_id, r.id, v_win, 'email', v_title, v_body, o.email
           where not exists (select 1 from notification_queue q where q.owner_id = o.owner_id and q.race_id = r.id and q.channel = 'email' and q.kind = 'reminder' and q.window_hours <= v_win)
          on conflict do nothing;
          get diagnostics v_ins = row_count; v_new := v_new + v_ins;
        end if;
      end loop;
    end loop;
  end if;
  perform notify_dispatch();
  return jsonb_build_object('queued', v_new, 'waiting', (select count(*) from notification_queue where status = 'pending'));
end $function$
;

CREATE OR REPLACE FUNCTION public.remove_league_member(p_league integer, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_perm_league('owners', p_league) then raise exception 'Not allowed'; end if;
  if p_user = auth.uid() then raise exception 'You cannot remove yourself'; end if;
  if exists (select 1 from profiles where user_id = p_user and is_principal) then raise exception 'The principal admin cannot be removed'; end if;
  delete from league_members where league_id = p_league and user_id = p_user;
end $function$
;

CREATE OR REPLACE FUNCTION public.remove_push_subscription(p_endpoint text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  delete from push_subscriptions where endpoint = p_endpoint and owner_id = auth.uid();
  if not exists (select 1 from push_subscriptions where owner_id = auth.uid()) then
    update profiles set notify_push = false where user_id = auth.uid();
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.rename_owner(p_user uuid, p_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (has_perm('owners') or exists (select 1 from league_members lm where lm.user_id = p_user and lm.league_id in (select my_perm_leagues('owners')))) then raise exception 'Not allowed'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter a name'; end if;
  update profiles set display_name = trim(p_name) where user_id = p_user;
end $function$
;

CREATE OR REPLACE FUNCTION public.reopen_race(p_race_id integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_perm_race('results', p_race_id) then raise exception 'Not allowed'; end if;
  if (select pot_moved_pct from races where id = p_race_id) > 0 then
    raise exception 'This race''s pot was already moved to other races because nobody scored; adjust the pots by hand if the result changes';
  end if;
  update races set status = 'results_pending' where id = p_race_id and status = 'final';
end $function$
;

CREATE OR REPLACE FUNCTION public.replace_driver(p_race_id integer, p_out_code text, p_in_code text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_out int; v_in int; v_race races; v_locked boolean; v_name_out text; v_name_in text; v_title text; v_body text; o record; v_when text;
begin
  if not has_perm_race('sheets', p_race_id) then raise exception 'Not allowed'; end if;
  select * into v_race from races where id = p_race_id;
  select id, name into v_out, v_name_out from drivers where code = p_out_code;
  select id, name into v_in, v_name_in from drivers where code = p_in_code;
  if v_out is null or v_in is null then raise exception 'Unknown driver code'; end if;
  v_locked := v_race.status <> 'open' or (v_race.pick_deadline is not null and v_race.pick_deadline <= now());
  if v_race.sheet_published and v_race.status in ('open', 'scheduled') then
    v_title := 'R' || v_race.round || ' ' || regexp_replace(v_race.name, ' Grand Prix$', ' GP') || ': a driver you picked was replaced';
    for o in
      select distinct p.owner_id, pr.timezone, pr.notify_email, pr.notify_push, u.email
        from picks p join sheet_rows sr on sr.race_id = p.race_id and sr.row_rank = p.row_rank and sr.driver_id = v_out
        join profiles pr on pr.user_id = p.owner_id and pr.approved and not pr.is_placeholder
        join auth.users u on u.id = pr.user_id
       where p.race_id = p_race_id
    loop
      v_when := case when v_locked or v_race.pick_deadline is null then null else to_char(v_race.pick_deadline at time zone o.timezone, 'FMDy FMMon FMDD "at" FMHH12:MI AM') end;
      v_body := v_name_out || ' has been replaced by ' || v_name_in || '. ' ||
                case when v_locked then 'Picks are locked, so ' || v_name_in || ' takes the pick with the same multiplier.'
                     else 'Your pick moves to ' || v_name_in || ' with the same multiplier, or you can change your picks until ' || v_when || '.' end;
      insert into inbox (owner_id, kind, title, body, url, race_id) values (o.owner_id, 'driver_change', v_title, v_body, '#/picks', p_race_id);
      if o.notify_push and exists (select 1 from push_subscriptions ps where ps.owner_id = o.owner_id) then
        insert into notification_queue (owner_id, race_id, kind, channel, title, body) values (o.owner_id, p_race_id, 'driver_change', 'push', v_title, v_body);
      end if;
      if o.notify_email and o.email is not null then
        insert into notification_queue (owner_id, race_id, kind, channel, title, body, to_address) values (o.owner_id, p_race_id, 'driver_change', 'email', v_title, v_body, o.email);
      end if;
    end loop;
  end if;
  update sheet_rows set driver_id = v_in where race_id = p_race_id and driver_id = v_out;
  if not found then raise exception '% is not on the list for this race', p_out_code; end if;
  delete from race_entries where race_id = p_race_id and driver_id = v_out;
  insert into race_entries values (p_race_id, v_in) on conflict do nothing;
  insert into driver_replacements (season_id, out_driver_id, in_driver_id, effective_round)
  values (v_race.season_id, v_out, v_in, v_race.round);
  perform notify_dispatch();
end $function$
;

CREATE OR REPLACE FUNCTION public.request_test_notification()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p profiles; v_email text; v_push int := 0; v_mail int := 0;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from notification_queue where owner_id = auth.uid() and kind = 'test' and created_at > now() - interval '20 seconds') then
    raise exception 'Hold on a few seconds before sending another test';
  end if;
  select * into p from profiles where user_id = auth.uid();
  select email into v_email from auth.users where id = auth.uid();
  if exists (select 1 from push_subscriptions where owner_id = auth.uid()) then
    insert into notification_queue (owner_id, kind, channel, title, body)
    values (auth.uid(), 'test', 'push', 'F1 League test', 'It works! You will get a nudge like this before picks lock.');
    v_push := 1;
  end if;
  if p.notify_email and v_email is not null then
    insert into notification_queue (owner_id, kind, channel, title, body, to_address)
    values (auth.uid(), 'test', 'email', 'F1 League test', 'It works! You will get a nudge like this before picks lock.', v_email);
    v_mail := 1;
  end if;
  perform notify_dispatch();
  return jsonb_build_object('push', v_push, 'email', v_mail);
end $function$
;

CREATE OR REPLACE FUNCTION public.restore_backup(p jsonb, p_confirm text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t text; n int; counts jsonb := '{}';
  ins text[] := array['drivers','seasons','season_scoring','season_owners','races','race_entries','sheet_rows','picks','results',
                      'fia_standings','driver_replacements','payments','season_adjustments','invites'];
begin
  if not (is_service() or exists (select 1 from profiles where user_id = auth.uid() and is_admin)) then raise exception 'Only the admin can restore a backup'; end if;
  if p_confirm is distinct from 'RESTORE' then raise exception 'Type RESTORE to confirm'; end if;
  if coalesce(p->>'app', '') <> 'f1-fantasy-league' or jsonb_typeof(p->'tables') <> 'object' then raise exception 'This is not a league backup file'; end if;
  foreach t in array ins loop
    if jsonb_typeof(p->'tables'->t) <> 'array' then raise exception 'The backup is missing the "%" part', t; end if;
  end loop;

  foreach t in array ins loop execute format('alter table public.%I disable trigger user', t); end loop;   -- no audit spam, no sign-up helpers

  delete from automation_requests where true; delete from invites where true;
  delete from picks where true; delete from results where true; delete from sheet_rows where true; delete from race_entries where true; delete from fia_standings where true;
  delete from driver_replacements where true; delete from payments where true; delete from season_adjustments where true; delete from season_owners where true; delete from season_scoring where true;
  delete from races where true; delete from seasons where true; delete from drivers where true;

  foreach t in array ins loop
    execute format('insert into public.%I overriding system value select * from jsonb_populate_recordset(null::public.%I, $1)', t, t) using p->'tables'->t;
    get diagnostics n = row_count; counts := counts || jsonb_build_object(t, n);
  end loop;

  foreach t in array array['drivers','seasons','races','payments','season_adjustments','driver_replacements'] loop
    execute format('select setval(pg_get_serial_sequence(%L, ''id''), greatest((select coalesce(max(id), 1) from public.%I), 1))', 'public.' || t, t);
  end loop;
  insert into app_meta (key, value) values ('headshot_pattern', coalesce(p->>'headshot_pattern', ''))
  on conflict (key) do update set value = excluded.value;

  foreach t in array ins loop execute format('alter table public.%I enable trigger user', t); end loop;
  insert into audit_log (user_id, table_name, op, row_data) values (auth.uid(), 'backup', 'RESTORE', jsonb_build_object('exported_at', p->'exported_at', 'counts', counts));
  return counts;
end $function$
;

CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.run_automation(p_season_id integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s seasons; nxt races; prev races; v_have_standings boolean; v_n int := 0;
begin
  select * into s from seasons where id = p_season_id;
  if is_test_season(p_season_id) then return 0; end if;
  if s.review_sheets then return 0; end if;
  select * into nxt from races
   where season_id = p_season_id and status = 'scheduled'
     and not exists (select 1 from sheet_rows where race_id = races.id)
   order by round limit 1;
  if not found then return 0; end if;
  if s.first_order = 'admin' and nxt.round = (select min(round) from races where season_id = p_season_id and status <> 'cancelled') then return 0; end if;   -- first race set by hand
  if exists (select 1 from races where season_id = p_season_id and round < nxt.round and status not in ('final','cancelled')) then return 0; end if;
  select * into prev from races where season_id = p_season_id and round < nxt.round and status <> 'cancelled' order by round desc limit 1;
  select exists (select 1 from fia_standings where season_id = p_season_id and after_round >= coalesce(prev.round, 0)) into v_have_standings;
  if not v_have_standings then return 0; end if;
  begin
    if not exists (select 1 from race_entries where race_id = nxt.id) and prev.id is not null then
      insert into race_entries select nxt.id, driver_id from race_entries where race_id = prev.id;
    end if;
    if nxt.pick_deadline is null and nxt.fp1_start is not null then
      update races set pick_deadline = nxt.fp1_start - s.pick_deadline_before_fp1 where id = nxt.id;
    end if;
    if (select pick_deadline from races where id = nxt.id) is null then
      raise exception 'No pick deadline and no First Practice time for %', nxt.name; end if;
    v_n := build_sheet(nxt.id);
    perform do_publish_sheet(nxt.id);
    insert into audit_log (user_id, table_name, op, row_data)
    values (auth.uid(), 'automation', 'sheet_published', jsonb_build_object('race_id', nxt.id, 'round', nxt.round));
  exception when others then
    insert into audit_log (user_id, table_name, op, row_data)
    values (auth.uid(), 'automation', 'error', jsonb_build_object('race_id', nxt.id, 'round', nxt.round, 'error', sqlerrm));
    v_n := 0;
  end;
  return v_n;
end $function$
;

CREATE OR REPLACE FUNCTION public.run_automation_now(p_season_id integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_perm_season('sheets', p_season_id) then raise exception 'Not allowed'; end if;
  return run_automation(p_season_id);
end $function$
;

CREATE OR REPLACE FUNCTION public.run_reminders_now()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_perm('settings') then raise exception 'Not allowed'; end if;
  return reminders_core();
end $function$
;

CREATE OR REPLACE FUNCTION public.save_privilege_group(p_id integer, p_name text, p_desc text, p_scope text, p_is_admin boolean, p_perms jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id int; v_clean jsonb := '{}'::jsonb; e record;
begin
  if not is_principal() then raise exception 'Only the principal admin can edit groups.'; end if;
  for e in select key, value from jsonb_each_text(coalesce(p_perms, '{}'::jsonb)) loop
    if e.key = any (valid_perm_keys()) and e.value in ('edit', 'view') then v_clean := v_clean || jsonb_build_object(e.key, e.value); end if;
  end loop;
  if p_id is null then
    if coalesce(trim(p_name), '') = '' then raise exception 'Give the group a name.'; end if;
    if p_scope not in ('app', 'league') then raise exception 'Unknown scope'; end if;
    insert into privilege_groups (name, description, scope, is_admin, perms) values (trim(p_name), coalesce(p_desc, ''), p_scope, coalesce(p_is_admin, false) and p_scope = 'league', v_clean) returning id into v_id;
  else
    update privilege_groups set
        name = case when is_system then name else coalesce(nullif(trim(p_name), ''), name) end,
        description = coalesce(p_desc, description),
        is_admin = case when scope = 'league' then coalesce(p_is_admin, is_admin) else is_admin end,
        perms = v_clean
      where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Group not found'; end if;
    perform recompute_group(v_id);
  end if;
  perform log_privilege('save_group', jsonb_build_object('group', v_id, 'perms', v_clean));
  return v_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_ua text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into push_subscriptions (owner_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, p_ua)
  on conflict (endpoint) do update set owner_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
  update profiles set notify_push = true where user_id = auth.uid();
end $function$
;

CREATE OR REPLACE FUNCTION public.season_available_purse(p_season_id integer)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select (select count(*) from season_owners where season_id = p_season_id) * s.buy_in
         - (select coalesce(sum(x), 0) from unnest(s.podium_prizes) x)
  from seasons s where s.id = p_season_id
$function$
;

CREATE OR REPLACE FUNCTION public.season_carry_in(p_season integer, p_owner uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_prev int;
begin
  select p.id into v_prev from seasons c join seasons p on p.league_id = c.league_id and p.year = c.year - 1 where c.id = p_season;
  if v_prev is null then return 0; end if;
  return season_carry_out(v_prev, p_owner);
end $function$
;

CREATE OR REPLACE FUNCTION public.season_carry_out(p_season integer, p_owner uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v numeric;
begin
  if not (is_service() or p_owner = auth.uid() or has_perm('payments')
          or exists (select 1 from seasons s where s.id = p_season and s.league_id in (select my_view_leagues('payments')))) then return 0; end if;
  select case when so.next_status = 'carry'
              then least(s.retainer, greatest(0, t.total_winnings - s.buy_in
                     + coalesce((select sum(p.amount) from payments p where p.season_id = so.season_id and p.owner_id = so.owner_id and p.kind = 'payment_in'), 0)
                     - coalesce((select sum(p.amount) from payments p where p.season_id = so.season_id and p.owner_id = so.owner_id and p.kind = 'payout'), 0)))
              else 0 end
    into v
    from season_owners so
    join seasons s on s.id = so.season_id
    join v_owner_season_totals t on t.season_id = so.season_id and t.owner_id = so.owner_id
   where so.season_id = p_season and so.owner_id = p_owner;
  return coalesce(v, 0);
end $function$
;

CREATE OR REPLACE FUNCTION public.seed_season_scoring()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  insert into season_scoring (season_id, session_type, enabled, points_table, triple_bonus)
  values (new.id, 'race', true, '{12,11,10,9,8,7,6,5,4,3,2,1}', 30), (new.id, 'sprint', false, '{8,7,6,5,4,3,2,1}', 0);
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.send_announcement(p_title text, p_body text, p_league_id integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o record; v_t text := trim(coalesce(p_title, '')); v_b text := trim(coalesce(p_body, ''));
        v_push int := 0; v_email int := 0; v_none int := 0; v_id int; v_got boolean;
begin
  if not has_perm_league('settings', p_league_id) then raise exception 'Not allowed'; end if;
  if exists (select 1 from leagues where id = p_league_id and is_test) then raise exception 'Announcements are switched off in the practice league'; end if;
  if v_t = '' or v_b = '' then raise exception 'Add a title and a message'; end if;
  if char_length(v_t) > 80 then raise exception 'The title is too long (80 characters at most)'; end if;
  if char_length(v_b) > 500 then raise exception 'The message is too long (500 characters at most)'; end if;
  if exists (select 1 from announcements where league_id = p_league_id and created_at > now() - interval '20 seconds') then
    raise exception 'An announcement was just sent. Wait a few seconds before sending another.';
  end if;
  insert into announcements (created_by, title, body, league_id) values (auth.uid(), v_t, v_b, p_league_id) returning id into v_id;
  for o in
    select pr.user_id, pr.notify_email, pr.notify_push, u.email
      from profiles pr join auth.users u on u.id = pr.user_id join league_members lm on lm.user_id = pr.user_id and lm.league_id = p_league_id
     where pr.approved and not pr.is_placeholder
  loop
    v_got := false;
    if o.notify_push and exists (select 1 from push_subscriptions ps where ps.owner_id = o.user_id) then
      insert into notification_queue (owner_id, kind, channel, title, body, url) values (o.user_id, 'announcement', 'push', v_t, v_b, '#/home');
      v_push := v_push + 1; v_got := true;
    end if;
    if o.notify_email and o.email is not null then
      insert into notification_queue (owner_id, kind, channel, title, body, to_address, url) values (o.user_id, 'announcement', 'email', v_t, v_b, o.email, '#/home');
      v_email := v_email + 1; v_got := true;
    end if;
    if not v_got then v_none := v_none + 1; end if;
  end loop;
  update announcements set push_count = v_push, email_count = v_email, nobody_count = v_none where id = v_id;
  perform notify_dispatch();
  return jsonb_build_object('push', v_push, 'email', v_email, 'nobody', v_none);
end $function$
;

CREATE OR REPLACE FUNCTION public.set_headshot_pattern(p text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_perm('schedule') then raise exception 'Not allowed'; end if;
  insert into app_meta (key, value) values ('headshot_pattern', trim(coalesce(p, '')))
  on conflict (key) do update set value = excluded.value;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_league_reply_to(p_league integer, p_email text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_perm_league('settings', p_league) then raise exception 'Not allowed'; end if;
  if coalesce(trim(p_email), '') <> '' and trim(p_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That does not look like an email address'; end if;
  update leagues set admin_email = nullif(trim(p_email), '') where id = p_league;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_member_approved(p_user uuid, p_approved boolean, p_league integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if p_user = auth.uid() then raise exception 'You cannot change your own access'; end if;
  if p_league is not null and p_approved then
    if not has_perm_league('owners', p_league) then raise exception 'Not allowed'; end if;
    insert into league_members (league_id, user_id, role) values (p_league, p_user, 'member') on conflict do nothing;
    update profiles set approved = true where user_id = p_user;
  else
    if not has_perm('owners') then raise exception 'Not allowed'; end if;
    update profiles set approved = p_approved where user_id = p_user;
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_member_perms(p_league integer, p_user uuid, p_role text, p_permissions text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin raise exception 'Privileges are now set with groups: Admin, then Users.'; end $function$
;

CREATE OR REPLACE FUNCTION public.set_my_next_status(p_season_id integer, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if p_status not in ('undecided', 'continuing', 'carry', 'leaving') then raise exception 'Unknown status'; end if;
  update season_owners set next_status = p_status where season_id = p_season_id and owner_id = auth.uid();
  if not found then raise exception 'You are not in this season'; end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_next_status(p_season_id integer, p_owner uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_perm_season('payments', p_season_id) then raise exception 'Not allowed'; end if;
  if p_status not in ('undecided', 'continuing', 'carry', 'leaving') then raise exception 'Unknown status'; end if;
  update season_owners set next_status = p_status where season_id = p_season_id and owner_id = p_owner;
  if not found then raise exception 'That owner is not in this season'; end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_notify_settings(p_hours integer[], p_app_url text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v int[];
begin
  if not has_perm('settings') then raise exception 'Not allowed'; end if;
  select coalesce(array_agg(distinct x order by x desc), '{}') into v from unnest(p_hours) x where x between 1 and 168;
  if cardinality(v) = 0 then raise exception 'Pick at least one reminder time'; end if;
  if cardinality(v) > 6 then raise exception 'Six reminder times at most'; end if;
  update notif_config set remind_hours = v, app_url = nullif(trim(coalesce(p_app_url, '')), '') where id = 1;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_permissions(p_user uuid, p_is_admin boolean, p_permissions text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin raise exception 'Privileges are now set with groups: Admin, then Users.'; end $function$
;

CREATE OR REPLACE FUNCTION public.set_result(p_race_id integer, p_code text, p_status result_status, p_position integer DEFAULT NULL::integer, p_session text DEFAULT 'race'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_perm_race('results', p_race_id) then raise exception 'Not allowed'; end if;
  update results set status = p_status, finish_position = coalesce(p_position, finish_position), needs_review = false
   where race_id = p_race_id and session_type = p_session and driver_id = (select id from drivers where code = p_code);
  if not found then raise exception 'No result row for % in race %', p_code, p_race_id; end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_result_order(p_race_id integer, p_codes text[], p_session text DEFAULT 'race'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_n int;
begin
  if not has_perm_race('results', p_race_id) then raise exception 'Not allowed'; end if;
  with first_seen as (
    select x.code, min(x.ord) as ord from unnest(p_codes) with ordinality as x(code, ord) group by x.code
  ), numbered as (
    select code, row_number() over (order by ord) as n from first_seen
  )
  update results r set finish_position = nb.n, needs_review = false
    from numbered nb join drivers d on d.code = nb.code
   where r.driver_id = d.id and r.race_id = p_race_id and r.session_type = p_session and r.finish_position <> nb.n;
  get diagnostics v_n = row_count;
  return v_n;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_sheet_order(p_race_id integer, p_driver_ids integer[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not has_perm_race('sheets', p_race_id) then raise exception 'Not allowed'; end if;
  if (select count(*) from sheet_rows where race_id = p_race_id) <> cardinality(p_driver_ids)
     or (select count(distinct x) from unnest(p_driver_ids) x) <> cardinality(p_driver_ids)
     or exists (select 1 from sheet_rows where race_id = p_race_id and driver_id <> all (p_driver_ids)) then
    raise exception 'The new order must contain exactly the drivers on the sheet';
  end if;
  set constraints sheet_rows_race_driver_key deferred;
  update sheet_rows s set driver_id = p_driver_ids[s.row_rank] where s.race_id = p_race_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_sprint_pick(p_race_id integer, p_row_rank integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_race races;
begin
  select * into v_race from races where id = p_race_id;
  if not found or not v_race.is_sprint then raise exception 'This is not a sprint weekend'; end if;
  if not exists (select 1 from season_owners where season_id = v_race.season_id and owner_id = auth.uid()) then raise exception 'You are not an owner in this season'; end if;
  if v_race.status <> 'open' or v_race.pick_deadline is null or now() >= v_race.pick_deadline then raise exception 'The pick deadline has passed'; end if;
  if not exists (select 1 from picks where race_id = p_race_id and owner_id = auth.uid() and row_rank = p_row_rank) then raise exception 'Your Sprint Pick must be one of your picks'; end if;
  insert into sprint_picks values (p_race_id, auth.uid(), p_row_rank) on conflict (race_id, owner_id) do update set row_rank = excluded.row_rank;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_user_group(p_user uuid, p_scope text, p_league integer, p_group integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare g privilege_groups; v_me uuid := auth.uid(); v_pr boolean := is_principal(); v_mine text[]; v_cur_perms text[]; v_name text;
begin
  if v_me is null and not is_service() then raise exception 'Not allowed'; end if;
  if exists (select 1 from profiles where user_id = p_user and is_principal) then raise exception 'The principal admin cannot be changed.'; end if;
  if p_user = v_me and not v_pr then raise exception 'You cannot change your own group.'; end if;
  select display_name into v_name from profiles where user_id = p_user;

  if p_scope = 'app' then
    if not v_pr then raise exception 'Only the principal admin can make someone a Co-Admin.'; end if;
    if p_group is null then
      update profiles set group_id = null, is_admin = false, permissions = '{}' where user_id = p_user and not is_principal;
    else
      select * into g from privilege_groups where id = p_group and scope = 'app'; if not found then raise exception 'Choose an app-wide group.'; end if;
      update profiles set group_id = p_group where user_id = p_user;
      perform apply_profile_group(p_user);
    end if;
  elsif p_scope = 'league' then
    if p_group is null then raise exception 'Choose a group (use Remove from league to take someone out).'; end if;
    select * into g from privilege_groups where id = p_group and scope = 'league'; if not found then raise exception 'Choose a league group.'; end if;
    if not v_pr then
      if not has_perm_league('users', p_league) then raise exception 'Not allowed'; end if;
      select coalesce(array_agg(lp), '{}') into v_mine from (
        select unnest(permissions) lp from league_members where league_id = p_league and user_id = v_me
        union select unnest(permissions) from profiles where user_id = v_me and group_id is not null) q;
      if g.is_admin and not (exists (select 1 from league_members where league_id = p_league and user_id = v_me and role = 'admin')
                             or exists (select 1 from profiles where user_id = v_me and is_admin)) then
        raise exception 'Only a league admin can make someone a league admin.'; end if;
      if not perms_cover(v_mine, group_perm_array(g.perms)) then raise exception 'You cannot give a group more privileges than you have.'; end if;
      select permissions into v_cur_perms from league_members where league_id = p_league and user_id = p_user;
      if not perms_cover(v_mine, v_cur_perms) then raise exception 'That person has more privileges than you, so you cannot change them.'; end if;
    end if;
    insert into league_members (league_id, user_id, role, group_id) values (p_league, p_user, 'member', p_group)
      on conflict (league_id, user_id) do update set group_id = excluded.group_id;
    perform apply_member_group(p_league, p_user);
  else
    raise exception 'Unknown scope';
  end if;
  perform log_privilege('set_group', jsonb_build_object('user', p_user, 'name', v_name, 'scope', p_scope, 'league', p_league, 'group', p_group));
end $function$
;

CREATE OR REPLACE FUNCTION public.spread_pot(p_ids integer[], p_amount numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k int := cardinality(p_ids); v_units bigint := round(p_amount * 10000); v_base bigint; v_rem int; i int;
begin
  v_base := v_units / k; v_rem := (v_units % k)::int;
  for i in 1..k loop
    update races set pot_pct = pot_pct + (v_base + case when i <= v_rem then 1 else 0 end) / 10000.0 where id = p_ids[i];
  end loop;
end $function$
;

CREATE OR REPLACE FUNCTION public.submit_picks(p_race_id integer, p_rows integer[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_race races; v_need int; v_row int;
begin
  select * into v_race from races where id = p_race_id;
  if not found then raise exception 'Unknown race'; end if;
  if not exists (select 1 from season_owners where season_id = v_race.season_id and owner_id = auth.uid()) then
    raise exception 'You are not an owner in this season'; end if;
  if not v_race.sheet_published or v_race.status <> 'open' then raise exception 'Picks are not open for this race'; end if;
  if v_race.pick_deadline is null or now() >= v_race.pick_deadline then raise exception 'The pick deadline has passed'; end if;
  select picks_per_owner into v_need from seasons where id = v_race.season_id;
  if p_rows is null or cardinality(p_rows) <> v_need then raise exception 'Choose exactly % drivers', v_need; end if;
  if (select count(distinct x) from unnest(p_rows) x) <> v_need then raise exception 'Choose % different drivers', v_need; end if;
  foreach v_row in array p_rows loop
    if not exists (select 1 from sheet_rows where race_id = p_race_id and row_rank = v_row) then
      raise exception 'Row % is not on the sheet', v_row; end if;
  end loop;
  delete from picks where race_id = p_race_id and owner_id = auth.uid();
  insert into picks (race_id, owner_id, row_rank, source)
  select p_race_id, auth.uid(), x, 'submitted' from unnest(p_rows) x;
end $function$
;

CREATE OR REPLACE FUNCTION public.swap_grid_driver(p_season_id integer, p_out_code text, p_in_code text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_out int; v_in int; v_n int := 0; v_first int; r record;
begin
  if not has_perm_season('schedule', p_season_id) then raise exception 'Not allowed'; end if;
  select id into v_out from drivers where code = upper(p_out_code);
  select id into v_in  from drivers where code = upper(p_in_code);
  if v_out is null or v_in is null then raise exception 'Unknown driver code'; end if;
  for r in select id, round from races
            where season_id = p_season_id and status in ('scheduled','open') and not sheet_published order by round loop
    perform ensure_entries(r.id);
    if exists (select 1 from race_entries where race_id = r.id and driver_id = v_out) then
      delete from race_entries where race_id = r.id and driver_id = v_out;
      insert into race_entries (race_id, driver_id) values (r.id, v_in) on conflict do nothing;
      v_n := v_n + 1; v_first := coalesce(v_first, r.round);
    end if;
  end loop;
  if v_n = 0 then raise exception '% is not on the grid of any race that is still open for changes', upper(p_out_code); end if;
  insert into driver_replacements (season_id, out_driver_id, in_driver_id, effective_round) values (p_season_id, v_out, v_in, v_first);
  return v_n;
end $function$
;

CREATE OR REPLACE FUNCTION public.transfer_principal(p_to uuid, p_confirm text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_me uuid := auth.uid(); v_co int; v_to_name text; v_me_name text;
begin
  if v_me is null or not exists (select 1 from profiles where user_id = v_me and is_principal) then raise exception 'Only the principal admin can do this.'; end if;
  if p_confirm is distinct from 'TRANSFER PRINCIPAL ADMIN' then raise exception 'Confirmation text did not match.'; end if;
  if p_to = v_me then raise exception 'Choose someone else.'; end if;
  select display_name into v_to_name from profiles where user_id = p_to and approved and not is_placeholder;
  if v_to_name is null or not exists (select 1 from auth.users where id = p_to) then raise exception 'That person needs a real, approved account.'; end if;
  select display_name into v_me_name from profiles where user_id = v_me;
  select id into v_co from privilege_groups where name = 'Co-Admin';
  perform set_config('app.principal_transfer', 'on', true);
  update profiles set is_principal = false, group_id = v_co where user_id = v_me;
  update profiles set is_principal = true, is_admin = true, group_id = null where user_id = p_to;
  perform set_config('app.principal_transfer', 'off', true);
  perform apply_profile_group(v_me);
  perform log_privilege('transfer_principal', jsonb_build_object('from', v_me, 'from_name', v_me_name, 'to', p_to, 'to_name', v_to_name));
end $function$
;

CREATE OR REPLACE FUNCTION public.trg_announcement_inbox()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin perform inbox_add_all('announcement', new.title, new.body, '#/home', null, new.league_id); return new; end $function$
;

CREATE OR REPLACE FUNCTION public.trg_guard_principal()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if tg_op = 'DELETE' then
    if old.is_principal and not is_service() then raise exception 'The principal admin account cannot be deleted.'; end if;
    return old;
  end if;
  if new.is_principal is distinct from old.is_principal and coalesce(current_setting('app.principal_transfer', true), '') <> 'on' and not is_service() then
    raise exception 'Principal admin can only be changed with the Transfer feature.';
  end if;
  if old.is_principal and new.is_principal and (new.approved is distinct from old.approved and not new.approved) and not is_service() then
    raise exception 'The principal admin cannot be blocked.';
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.trg_member_default_group()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare g privilege_groups;
begin
  if new.group_id is null and coalesce(array_length(new.permissions, 1), 0) = 0 then
    select * into g from privilege_groups where scope = 'league' and name = case when new.role = 'admin' then 'League Admin' else 'User' end;
    if found then new.group_id := g.id; new.permissions := group_perm_array(g.perms); end if;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.trg_profile_default_league()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.approved
     and not exists (select 1 from league_members where user_id = new.user_id)
     and not exists (select 1 from invites i join auth.users u on lower(u.email) = i.email where u.id = new.user_id) then
    insert into league_members (league_id, user_id, role) values (1, new.user_id, 'member') on conflict do nothing;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.trg_results_inbox()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status = 'final' and old.status is distinct from 'final' and not is_test_season(new.season_id) then
    perform inbox_add_all('results', regexp_replace(new.name, ' Grand Prix$', ' GP') || ': results are in', 'The results are posted. Open the app to see how your picks did.', '#/race', new.id);
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.trg_season_owner_next()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_next int;
begin
  v_next := next_season_of(new.season_id);
  if v_next is null then return null; end if;
  if new.next_status in ('continuing', 'carry') then
    insert into season_owners (season_id, owner_id) values (v_next, new.owner_id) on conflict do nothing;
  elsif tg_op = 'UPDATE' and old.next_status in ('continuing', 'carry') then
    -- they changed their mind: take them back out, but only if nothing has happened for them in next season yet
    delete from season_owners so where so.season_id = v_next and so.owner_id = new.owner_id
      and not exists (select 1 from payments p where p.season_id = v_next and p.owner_id = new.owner_id)
      and not exists (select 1 from picks k join races r on r.id = k.race_id where r.season_id = v_next and k.owner_id = new.owner_id);
  end if;
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.trg_profile_new_account()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare o record; v_email text; v_match text; v_body text; v_n int := 0;
begin
  if new.is_placeholder or new.is_principal then return null; end if;
  select email into v_email from auth.users where id = new.user_id;
  -- a placeholder with the same first name is probably who this is
  select string_agg(display_name, ', ') into v_match from profiles
   where is_placeholder and lower(split_part(display_name, ' ', 1)) = lower(split_part(new.display_name, ' ', 1));
  v_body := new.display_name || coalesce(' (' || v_email || ')', '') || ' just created an account.'
         || case when v_match is not null then ' Possible placeholder to merge: ' || v_match || '.' else ' Merge them with their placeholder owner if they have one.' end;
  for o in select pr.user_id, pr.notify_email, pr.notify_push, u.email
             from profiles pr join auth.users u on u.id = pr.user_id
            where pr.is_principal and not pr.is_placeholder
  loop
    insert into inbox (owner_id, kind, title, body, url) values (o.user_id, 'admin', 'New account: ' || new.display_name, v_body, '#/admin/owners');
    if o.notify_push and exists (select 1 from push_subscriptions ps where ps.owner_id = o.user_id) then
      insert into notification_queue (owner_id, kind, channel, title, body, url) values (o.user_id, 'announcement', 'push', 'New account: ' || new.display_name, v_body, '#/admin/owners'); v_n := v_n + 1;
    end if;
    if o.notify_email and o.email is not null then
      insert into notification_queue (owner_id, kind, channel, title, body, to_address, url) values (o.user_id, 'announcement', 'email', 'New account: ' || new.display_name, v_body, o.email, '#/admin/owners'); v_n := v_n + 1;
    end if;
  end loop;
  if v_n > 0 then perform notify_dispatch(); end if;
  return null;
exception when others then
  return null;   -- never let a notification problem stop someone signing up
end $function$
;

CREATE OR REPLACE FUNCTION public.trg_season_pull_owners()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into season_owners (season_id, owner_id)
  select new.id, so.owner_id from season_owners so join seasons p on p.id = so.season_id
   where p.league_id = new.league_id and p.year = new.year - 1 and so.next_status in ('continuing', 'carry')
  on conflict do nothing;
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.valid_perm_keys()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
AS $function$ select array['schedule','sheets','results','picks','payments','owners','settings','users'] $function$
;

alter table public.announcements alter column created_at set default now();

alter table public.announcements alter column email_count set default 0;

alter table public.announcements alter column id set default nextval('announcements_id_seq'::regclass);

alter table public.announcements alter column league_id set default 1;

alter table public.announcements alter column nobody_count set default 0;

alter table public.announcements alter column push_count set default 0;

alter table public.app_notices alter column at set default now();

alter table public.app_notices alter column dismissed set default false;

alter table public.app_notices alter column id set default nextval('app_notices_id_seq'::regclass);

alter table public.audit_log alter column at set default now();

alter table public.audit_log alter column id set default nextval('audit_log_id_seq'::regclass);

alter table public.automation_requests alter column created_at set default now();

alter table public.automation_requests alter column handled set default false;

alter table public.automation_requests alter column id set default nextval('automation_requests_id_seq'::regclass);

alter table public.driver_replacements alter column id set default nextval('driver_replacements_id_seq'::regclass);

alter table public.drivers alter column id set default nextval('drivers_id_seq'::regclass);

alter table public.fia_standings alter column points set default 0;

alter table public.fia_standings alter column tiebreak_points set default 0;

alter table public.inbox alter column body set default ''::text;

alter table public.inbox alter column created_at set default now();

alter table public.inbox alter column id set default nextval('inbox_id_seq'::regclass);

alter table public.invites alter column created_at set default now();

alter table public.invites alter column league_id set default 1;

alter table public.invites alter column make_admin set default false;

alter table public.league_members alter column permissions set default '{}'::text[];

alter table public.league_members alter column role set default 'member'::text;

alter table public.leagues alter column created_at set default now();

alter table public.leagues alter column id set default nextval('leagues_id_seq'::regclass);

alter table public.leagues alter column is_test set default false;

alter table public.notif_config alter column id set default 1;

alter table public.notif_config alter column remind_hours set default '{24,3}'::integer[];

alter table public.notification_queue alter column attempts set default 0;

alter table public.notification_queue alter column created_at set default now();

alter table public.notification_queue alter column id set default nextval('notification_queue_id_seq'::regclass);

alter table public.notification_queue alter column kind set default 'reminder'::text;

alter table public.notification_queue alter column status set default 'pending'::text;

alter table public.notification_queue alter column url set default '#/picks'::text;

alter table public.payments alter column id set default nextval('payments_id_seq'::regclass);

alter table public.payments alter column paid_on set default CURRENT_DATE;

alter table public.picks alter column source set default 'submitted'::pick_source;

alter table public.picks alter column submitted_at set default now();

alter table public.privilege_groups alter column created_at set default now();

alter table public.privilege_groups alter column description set default ''::text;

alter table public.privilege_groups alter column id set default nextval('privilege_groups_id_seq'::regclass);

alter table public.privilege_groups alter column is_admin set default false;

alter table public.privilege_groups alter column is_system set default false;

alter table public.privilege_groups alter column perms set default '{}'::jsonb;

alter table public.profiles alter column approved set default false;

alter table public.profiles alter column created_at set default now();

alter table public.profiles alter column is_admin set default false;

alter table public.profiles alter column is_placeholder set default false;

alter table public.profiles alter column is_principal set default false;

alter table public.profiles alter column notify_email set default true;

alter table public.profiles alter column notify_push set default false;

alter table public.profiles alter column notify_results set default false;

alter table public.profiles alter column permissions set default '{}'::text[];

alter table public.profiles alter column spoiler_guard set default false;

alter table public.profiles alter column timezone set default 'America/Winnipeg'::text;

alter table public.push_subscriptions alter column created_at set default now();

alter table public.push_subscriptions alter column id set default nextval('push_subscriptions_id_seq'::regclass);

alter table public.races alter column id set default nextval('races_id_seq'::regclass);

alter table public.races alter column is_sprint set default false;

alter table public.races alter column pot_moved_pct set default 0;

alter table public.races alter column pot_pct set default 0;

alter table public.races alter column sheet_published set default false;

alter table public.races alter column status set default 'scheduled'::race_status;

alter table public.recap_cache alter column built_at set default now();

alter table public.results alter column needs_review set default false;

alter table public.results alter column session_type set default 'race'::text;

alter table public.season_adjustments alter column id set default nextval('season_adjustments_id_seq'::regclass);

alter table public.season_owners alter column next_status set default 'undecided'::text;

alter table public.season_scoring alter column points_table set default '{12,11,10,9,8,7,6,5,4,3,2,1}'::integer[];

alter table public.season_scoring alter column pot_mode set default 'combined'::text;

alter table public.season_scoring alter column quad_bonus set default 40;

alter table public.season_scoring alter column sprint_pot_pct set default 25;

alter table public.season_scoring alter column triple_bonus set default 30;

alter table public.seasons alter column buy_in set default 150;

alter table public.seasons alter column created_at set default now();

alter table public.seasons alter column first_order set default 'last_season'::text;

alter table public.seasons alter column id set default nextval('seasons_id_seq'::regclass);

alter table public.seasons alter column league_id set default 1;

alter table public.seasons alter column multipliers set default '{1,1.5,1.5,2.5,2.5,3.5,3.5,5.5,5.5,8,8,12,12,18,18,27.5,27.5,40,40,65,65,100}'::numeric[];

alter table public.seasons alter column pick_deadline_before_fp1 set default '00:00:00'::interval;

alter table public.seasons alter column picks_per_owner set default 3;

alter table public.seasons alter column podium_prizes set default '{60,30,10}'::numeric[];

alter table public.seasons alter column pot_max_pct set default 6;

alter table public.seasons alter column pot_min_pct set default 3;

alter table public.seasons alter column pot_step set default 1;

alter table public.seasons alter column redistribute_unscored_pot set default true;

alter table public.seasons alter column retainer set default 50;

alter table public.seasons alter column review_results set default true;

alter table public.seasons alter column review_sheets set default true;

alter table public.seasons alter column timezone set default 'America/Winnipeg'::text;

alter table public.announcements add constraint announcements_pkey PRIMARY KEY (id);

alter table public.app_meta add constraint app_meta_pkey PRIMARY KEY (key);

alter table public.app_notices add constraint app_notices_kind_year_key UNIQUE (kind, year);

alter table public.app_notices add constraint app_notices_pkey PRIMARY KEY (id);

alter table public.audit_log add constraint audit_log_pkey PRIMARY KEY (id);

alter table public.automation_requests add constraint automation_requests_pkey PRIMARY KEY (id);

alter table public.driver_replacements add constraint driver_replacements_pkey PRIMARY KEY (id);

alter table public.drivers add constraint drivers_code_key UNIQUE (code);

alter table public.drivers add constraint drivers_name_key UNIQUE (name);

alter table public.drivers add constraint drivers_pkey PRIMARY KEY (id);

alter table public.fia_standings add constraint fia_standings_pkey PRIMARY KEY (season_id, after_round, driver_id);

alter table public.inbox add constraint inbox_pkey PRIMARY KEY (id);

alter table public.invites add constraint invites_email_lower CHECK ((email = lower(email)));

alter table public.invites add constraint invites_pkey PRIMARY KEY (email);

alter table public.league_members add constraint league_members_pkey PRIMARY KEY (league_id, user_id);

alter table public.league_members add constraint league_members_role_check CHECK ((role = ANY (ARRAY['admin'::text, 'member'::text])));

alter table public.leagues add constraint leagues_pkey PRIMARY KEY (id);

alter table public.notif_config add constraint notif_config_id_check CHECK ((id = 1));

alter table public.notif_config add constraint notif_config_pkey PRIMARY KEY (id);

alter table public.notification_queue add constraint notification_queue_channel_check CHECK ((channel = ANY (ARRAY['push'::text, 'email'::text])));

alter table public.notification_queue add constraint notification_queue_pkey PRIMARY KEY (id);

alter table public.payments add constraint payments_amount_check CHECK ((amount > (0)::numeric));

alter table public.payments add constraint payments_pkey PRIMARY KEY (id);

alter table public.picks add constraint picks_pkey PRIMARY KEY (race_id, owner_id, row_rank);

alter table public.privilege_groups add constraint privilege_groups_name_key UNIQUE (name);

alter table public.privilege_groups add constraint privilege_groups_pkey PRIMARY KEY (id);

alter table public.privilege_groups add constraint privilege_groups_scope_check CHECK ((scope = ANY (ARRAY['app'::text, 'league'::text])));

alter table public.profiles add constraint profiles_pkey PRIMARY KEY (user_id);

alter table public.profiles add constraint profiles_remind_hours_ok CHECK (((remind_hours IS NULL) OR ((cardinality(remind_hours) <= 8) AND (remind_hours <@ ARRAY[1, 2, 3, 6, 12, 24, 48, 72]))));

alter table public.push_subscriptions add constraint push_subscriptions_endpoint_key UNIQUE (endpoint);

alter table public.push_subscriptions add constraint push_subscriptions_pkey PRIMARY KEY (id);

alter table public.race_entries add constraint race_entries_pkey PRIMARY KEY (race_id, driver_id);

alter table public.races add constraint races_pkey PRIMARY KEY (id);

alter table public.races add constraint races_season_id_round_key UNIQUE (season_id, round);

alter table public.recap_cache add constraint recap_cache_pkey PRIMARY KEY (season_id);

alter table public.results add constraint results_pkey PRIMARY KEY (race_id, session_type, driver_id);

alter table public.results add constraint results_session_type_check CHECK ((session_type = ANY (ARRAY['race'::text, 'sprint'::text])));

alter table public.season_adjustments add constraint season_adjustments_pkey PRIMARY KEY (id);

alter table public.season_owners add constraint season_owners_next_status_chk CHECK ((next_status = ANY (ARRAY['undecided'::text, 'continuing'::text, 'carry'::text, 'leaving'::text])));

alter table public.season_owners add constraint season_owners_pkey PRIMARY KEY (season_id, owner_id);

alter table public.season_scoring add constraint season_scoring_pkey PRIMARY KEY (season_id, session_type);

alter table public.season_scoring add constraint season_scoring_pot_mode_chk CHECK ((pot_mode = ANY (ARRAY['combined'::text, 'separate'::text])));

alter table public.season_scoring add constraint season_scoring_session_type_check CHECK ((session_type = ANY (ARRAY['race'::text, 'sprint'::text])));

alter table public.season_scoring add constraint season_scoring_sprint_pct_chk CHECK (((sprint_pot_pct >= (0)::numeric) AND (sprint_pot_pct <= (100)::numeric)));

alter table public.seasons add constraint seasons_first_order_check CHECK ((first_order = ANY (ARRAY['admin'::text, 'vegas'::text, 'last_season'::text, 'random'::text])));

alter table public.seasons add constraint seasons_league_year_key UNIQUE (league_id, year);

alter table public.seasons add constraint seasons_pkey PRIMARY KEY (id);

alter table public.sheet_rows add constraint sheet_rows_pkey PRIMARY KEY (race_id, row_rank);

alter table public.sheet_rows add constraint sheet_rows_race_driver_key UNIQUE (race_id, driver_id) DEFERRABLE;

alter table public.sprint_picks add constraint sprint_picks_pkey PRIMARY KEY (race_id, owner_id);

alter table public.user_flags add constraint user_flags_pkey PRIMARY KEY (owner_id, key);

alter table public.announcements add constraint announcements_created_by_fkey FOREIGN KEY (created_by) REFERENCES profiles(user_id) ON DELETE SET NULL;

alter table public.automation_requests add constraint automation_requests_race_id_fkey FOREIGN KEY (race_id) REFERENCES races(id) ON DELETE CASCADE;

alter table public.automation_requests add constraint automation_requests_season_id_fkey FOREIGN KEY (season_id) REFERENCES seasons(id) ON DELETE CASCADE;

alter table public.driver_replacements add constraint driver_replacements_in_driver_id_fkey FOREIGN KEY (in_driver_id) REFERENCES drivers(id);

alter table public.driver_replacements add constraint driver_replacements_out_driver_id_fkey FOREIGN KEY (out_driver_id) REFERENCES drivers(id);

alter table public.driver_replacements add constraint driver_replacements_season_id_fkey FOREIGN KEY (season_id) REFERENCES seasons(id) ON DELETE CASCADE;

alter table public.fia_standings add constraint fia_standings_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES drivers(id);

alter table public.fia_standings add constraint fia_standings_season_id_fkey FOREIGN KEY (season_id) REFERENCES seasons(id) ON DELETE CASCADE;

alter table public.inbox add constraint inbox_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES profiles(user_id) ON DELETE CASCADE;

alter table public.inbox add constraint inbox_race_id_fkey FOREIGN KEY (race_id) REFERENCES races(id) ON DELETE CASCADE;

alter table public.invites add constraint invites_claimed_by_fkey FOREIGN KEY (claimed_by) REFERENCES profiles(user_id);

alter table public.invites add constraint invites_created_by_fkey FOREIGN KEY (created_by) REFERENCES profiles(user_id);

alter table public.invites add constraint invites_season_id_fkey FOREIGN KEY (season_id) REFERENCES seasons(id) ON DELETE SET NULL;

alter table public.league_members add constraint league_members_group_id_fkey FOREIGN KEY (group_id) REFERENCES privilege_groups(id) ON DELETE SET NULL;

alter table public.league_members add constraint league_members_league_id_fkey FOREIGN KEY (league_id) REFERENCES leagues(id) ON DELETE CASCADE;

alter table public.league_members add constraint league_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(user_id) ON DELETE CASCADE;

alter table public.leagues add constraint leagues_created_by_fkey FOREIGN KEY (created_by) REFERENCES profiles(user_id);

alter table public.notification_queue add constraint notification_queue_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES profiles(user_id) ON DELETE CASCADE;

alter table public.notification_queue add constraint notification_queue_race_id_fkey FOREIGN KEY (race_id) REFERENCES races(id) ON DELETE CASCADE;

alter table public.payments add constraint payments_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES profiles(user_id);

alter table public.payments add constraint payments_season_id_fkey FOREIGN KEY (season_id) REFERENCES seasons(id) ON DELETE CASCADE;

alter table public.picks add constraint picks_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES profiles(user_id);

alter table public.picks add constraint picks_race_id_row_rank_fkey FOREIGN KEY (race_id, row_rank) REFERENCES sheet_rows(race_id, row_rank) ON DELETE CASCADE;

alter table public.profiles add constraint profiles_group_id_fkey FOREIGN KEY (group_id) REFERENCES privilege_groups(id) ON DELETE SET NULL;

alter table public.profiles add constraint profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

alter table public.push_subscriptions add constraint push_subscriptions_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES profiles(user_id) ON DELETE CASCADE;

alter table public.race_entries add constraint race_entries_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES drivers(id);

alter table public.race_entries add constraint race_entries_race_id_fkey FOREIGN KEY (race_id) REFERENCES races(id) ON DELETE CASCADE;

alter table public.races add constraint races_season_id_fkey FOREIGN KEY (season_id) REFERENCES seasons(id) ON DELETE CASCADE;

alter table public.recap_cache add constraint recap_cache_season_id_fkey FOREIGN KEY (season_id) REFERENCES seasons(id) ON DELETE CASCADE;

alter table public.results add constraint results_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES drivers(id);

alter table public.results add constraint results_race_id_fkey FOREIGN KEY (race_id) REFERENCES races(id) ON DELETE CASCADE;

alter table public.season_adjustments add constraint season_adjustments_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES profiles(user_id);

alter table public.season_adjustments add constraint season_adjustments_season_id_fkey FOREIGN KEY (season_id) REFERENCES seasons(id) ON DELETE CASCADE;

alter table public.season_owners add constraint season_owners_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES profiles(user_id);

alter table public.season_owners add constraint season_owners_season_id_fkey FOREIGN KEY (season_id) REFERENCES seasons(id) ON DELETE CASCADE;

alter table public.season_scoring add constraint season_scoring_season_id_fkey FOREIGN KEY (season_id) REFERENCES seasons(id) ON DELETE CASCADE;

alter table public.seasons add constraint seasons_league_id_fkey FOREIGN KEY (league_id) REFERENCES leagues(id);

alter table public.sheet_rows add constraint sheet_rows_driver_id_fkey FOREIGN KEY (driver_id) REFERENCES drivers(id);

alter table public.sheet_rows add constraint sheet_rows_race_id_fkey FOREIGN KEY (race_id) REFERENCES races(id) ON DELETE CASCADE;

alter table public.sprint_picks add constraint sprint_picks_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES profiles(user_id) ON DELETE CASCADE;

alter table public.sprint_picks add constraint sprint_picks_race_id_fkey FOREIGN KEY (race_id) REFERENCES races(id) ON DELETE CASCADE;

alter table public.user_flags add constraint user_flags_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES profiles(user_id) ON DELETE CASCADE;

CREATE INDEX idx_fk_announcements_created_by_fkey ON public.announcements USING btree (created_by);

CREATE INDEX automation_requests_open ON public.automation_requests USING btree (handled, kind);

CREATE INDEX idx_fk_automation_requests_race_id_fkey ON public.automation_requests USING btree (race_id);

CREATE INDEX idx_fk_automation_requests_season_id_fkey ON public.automation_requests USING btree (season_id);

CREATE INDEX idx_fk_driver_replacements_in_driver_id_fkey ON public.driver_replacements USING btree (in_driver_id);

CREATE INDEX idx_fk_driver_replacements_out_driver_id_fkey ON public.driver_replacements USING btree (out_driver_id);

CREATE INDEX idx_fk_driver_replacements_season_id_fkey ON public.driver_replacements USING btree (season_id);

CREATE INDEX idx_fk_fia_standings_driver_id_fkey ON public.fia_standings USING btree (driver_id);

CREATE INDEX idx_fk_inbox_race_id_fkey ON public.inbox USING btree (race_id);

CREATE INDEX inbox_owner_idx ON public.inbox USING btree (owner_id, id DESC);

CREATE INDEX idx_fk_invites_claimed_by_fkey ON public.invites USING btree (claimed_by);

CREATE INDEX idx_fk_invites_created_by_fkey ON public.invites USING btree (created_by);

CREATE INDEX idx_fk_invites_season_id_fkey ON public.invites USING btree (season_id);

CREATE INDEX idx_fk_league_members_user_id_fkey ON public.league_members USING btree (user_id);

CREATE INDEX league_members_group_idx ON public.league_members USING btree (group_id);

CREATE INDEX idx_fk_leagues_created_by_fkey ON public.leagues USING btree (created_by);

CREATE INDEX idx_fk_notification_queue_race_id_fkey ON public.notification_queue USING btree (race_id);

CREATE UNIQUE INDEX notification_queue_once ON public.notification_queue USING btree (owner_id, race_id, channel, window_hours) WHERE (kind = 'reminder'::text);

CREATE INDEX notification_queue_pending ON public.notification_queue USING btree (status) WHERE (status = ANY (ARRAY['pending'::text, 'sending'::text]));

CREATE INDEX idx_fk_payments_owner_id_fkey ON public.payments USING btree (owner_id);

CREATE INDEX idx_fk_payments_season_id_fkey ON public.payments USING btree (season_id);

CREATE INDEX idx_fk_picks_owner_id_fkey ON public.picks USING btree (owner_id);

CREATE INDEX idx_fk_picks_race_id_row_rank_fkey ON public.picks USING btree (race_id, row_rank);

CREATE INDEX profiles_group_idx ON public.profiles USING btree (group_id);

CREATE INDEX idx_fk_push_subscriptions_owner_id_fkey ON public.push_subscriptions USING btree (owner_id);

CREATE INDEX idx_fk_race_entries_driver_id_fkey ON public.race_entries USING btree (driver_id);

CREATE INDEX idx_fk_results_driver_id_fkey ON public.results USING btree (driver_id);

CREATE INDEX idx_fk_season_adjustments_owner_id_fkey ON public.season_adjustments USING btree (owner_id);

CREATE INDEX idx_fk_season_adjustments_season_id_fkey ON public.season_adjustments USING btree (season_id);

CREATE INDEX idx_fk_season_owners_owner_id_fkey ON public.season_owners USING btree (owner_id);

CREATE INDEX idx_fk_sheet_rows_driver_id_fkey ON public.sheet_rows USING btree (driver_id);

CREATE INDEX idx_fk_sprint_picks_owner_id_fkey ON public.sprint_picks USING btree (owner_id);

create view public.v_session_scores with (security_invoker=true) as
 WITH ranked AS (
         SELECT r.race_id,
            r.session_type,
            r.driver_id,
            r.finish_position,
            r.status,
                CASE
                    WHEN r.status <> 'dq'::result_status THEN count(*) FILTER (WHERE r.status <> 'dq'::result_status) OVER (PARTITION BY r.race_id, r.session_type ORDER BY r.finish_position, r.driver_id)
                    ELSE NULL::bigint
                END AS effective_position
           FROM results r
        ), scored AS (
         SELECT k.race_id,
            k.session_type,
            k.driver_id,
            k.finish_position,
            k.status,
            k.effective_position,
            ss.triple_bonus,
                CASE
                    WHEN (k.status = ANY (ARRAY['classified'::result_status, 'nc'::result_status])) AND k.effective_position <= cardinality(ss.points_table) THEN ss.points_table[k.effective_position]
                    ELSE 0
                END AS base_points
           FROM ranked k
             JOIN races ra ON ra.id = k.race_id
             JOIN season_scoring ss ON ss.season_id = ra.season_id AND ss.session_type = k.session_type AND ss.enabled
        )
 SELECT s.race_id,
    s.session_type,
    s.driver_id,
    s.finish_position,
    s.status,
    s.effective_position,
    s.base_points,
    sr.row_rank,
    sr.multiplier,
    s.base_points::numeric * COALESCE(sr.multiplier, 0::numeric) AS driver_points
   FROM scored s
     LEFT JOIN sheet_rows sr ON sr.race_id = s.race_id AND sr.driver_id = s.driver_id;

create view public.v_pick_status with (security_invoker=true) as
 SELECT ra.id AS race_id,
    ra.season_id,
    ra.round,
    so.owner_id,
    pr.display_name,
    ( SELECT count(*) AS count
           FROM picks p
          WHERE p.race_id = ra.id AND p.owner_id = so.owner_id) AS n_picks,
    s.picks_per_owner,
    (( SELECT count(*) AS count
           FROM picks p
          WHERE p.race_id = ra.id AND p.owner_id = so.owner_id)) = s.picks_per_owner AS complete
   FROM races ra
     JOIN seasons s ON s.id = ra.season_id
     JOIN season_owners so ON so.season_id = ra.season_id
     JOIN profiles pr ON pr.user_id = so.owner_id;

create view public.v_pot_check with (security_invoker=true) as
 SELECT season_id,
    sum(pot_pct) AS total_pct,
    count(*) AS races,
    sum(pot_pct) = 100::numeric AS ok
   FROM races
  WHERE status <> 'cancelled'::race_status
  GROUP BY season_id;

create view public.v_sprint_pick_eff with (security_invoker=true) as
 SELECT race_id,
    owner_id,
    COALESCE(( SELECT sp.row_rank
           FROM sprint_picks sp
          WHERE sp.race_id = o.race_id AND sp.owner_id = o.owner_id AND (EXISTS ( SELECT 1
                   FROM picks p2
                  WHERE p2.race_id = sp.race_id AND p2.owner_id = sp.owner_id AND p2.row_rank = sp.row_rank))), ( SELECT p3.row_rank
           FROM picks p3
             JOIN sheet_rows s3 ON s3.race_id = p3.race_id AND s3.row_rank = p3.row_rank
          WHERE p3.race_id = o.race_id AND p3.owner_id = o.owner_id
          ORDER BY s3.multiplier DESC, p3.row_rank DESC
         LIMIT 1)) AS row_rank,
    (EXISTS ( SELECT 1
           FROM sprint_picks sp
          WHERE sp.race_id = o.race_id AND sp.owner_id = o.owner_id AND (EXISTS ( SELECT 1
                   FROM picks p2
                  WHERE p2.race_id = sp.race_id AND p2.owner_id = sp.owner_id AND p2.row_rank = sp.row_rank)))) AS chosen
   FROM ( SELECT DISTINCT picks.race_id,
            picks.owner_id
           FROM picks) o;

create view public.v_owner_session_points with (security_invoker=true) as
 WITH vs AS MATERIALIZED (
         SELECT v_session_scores.race_id,
            v_session_scores.session_type,
            v_session_scores.driver_id,
            v_session_scores.base_points
           FROM v_session_scores
        ), ef AS MATERIALIZED (
         SELECT e.race_id,
            e.owner_id,
            e.row_rank,
            esr.driver_id AS sp_driver,
            esr.multiplier AS sp_mult
           FROM v_sprint_pick_eff e
             JOIN sheet_rows esr ON esr.race_id = e.race_id AND esr.row_rank = e.row_rank
        )
 SELECT p.race_id,
    p.owner_id,
    'race'::text AS session_type,
    count(*) AS n_picks,
    count(*) FILTER (WHERE COALESCE(v.base_points, 0) > 0) AS n_scoring,
    sum(COALESCE(v.base_points, 0)::numeric * sr.multiplier) AS pick_points,
        CASE
            WHEN count(*) = s.picks_per_owner AND count(*) FILTER (WHERE COALESCE(v.base_points, 0) > 0) = count(*) THEN
            CASE
                WHEN ra.is_sprint AND spc.enabled AND COALESCE(sv.base_points, 0) > 0 THEN spc.quad_bonus
                ELSE sc.triple_bonus
            END
            ELSE 0::numeric
        END AS bonus_points
   FROM picks p
     JOIN sheet_rows sr ON sr.race_id = p.race_id AND sr.row_rank = p.row_rank
     JOIN races ra ON ra.id = p.race_id
     JOIN seasons s ON s.id = ra.season_id
     JOIN season_scoring sc ON sc.season_id = s.id AND sc.session_type = 'race'::text AND sc.enabled
     LEFT JOIN vs v ON v.race_id = p.race_id AND v.session_type = 'race'::text AND v.driver_id = sr.driver_id
     LEFT JOIN season_scoring spc ON spc.season_id = s.id AND spc.session_type = 'sprint'::text AND spc.enabled
     LEFT JOIN ef e ON e.race_id = p.race_id AND e.owner_id = p.owner_id
     LEFT JOIN vs sv ON sv.race_id = p.race_id AND sv.session_type = 'sprint'::text AND sv.driver_id = e.sp_driver
  GROUP BY p.race_id, p.owner_id, s.picks_per_owner, sc.triple_bonus, ra.is_sprint, spc.enabled, spc.quad_bonus, sv.base_points
UNION ALL
 SELECT e.race_id,
    e.owner_id,
    'sprint'::text AS session_type,
    1::bigint AS n_picks,
        CASE
            WHEN COALESCE(v.base_points, 0) > 0 THEN 1
            ELSE 0
        END::bigint AS n_scoring,
    COALESCE(v.base_points, 0)::numeric * e.sp_mult AS pick_points,
    0::numeric AS bonus_points
   FROM ef e
     JOIN races ra ON ra.id = e.race_id AND ra.is_sprint
     JOIN season_scoring sc ON sc.season_id = ra.season_id AND sc.session_type = 'sprint'::text AND sc.enabled
     LEFT JOIN vs v ON v.race_id = e.race_id AND v.session_type = 'sprint'::text AND v.driver_id = e.sp_driver;

create view public.v_recap_best_single with (security_invoker=true) as
 SELECT DISTINCT ON (ra.season_id, p.owner_id) ra.season_id,
    p.owner_id,
    ra.round,
    d.code,
    d.name,
    v.finish_position,
    v.base_points,
    v.multiplier,
    v.driver_points AS pts
   FROM picks p
     JOIN races ra ON ra.id = p.race_id AND ra.status = 'final'::race_status
     JOIN sheet_rows sr ON sr.race_id = p.race_id AND sr.row_rank = p.row_rank
     JOIN v_session_scores v ON v.race_id = p.race_id AND v.session_type = 'race'::text AND v.driver_id = sr.driver_id
     JOIN drivers d ON d.id = sr.driver_id
  ORDER BY ra.season_id, p.owner_id, v.driver_points DESC, ra.round;

create view public.v_owner_race_points with (security_invoker=true) as
 WITH ss AS (
         SELECT v_owner_session_points.race_id,
            v_owner_session_points.owner_id,
            COALESCE(sum(v_owner_session_points.pick_points + v_owner_session_points.bonus_points) FILTER (WHERE v_owner_session_points.session_type = 'race'::text), 0::numeric) AS race_pts,
            COALESCE(sum(v_owner_session_points.pick_points + v_owner_session_points.bonus_points) FILTER (WHERE v_owner_session_points.session_type = 'sprint'::text), 0::numeric) AS sprint_pts
           FROM v_owner_session_points
          GROUP BY v_owner_session_points.race_id, v_owner_session_points.owner_id
        ), pts AS (
         SELECT ss.race_id,
            ss.owner_id,
            ss.race_pts,
            ss.sprint_pts,
            ss.race_pts + ss.sprint_pts AS points,
            sum(ss.race_pts) OVER (PARTITION BY ss.race_id) AS tot_race,
            sum(ss.sprint_pts) OVER (PARTITION BY ss.race_id) AS tot_sprint,
            sum(ss.race_pts + ss.sprint_pts) OVER (PARTITION BY ss.race_id) AS tot_all
           FROM ss
        )
 SELECT ra.season_id,
    ra.round,
    ra.name AS race_name,
    ra.status AS race_status,
    pts.race_id,
    pts.owner_id,
    pr.display_name,
    pts.points,
    pts.tot_all AS all_owner_points,
    season_available_purse(ra.season_id) * ra.pot_pct / 100::numeric AS race_pot,
        CASE
            WHEN sp.pot_mode = 'separate'::text AND ra.is_sprint AND pts.tot_sprint > 0::numeric THEN
            CASE
                WHEN pts.tot_race > 0::numeric THEN season_available_purse(ra.season_id) * ra.pot_pct / 100::numeric * (1::numeric - sp.sprint_pot_pct / 100::numeric) * pts.race_pts / pts.tot_race
                ELSE 0::numeric
            END + season_available_purse(ra.season_id) * ra.pot_pct / 100::numeric *
            CASE
                WHEN pts.tot_race > 0::numeric THEN sp.sprint_pot_pct / 100::numeric
                ELSE 1::numeric
            END * pts.sprint_pts / pts.tot_sprint
            WHEN pts.tot_all > 0::numeric THEN pts.points / pts.tot_all * season_available_purse(ra.season_id) * ra.pot_pct / 100::numeric
            ELSE 0::numeric
        END AS payout,
    pts.race_pts AS race_points,
    pts.sprint_pts AS sprint_points,
        CASE
            WHEN sp.pot_mode = 'separate'::text AND ra.is_sprint AND pts.tot_sprint > 0::numeric THEN season_available_purse(ra.season_id) * ra.pot_pct / 100::numeric *
            CASE
                WHEN pts.tot_race > 0::numeric THEN sp.sprint_pot_pct / 100::numeric
                ELSE 1::numeric
            END
            ELSE 0::numeric
        END AS sprint_pot
   FROM pts
     JOIN races ra ON ra.id = pts.race_id
     JOIN profiles pr ON pr.user_id = pts.owner_id
     LEFT JOIN season_scoring sp ON sp.season_id = ra.season_id AND sp.session_type = 'sprint'::text AND sp.enabled;

create view public.v_owner_season_totals with (security_invoker=true) as
 WITH per AS (
         SELECT v_owner_race_points.season_id,
            v_owner_race_points.owner_id,
            sum(v_owner_race_points.points) FILTER (WHERE v_owner_race_points.race_status = 'final'::race_status) AS total_points,
            sum(v_owner_race_points.payout) FILTER (WHERE v_owner_race_points.race_status = 'final'::race_status) AS race_earnings,
            count(*) FILTER (WHERE v_owner_race_points.race_status = 'final'::race_status AND v_owner_race_points.points > 0::numeric) AS races_scored
           FROM v_owner_race_points
          GROUP BY v_owner_race_points.season_id, v_owner_race_points.owner_id
        ), adj AS (
         SELECT season_adjustments.season_id,
            season_adjustments.owner_id,
            sum(season_adjustments.amount) AS amount
           FROM season_adjustments
          GROUP BY season_adjustments.season_id, season_adjustments.owner_id
        ), base AS (
         SELECT so.season_id,
            so.owner_id,
            pr.display_name,
            COALESCE(per.total_points, 0::numeric) AS total_points,
            COALESCE(per.races_scored, 0::bigint) AS races_scored,
            COALESCE(per.race_earnings, 0::numeric) + COALESCE(adj.amount, 0::numeric) AS earned
           FROM season_owners so
             JOIN profiles pr ON pr.user_id = so.owner_id
             LEFT JOIN per ON per.season_id = so.season_id AND per.owner_id = so.owner_id
             LEFT JOIN adj ON adj.season_id = so.season_id AND adj.owner_id = so.owner_id
        ), ranked AS (
         SELECT b.season_id,
            b.owner_id,
            b.display_name,
            b.total_points,
            b.races_scored,
            b.earned,
            rank() OVER (PARTITION BY b.season_id ORDER BY b.earned DESC) AS season_rank,
            count(*) OVER (PARTITION BY b.season_id, b.earned) AS tied_count
           FROM base b
        ), withprize AS (
         SELECT r.season_id,
            r.owner_id,
            r.display_name,
            r.total_points,
            r.races_scored,
            r.earned,
            r.season_rank,
            r.tied_count,
            (( SELECT COALESCE(sum(COALESCE(s.podium_prizes[g.g], 0::numeric)), 0::numeric) AS "coalesce"
                   FROM seasons s,
                    generate_series(r.season_rank, r.season_rank + r.tied_count - 1) g(g)
                  WHERE s.id = r.season_id)) / r.tied_count::numeric AS projected_podium_prize,
            (EXISTS ( SELECT 1
                   FROM races y
                  WHERE y.season_id = r.season_id)) AND NOT (EXISTS ( SELECT 1
                   FROM races x
                  WHERE x.season_id = r.season_id AND (x.status <> ALL (ARRAY['final'::race_status, 'cancelled'::race_status])))) AS season_complete
           FROM ranked r
        )
 SELECT season_id,
    owner_id,
    display_name,
    total_points,
    races_scored,
    earned,
    season_rank,
    projected_podium_prize,
    season_complete,
        CASE
            WHEN season_complete THEN projected_podium_prize
            ELSE 0::numeric
        END AS podium_prize,
    earned +
        CASE
            WHEN season_complete THEN projected_podium_prize
            ELSE 0::numeric
        END AS total_winnings,
    round(earned +
        CASE
            WHEN season_complete THEN projected_podium_prize
            ELSE 0::numeric
        END) AS total_winnings_rounded
   FROM withprize;

create view public.v_recap_picks with (security_invoker=true) as
 SELECT ra.season_id,
    p.race_id,
    ra.round,
    p.owner_id,
    sr.driver_id,
    COALESCE(v.base_points, 0)::numeric * sr.multiplier AS pts,
        CASE
            WHEN rp.points > 0::numeric THEN rp.payout * (COALESCE(v.base_points, 0)::numeric * sr.multiplier) / rp.points
            ELSE 0::numeric
        END AS pay
   FROM picks p
     JOIN races ra ON ra.id = p.race_id AND ra.status = 'final'::race_status
     JOIN sheet_rows sr ON sr.race_id = p.race_id AND sr.row_rank = p.row_rank
     LEFT JOIN v_session_scores v ON v.race_id = p.race_id AND v.session_type = 'race'::text AND v.driver_id = sr.driver_id
     LEFT JOIN v_owner_race_points rp ON rp.race_id = p.race_id AND rp.owner_id = p.owner_id;

create view public.v_my_balance with (security_invoker=true) as
 SELECT season_id,
    owner_id,
    display_name,
    buy_in,
    retainer,
    paid_in,
    balance_due,
    total_winnings,
    paid_out,
    winnings_owed,
    season_carry_out(season_id, owner_id) AS carry_out,
    season_carry_in(season_id, owner_id) AS carry_in
   FROM ( SELECT t.season_id,
            t.owner_id,
            t.display_name,
            s.buy_in,
            s.retainer,
            COALESCE(( SELECT sum(p.amount) AS sum
                   FROM payments p
                  WHERE p.season_id = t.season_id AND p.owner_id = t.owner_id AND p.kind = 'payment_in'::ledger_kind), 0::numeric) AS paid_in,
            s.buy_in - COALESCE(( SELECT sum(p.amount) AS sum
                   FROM payments p
                  WHERE p.season_id = t.season_id AND p.owner_id = t.owner_id AND p.kind = 'payment_in'::ledger_kind), 0::numeric) AS balance_due,
            t.total_winnings,
            COALESCE(( SELECT sum(p.amount) AS sum
                   FROM payments p
                  WHERE p.season_id = t.season_id AND p.owner_id = t.owner_id AND p.kind = 'payout'::ledger_kind), 0::numeric) AS paid_out,
            t.total_winnings - COALESCE(( SELECT sum(p.amount) AS sum
                   FROM payments p
                  WHERE p.season_id = t.season_id AND p.owner_id = t.owner_id AND p.kind = 'payout'::ledger_kind), 0::numeric) AS winnings_owed
           FROM v_owner_season_totals t
             JOIN seasons s ON s.id = t.season_id
          WHERE t.owner_id = auth.uid() OR has_perm('payments'::text) OR s.league_id IN ( SELECT my_view_leagues('payments'::text) AS my_view_leagues)) x;

create view public.v_recap_drivers with (security_invoker=true) as
 SELECT x.season_id,
    x.driver_id,
    d.code,
    d.name,
    count(*) AS picks,
    count(*) FILTER (WHERE x.pts > 0::numeric) AS scored,
    sum(x.pay) / count(*)::numeric AS avg_pay
   FROM v_recap_picks x
     JOIN drivers d ON d.id = x.driver_id
  GROUP BY x.season_id, x.driver_id, d.code, d.name;

create view public.v_recap_best_pick with (security_invoker=true) as
 SELECT DISTINCT ON (g.season_id, g.owner_id) g.season_id,
    g.owner_id,
    d.code,
    d.name,
    g.scored,
    g.pts
   FROM ( SELECT v_recap_picks.season_id,
            v_recap_picks.owner_id,
            v_recap_picks.driver_id,
            count(*) FILTER (WHERE v_recap_picks.pts > 0::numeric) AS scored,
            sum(v_recap_picks.pts) AS pts
           FROM v_recap_picks
          GROUP BY v_recap_picks.season_id, v_recap_picks.owner_id, v_recap_picks.driver_id) g
     JOIN drivers d ON d.id = g.driver_id
  ORDER BY g.season_id, g.owner_id, g.scored DESC, d.name;

create view public.v_recap_top_driver with (security_invoker=true) as
 SELECT x.season_id,
    x.round,
    x.driver_id,
    d.code,
    d.name,
    max(x.pts) AS pts,
    count(*) AS owners
   FROM v_recap_picks x
     JOIN drivers d ON d.id = x.driver_id
  GROUP BY x.season_id, x.round, x.driver_id, d.code, d.name;

create view public.v_recap_fav_pick with (security_invoker=true) as
 SELECT DISTINCT ON (g.season_id, g.owner_id) g.season_id,
    g.owner_id,
    d.code,
    d.name,
    g.picks,
    g.pts
   FROM ( SELECT v_recap_picks.season_id,
            v_recap_picks.owner_id,
            v_recap_picks.driver_id,
            count(*) AS picks,
            sum(v_recap_picks.pts) AS pts
           FROM v_recap_picks
          GROUP BY v_recap_picks.season_id, v_recap_picks.owner_id, v_recap_picks.driver_id) g
     JOIN drivers d ON d.id = g.driver_id
  ORDER BY g.season_id, g.owner_id, g.picks DESC, g.pts DESC, d.name;

CREATE TRIGGER announcement_inbox AFTER INSERT ON public.announcements FOR EACH ROW EXECUTE FUNCTION trg_announcement_inbox();

CREATE TRIGGER audit_driver_replacements AFTER INSERT OR DELETE OR UPDATE ON public.driver_replacements FOR EACH ROW EXECUTE FUNCTION audit_row();

CREATE TRIGGER audit_payments AFTER INSERT OR DELETE OR UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION audit_row();

CREATE TRIGGER audit_picks AFTER INSERT OR DELETE OR UPDATE ON public.picks FOR EACH ROW EXECUTE FUNCTION audit_row();

CREATE TRIGGER audit_races AFTER INSERT OR DELETE OR UPDATE ON public.races FOR EACH ROW EXECUTE FUNCTION audit_row();

CREATE TRIGGER audit_results AFTER INSERT OR DELETE OR UPDATE ON public.results FOR EACH ROW EXECUTE FUNCTION audit_row();

CREATE TRIGGER audit_season_adjustments AFTER INSERT OR DELETE OR UPDATE ON public.season_adjustments FOR EACH ROW EXECUTE FUNCTION audit_row();

CREATE TRIGGER audit_season_owners AFTER INSERT OR DELETE OR UPDATE ON public.season_owners FOR EACH ROW EXECUTE FUNCTION audit_row();

CREATE TRIGGER audit_season_scoring AFTER INSERT OR DELETE OR UPDATE ON public.season_scoring FOR EACH ROW EXECUTE FUNCTION audit_row();

CREATE TRIGGER audit_seasons AFTER INSERT OR DELETE OR UPDATE ON public.seasons FOR EACH ROW EXECUTE FUNCTION audit_row();

CREATE TRIGGER audit_sheet_rows AFTER INSERT OR DELETE OR UPDATE ON public.sheet_rows FOR EACH ROW EXECUTE FUNCTION audit_row();

CREATE TRIGGER guard_principal BEFORE DELETE OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION trg_guard_principal();

CREATE TRIGGER member_default_group BEFORE INSERT ON public.league_members FOR EACH ROW EXECUTE FUNCTION trg_member_default_group();

CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user();

CREATE TRIGGER picks_guard_trg BEFORE INSERT ON public.picks FOR EACH ROW EXECUTE FUNCTION picks_guard();

CREATE TRIGGER profile_default_league AFTER INSERT OR UPDATE OF approved ON public.profiles FOR EACH ROW EXECUTE FUNCTION trg_profile_default_league();

CREATE TRIGGER profile_new_account AFTER INSERT ON public.profiles FOR EACH ROW WHEN ((NOT new.is_placeholder)) EXECUTE FUNCTION trg_profile_new_account();

CREATE TRIGGER results_inbox AFTER UPDATE OF status ON public.races FOR EACH ROW EXECUTE FUNCTION trg_results_inbox();

CREATE TRIGGER season_owner_next AFTER INSERT OR UPDATE OF next_status ON public.season_owners FOR EACH ROW EXECUTE FUNCTION trg_season_owner_next();

CREATE TRIGGER seasons_pull_owners AFTER INSERT ON public.seasons FOR EACH ROW EXECUTE FUNCTION trg_season_pull_owners();

CREATE TRIGGER seasons_seed_scoring AFTER INSERT ON public.seasons FOR EACH ROW EXECUTE FUNCTION seed_season_scoring();

alter table public.announcements enable row level security;

alter table public.app_meta enable row level security;

alter table public.app_notices enable row level security;

alter table public.audit_log enable row level security;

alter table public.automation_requests enable row level security;

alter table public.driver_replacements enable row level security;

alter table public.drivers enable row level security;

alter table public.fia_standings enable row level security;

alter table public.inbox enable row level security;

alter table public.invites enable row level security;

alter table public.league_members enable row level security;

alter table public.leagues enable row level security;

alter table public.notif_config enable row level security;

alter table public.notification_queue enable row level security;

alter table public.payments enable row level security;

alter table public.picks enable row level security;

alter table public.privilege_groups enable row level security;

alter table public.profiles enable row level security;

alter table public.push_subscriptions enable row level security;

alter table public.race_entries enable row level security;

alter table public.races enable row level security;

alter table public.recap_cache enable row level security;

alter table public.results enable row level security;

alter table public.season_adjustments enable row level security;

alter table public.season_owners enable row level security;

alter table public.season_scoring enable row level security;

alter table public.seasons enable row level security;

alter table public.sheet_rows enable row level security;

alter table public.sprint_picks enable row level security;

alter table public.user_flags enable row level security;

create policy read_announcements on public.announcements as permissive for select to authenticated using ((league_id IN ( SELECT my_view_leagues('settings'::text) AS my_perm_leagues)));

create policy members_only on public.app_meta as restrictive for all to authenticated using (( SELECT is_member() AS is_member)) with check (( SELECT is_member() AS is_member));

create policy read_app_meta on public.app_meta as permissive for select to authenticated using (true);

create policy read_notices on public.app_notices as permissive for select to authenticated using ((has_view_perm('settings'::text) OR has_view_perm('schedule'::text)));

create policy write_notices on public.app_notices as permissive for update to authenticated using ((has_perm('settings'::text) OR has_perm('schedule'::text))) with check ((has_perm('settings'::text) OR has_perm('schedule'::text)));

create policy members_only on public.audit_log as restrictive for all to authenticated using (( SELECT is_member() AS is_member)) with check (( SELECT is_member() AS is_member));

create policy read_audit on public.audit_log as permissive for select to authenticated using (has_view_perm('settings'::text));

create policy members_only on public.driver_replacements as restrictive for all to authenticated using (( SELECT is_member() AS is_member)) with check (( SELECT is_member() AS is_member));

create policy read_driver_replacements on public.driver_replacements as permissive for select to authenticated using ((season_id IN ( SELECT seasons.id
   FROM seasons)));

create policy write_replacements_del on public.driver_replacements as permissive for delete to authenticated using ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('sheets'::text) AS my_perm_leagues)))));

create policy write_replacements_ins on public.driver_replacements as permissive for insert to authenticated with check ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('sheets'::text) AS my_perm_leagues)))));

create policy write_replacements_upd on public.driver_replacements as permissive for update to authenticated using ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('sheets'::text) AS my_perm_leagues))))) with check ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('sheets'::text) AS my_perm_leagues)))));

create policy members_only on public.drivers as restrictive for all to authenticated using (( SELECT is_member() AS is_member)) with check (( SELECT is_member() AS is_member));

create policy read_drivers on public.drivers as permissive for select to authenticated using (true);

create policy write_drivers_del on public.drivers as permissive for delete to authenticated using (has_perm('schedule'::text));

create policy write_drivers_ins on public.drivers as permissive for insert to authenticated with check (has_perm('schedule'::text));

create policy write_drivers_upd on public.drivers as permissive for update to authenticated using (has_perm('schedule'::text)) with check (has_perm('schedule'::text));

create policy members_only on public.fia_standings as restrictive for all to authenticated using (( SELECT is_member() AS is_member)) with check (( SELECT is_member() AS is_member));

create policy read_fia_standings on public.fia_standings as permissive for select to authenticated using ((season_id IN ( SELECT seasons.id
   FROM seasons)));

create policy write_fia_standings_del on public.fia_standings as permissive for delete to authenticated using ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('results'::text) AS my_perm_leagues)))));

create policy write_fia_standings_ins on public.fia_standings as permissive for insert to authenticated with check ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('results'::text) AS my_perm_leagues)))));

create policy write_fia_standings_upd on public.fia_standings as permissive for update to authenticated using ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('results'::text) AS my_perm_leagues))))) with check ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('results'::text) AS my_perm_leagues)))));

create policy own_inbox on public.inbox as permissive for select to authenticated using ((owner_id = ( SELECT auth.uid() AS uid)));

create policy invites_del on public.invites as permissive for delete to authenticated using ((has_perm('owners'::text) OR (league_id IN ( SELECT my_perm_leagues('owners'::text) AS my_perm_leagues))));

create policy invites_ins on public.invites as permissive for insert to authenticated with check ((has_perm('owners'::text) OR (league_id IN ( SELECT my_perm_leagues('owners'::text) AS my_perm_leagues))));

create policy invites_select on public.invites as permissive for select to authenticated using ((has_view_perm('owners'::text) OR (league_id IN ( SELECT my_view_leagues('owners'::text) AS my_view_leagues))));

create policy invites_upd on public.invites as permissive for update to authenticated using ((has_perm('owners'::text) OR (league_id IN ( SELECT my_perm_leagues('owners'::text) AS my_perm_leagues)))) with check ((has_perm('owners'::text) OR (league_id IN ( SELECT my_perm_leagues('owners'::text) AS my_perm_leagues))));

create policy read_league_members on public.league_members as permissive for select to authenticated using ((( SELECT is_principal() AS is_principal) OR (user_id = ( SELECT auth.uid() AS uid)) OR (league_id IN ( SELECT my_admin_league_ids() AS my_admin_league_ids))));

create policy read_leagues on public.leagues as permissive for select to authenticated using ((( SELECT is_principal() AS is_principal) OR (id IN ( SELECT my_league_ids() AS my_league_ids))));

create policy read_queue on public.notification_queue as permissive for select to authenticated using (has_view_perm('settings'::text));

create policy members_only on public.payments as restrictive for all to authenticated using (( SELECT is_member() AS is_member)) with check (( SELECT is_member() AS is_member));

create policy read_payments on public.payments as permissive for select to authenticated using (((owner_id = ( SELECT auth.uid() AS uid)) OR (season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_view_leagues('payments'::text) AS my_perm_leagues))))));

create policy write_payments_del on public.payments as permissive for delete to authenticated using ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('payments'::text) AS my_perm_leagues)))));

create policy write_payments_ins on public.payments as permissive for insert to authenticated with check ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('payments'::text) AS my_perm_leagues)))));

create policy write_payments_upd on public.payments as permissive for update to authenticated using ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('payments'::text) AS my_perm_leagues))))) with check ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('payments'::text) AS my_perm_leagues)))));

create policy members_only on public.picks as restrictive for all to authenticated using (( SELECT is_member() AS is_member)) with check (( SELECT is_member() AS is_member));

create policy read_picks on public.picks as permissive for select to authenticated using (((owner_id = ( SELECT auth.uid() AS uid)) OR (race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_view_leagues('picks'::text) AS my_perm_leagues)))) OR (EXISTS ( SELECT 1
   FROM races r
  WHERE ((r.id = picks.race_id) AND (r.pick_deadline <= now()))))));

create policy write_picks_del on public.picks as permissive for delete to authenticated using ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('picks'::text) AS my_perm_leagues)))));

create policy write_picks_ins on public.picks as permissive for insert to authenticated with check ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('picks'::text) AS my_perm_leagues)))));

create policy write_picks_upd on public.picks as permissive for update to authenticated using ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('picks'::text) AS my_perm_leagues))))) with check ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('picks'::text) AS my_perm_leagues)))));

create policy read_groups on public.privilege_groups as permissive for select to authenticated using (true);

create policy members_only on public.profiles as restrictive for all to authenticated using ((( SELECT is_member() AS is_member) OR (user_id = ( SELECT auth.uid() AS uid)))) with check ((( SELECT is_member() AS is_member) OR (user_id = ( SELECT auth.uid() AS uid))));

create policy read_profiles on public.profiles as permissive for select to authenticated using (true);

create policy update_own_profile on public.profiles as permissive for update to authenticated using ((user_id = ( SELECT auth.uid() AS uid))) with check ((user_id = ( SELECT auth.uid() AS uid)));

create policy members_only on public.race_entries as restrictive for all to authenticated using (( SELECT is_member() AS is_member)) with check (( SELECT is_member() AS is_member));

create policy read_race_entries on public.race_entries as permissive for select to authenticated using ((race_id IN ( SELECT races.id
   FROM races)));

create policy write_race_entries_del on public.race_entries as permissive for delete to authenticated using ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('schedule'::text) AS my_perm_leagues)))));

create policy write_race_entries_ins on public.race_entries as permissive for insert to authenticated with check ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('schedule'::text) AS my_perm_leagues)))));

create policy write_race_entries_upd on public.race_entries as permissive for update to authenticated using ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('schedule'::text) AS my_perm_leagues))))) with check ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('schedule'::text) AS my_perm_leagues)))));

create policy members_only on public.races as restrictive for all to authenticated using (( SELECT is_member() AS is_member)) with check (( SELECT is_member() AS is_member));

create policy read_races on public.races as permissive for select to authenticated using ((season_id IN ( SELECT seasons.id
   FROM seasons)));

create policy write_races_del on public.races as permissive for delete to authenticated using ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('schedule'::text) AS my_perm_leagues)))));

create policy write_races_ins on public.races as permissive for insert to authenticated with check ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('schedule'::text) AS my_perm_leagues)))));

create policy write_races_upd on public.races as permissive for update to authenticated using ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('schedule'::text) AS my_perm_leagues))))) with check ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('schedule'::text) AS my_perm_leagues)))));

create policy members_only on public.results as restrictive for all to authenticated using (( SELECT is_member() AS is_member)) with check (( SELECT is_member() AS is_member));

create policy read_results on public.results as permissive for select to authenticated using ((race_id IN ( SELECT races.id
   FROM races)));

create policy write_results_del on public.results as permissive for delete to authenticated using ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('results'::text) AS my_perm_leagues)))));

create policy write_results_ins on public.results as permissive for insert to authenticated with check ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('results'::text) AS my_perm_leagues)))));

create policy write_results_upd on public.results as permissive for update to authenticated using ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('results'::text) AS my_perm_leagues))))) with check ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('results'::text) AS my_perm_leagues)))));

create policy members_only on public.season_adjustments as restrictive for all to authenticated using (( SELECT is_member() AS is_member)) with check (( SELECT is_member() AS is_member));

create policy read_season_adjustments on public.season_adjustments as permissive for select to authenticated using ((season_id IN ( SELECT seasons.id
   FROM seasons)));

create policy write_adjustments_del on public.season_adjustments as permissive for delete to authenticated using ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('payments'::text) AS my_perm_leagues)))));

create policy write_adjustments_ins on public.season_adjustments as permissive for insert to authenticated with check ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('payments'::text) AS my_perm_leagues)))));

create policy write_adjustments_upd on public.season_adjustments as permissive for update to authenticated using ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('payments'::text) AS my_perm_leagues))))) with check ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('payments'::text) AS my_perm_leagues)))));

create policy members_only on public.season_owners as restrictive for all to authenticated using (( SELECT is_member() AS is_member)) with check (( SELECT is_member() AS is_member));

create policy read_season_owners on public.season_owners as permissive for select to authenticated using ((season_id IN ( SELECT seasons.id
   FROM seasons)));

create policy write_season_owners_del on public.season_owners as permissive for delete to authenticated using ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('owners'::text) AS my_perm_leagues)))));

create policy write_season_owners_ins on public.season_owners as permissive for insert to authenticated with check ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('owners'::text) AS my_perm_leagues)))));

create policy write_season_owners_upd on public.season_owners as permissive for update to authenticated using ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('owners'::text) AS my_perm_leagues))))) with check ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('owners'::text) AS my_perm_leagues)))));

create policy members_only on public.season_scoring as restrictive for all to authenticated using (( SELECT is_member() AS is_member)) with check (( SELECT is_member() AS is_member));

create policy read_season_scoring on public.season_scoring as permissive for select to authenticated using ((season_id IN ( SELECT seasons.id
   FROM seasons)));

create policy write_season_scoring_del on public.season_scoring as permissive for delete to authenticated using ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('settings'::text) AS my_perm_leagues)))));

create policy write_season_scoring_ins on public.season_scoring as permissive for insert to authenticated with check ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('settings'::text) AS my_perm_leagues)))));

create policy write_season_scoring_upd on public.season_scoring as permissive for update to authenticated using ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('settings'::text) AS my_perm_leagues))))) with check ((season_id IN ( SELECT s.id
   FROM seasons s
  WHERE (s.league_id IN ( SELECT my_perm_leagues('settings'::text) AS my_perm_leagues)))));

create policy members_only on public.seasons as restrictive for all to authenticated using (( SELECT is_member() AS is_member)) with check (( SELECT is_member() AS is_member));

create policy read_seasons on public.seasons as permissive for select to authenticated using ((( SELECT is_principal() AS is_principal) OR (league_id IN ( SELECT my_league_ids() AS my_league_ids))));

create policy write_seasons_del on public.seasons as permissive for delete to authenticated using ((league_id IN ( SELECT my_perm_leagues('settings'::text) AS my_perm_leagues)));

create policy write_seasons_ins on public.seasons as permissive for insert to authenticated with check ((league_id IN ( SELECT my_perm_leagues('settings'::text) AS my_perm_leagues)));

create policy write_seasons_upd on public.seasons as permissive for update to authenticated using ((league_id IN ( SELECT my_perm_leagues('settings'::text) AS my_perm_leagues))) with check ((league_id IN ( SELECT my_perm_leagues('settings'::text) AS my_perm_leagues)));

create policy members_only on public.sheet_rows as restrictive for all to authenticated using (( SELECT is_member() AS is_member)) with check (( SELECT is_member() AS is_member));

create policy read_sheet_rows on public.sheet_rows as permissive for select to authenticated using (((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_view_leagues('sheets'::text) AS my_perm_leagues)))) OR (EXISTS ( SELECT 1
   FROM races r
  WHERE ((r.id = sheet_rows.race_id) AND r.sheet_published)))));

create policy write_sheet_rows_del on public.sheet_rows as permissive for delete to authenticated using ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('sheets'::text) AS my_perm_leagues)))));

create policy write_sheet_rows_ins on public.sheet_rows as permissive for insert to authenticated with check ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('sheets'::text) AS my_perm_leagues)))));

create policy write_sheet_rows_upd on public.sheet_rows as permissive for update to authenticated using ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('sheets'::text) AS my_perm_leagues))))) with check ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('sheets'::text) AS my_perm_leagues)))));

create policy read_sprint_picks on public.sprint_picks as permissive for select to authenticated using (((owner_id = ( SELECT auth.uid() AS uid)) OR (race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_view_leagues('picks'::text) AS my_perm_leagues)))) OR (EXISTS ( SELECT 1
   FROM races r
  WHERE ((r.id = sprint_picks.race_id) AND (r.pick_deadline <= now()))))));

create policy write_sprint_picks_del on public.sprint_picks as permissive for delete to authenticated using ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('picks'::text) AS my_perm_leagues)))));

create policy write_sprint_picks_ins on public.sprint_picks as permissive for insert to authenticated with check ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('picks'::text) AS my_perm_leagues)))));

create policy write_sprint_picks_upd on public.sprint_picks as permissive for update to authenticated using ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('picks'::text) AS my_perm_leagues))))) with check ((race_id IN ( SELECT ra.id
   FROM (races ra
     JOIN seasons s ON ((s.id = ra.season_id)))
  WHERE (s.league_id IN ( SELECT my_perm_leagues('picks'::text) AS my_perm_leagues)))));

create policy own_flags on public.user_flags as permissive for all to authenticated using ((owner_id = ( SELECT auth.uid() AS uid))) with check ((owner_id = ( SELECT auth.uid() AS uid)));

revoke all on table public.announcements from anon, authenticated;

revoke all on sequence public.announcements_id_seq from anon, authenticated;

revoke all on table public.app_meta from anon, authenticated;

revoke all on table public.app_notices from anon, authenticated;

revoke all on sequence public.app_notices_id_seq from anon, authenticated;

revoke all on table public.audit_log from anon, authenticated;

revoke all on sequence public.audit_log_id_seq from anon, authenticated;

revoke all on table public.automation_requests from anon, authenticated;

revoke all on sequence public.automation_requests_id_seq from anon, authenticated;

revoke all on table public.driver_replacements from anon, authenticated;

revoke all on sequence public.driver_replacements_id_seq from anon, authenticated;

revoke all on table public.drivers from anon, authenticated;

revoke all on sequence public.drivers_id_seq from anon, authenticated;

revoke all on table public.fia_standings from anon, authenticated;

revoke all on table public.inbox from anon, authenticated;

revoke all on sequence public.inbox_id_seq from anon, authenticated;

revoke all on table public.invites from anon, authenticated;

revoke all on table public.league_members from anon, authenticated;

revoke all on table public.leagues from anon, authenticated;

revoke all on sequence public.leagues_id_seq from anon, authenticated;

revoke all on table public.notif_config from anon, authenticated;

revoke all on table public.notification_queue from anon, authenticated;

revoke all on sequence public.notification_queue_id_seq from anon, authenticated;

revoke all on table public.payments from anon, authenticated;

revoke all on sequence public.payments_id_seq from anon, authenticated;

revoke all on table public.picks from anon, authenticated;

revoke all on table public.privilege_groups from anon, authenticated;

revoke all on sequence public.privilege_groups_id_seq from anon, authenticated;

revoke all on table public.profiles from anon, authenticated;

revoke all on table public.push_subscriptions from anon, authenticated;

revoke all on sequence public.push_subscriptions_id_seq from anon, authenticated;

revoke all on table public.race_entries from anon, authenticated;

revoke all on table public.races from anon, authenticated;

revoke all on sequence public.races_id_seq from anon, authenticated;

revoke all on table public.recap_cache from anon, authenticated;

revoke all on table public.results from anon, authenticated;

revoke all on table public.season_adjustments from anon, authenticated;

revoke all on sequence public.season_adjustments_id_seq from anon, authenticated;

revoke all on table public.season_owners from anon, authenticated;

revoke all on table public.season_scoring from anon, authenticated;

revoke all on table public.seasons from anon, authenticated;

revoke all on sequence public.seasons_id_seq from anon, authenticated;

revoke all on table public.sheet_rows from anon, authenticated;

revoke all on table public.sprint_picks from anon, authenticated;

revoke all on table public.user_flags from anon, authenticated;

revoke all on table public.v_my_balance from anon, authenticated;

revoke all on table public.v_owner_race_points from anon, authenticated;

revoke all on table public.v_owner_season_totals from anon, authenticated;

revoke all on table public.v_owner_session_points from anon, authenticated;

revoke all on table public.v_pick_status from anon, authenticated;

revoke all on table public.v_pot_check from anon, authenticated;

revoke all on table public.v_recap_best_pick from anon, authenticated;

revoke all on table public.v_recap_best_single from anon, authenticated;

revoke all on table public.v_recap_drivers from anon, authenticated;

revoke all on table public.v_recap_fav_pick from anon, authenticated;

revoke all on table public.v_recap_picks from anon, authenticated;

revoke all on table public.v_recap_top_driver from anon, authenticated;

revoke all on table public.v_session_scores from anon, authenticated;

revoke all on table public.v_sprint_pick_eff from anon, authenticated;

grant select, usage on sequence public.announcements_id_seq to service_role;

grant maintain, references, trigger, truncate on table public.announcements to anon;

grant maintain, references, select, trigger, truncate on table public.announcements to authenticated;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.announcements to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.app_meta to authenticated;

grant maintain, references, trigger, truncate on table public.app_meta to service_role;

grant select, usage on sequence public.app_notices_id_seq to service_role;

grant maintain, references, trigger, truncate on table public.app_notices to anon;

grant maintain, references, trigger, truncate on table public.app_notices to authenticated;

grant maintain, references, trigger, truncate on table public.app_notices to service_role;

grant usage on sequence public.audit_log_id_seq to authenticated;

grant select, usage on sequence public.audit_log_id_seq to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.audit_log to authenticated;

grant maintain, references, trigger, truncate on table public.audit_log to service_role;

grant select, usage on sequence public.automation_requests_id_seq to service_role;

grant maintain, references, trigger, truncate on table public.automation_requests to anon;

grant maintain, references, trigger, truncate on table public.automation_requests to authenticated;

grant maintain, references, trigger, truncate on table public.automation_requests to service_role;

grant usage on sequence public.driver_replacements_id_seq to authenticated;

grant select, usage on sequence public.driver_replacements_id_seq to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.driver_replacements to authenticated;

grant maintain, references, trigger, truncate on table public.driver_replacements to service_role;

grant usage on sequence public.drivers_id_seq to authenticated;

grant select, usage on sequence public.drivers_id_seq to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.drivers to authenticated;

grant maintain, references, trigger, truncate on table public.drivers to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.fia_standings to authenticated;

grant maintain, references, trigger, truncate on table public.fia_standings to service_role;

grant select, usage on sequence public.inbox_id_seq to service_role;

grant maintain, references, trigger, truncate on table public.inbox to anon;

grant maintain, references, select, trigger, truncate on table public.inbox to authenticated;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.inbox to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.invites to authenticated;

grant maintain, references, trigger, truncate on table public.invites to service_role;

grant maintain, references, trigger, truncate on table public.league_members to anon;

grant maintain, references, select, trigger, truncate on table public.league_members to authenticated;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.league_members to service_role;

grant select, usage on sequence public.leagues_id_seq to service_role;

grant maintain, references, trigger, truncate on table public.leagues to anon;

grant maintain, references, select, trigger, truncate on table public.leagues to authenticated;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.leagues to service_role;

grant maintain, references, trigger, truncate on table public.notif_config to anon;

grant maintain, references, trigger, truncate on table public.notif_config to authenticated;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.notif_config to service_role;

grant select, usage on sequence public.notification_queue_id_seq to service_role;

grant maintain, references, trigger, truncate on table public.notification_queue to anon;

grant maintain, references, trigger, truncate on table public.notification_queue to authenticated;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.notification_queue to service_role;

grant usage on sequence public.payments_id_seq to authenticated;

grant select, usage on sequence public.payments_id_seq to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.payments to authenticated;

grant maintain, references, trigger, truncate on table public.payments to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.picks to authenticated;

grant maintain, references, trigger, truncate on table public.picks to service_role;

grant maintain, references, trigger, truncate on table public.privilege_groups to anon;

grant maintain, references, select, trigger, truncate on table public.privilege_groups to authenticated;

grant maintain, references, trigger, truncate on table public.privilege_groups to service_role;

grant maintain, references, select, trigger, truncate on table public.profiles to authenticated;

grant maintain, references, trigger, truncate on table public.profiles to service_role;

grant select, usage on sequence public.push_subscriptions_id_seq to service_role;

grant maintain, references, trigger, truncate on table public.push_subscriptions to anon;

grant maintain, references, trigger, truncate on table public.push_subscriptions to authenticated;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.push_subscriptions to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.race_entries to authenticated;

grant maintain, references, trigger, truncate on table public.race_entries to service_role;

grant usage on sequence public.races_id_seq to authenticated;

grant select, usage on sequence public.races_id_seq to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.races to authenticated;

grant maintain, references, trigger, truncate on table public.races to service_role;

grant maintain, references, trigger, truncate on table public.recap_cache to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.results to authenticated;

grant maintain, references, trigger, truncate on table public.results to service_role;

grant usage on sequence public.season_adjustments_id_seq to authenticated;

grant select, usage on sequence public.season_adjustments_id_seq to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.season_adjustments to authenticated;

grant maintain, references, trigger, truncate on table public.season_adjustments to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.season_owners to authenticated;

grant maintain, references, trigger, truncate on table public.season_owners to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.season_scoring to authenticated;

grant maintain, references, trigger, truncate on table public.season_scoring to service_role;

grant usage on sequence public.seasons_id_seq to authenticated;

grant select, usage on sequence public.seasons_id_seq to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.seasons to authenticated;

grant maintain, references, trigger, truncate on table public.seasons to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.sheet_rows to authenticated;

grant maintain, references, trigger, truncate on table public.sheet_rows to service_role;

grant maintain, references, trigger, truncate on table public.sprint_picks to anon;

grant maintain, references, select, trigger, truncate on table public.sprint_picks to authenticated;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.sprint_picks to service_role;

grant maintain, references, trigger, truncate on table public.user_flags to anon;

grant insert, maintain, references, select, trigger, truncate, update on table public.user_flags to authenticated;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.user_flags to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.v_my_balance to authenticated;

grant maintain, references, trigger, truncate on table public.v_my_balance to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.v_owner_race_points to authenticated;

grant maintain, references, select, trigger, truncate on table public.v_owner_race_points to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.v_owner_season_totals to authenticated;

grant maintain, references, trigger, truncate on table public.v_owner_season_totals to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.v_owner_session_points to authenticated;

grant maintain, references, select, trigger, truncate on table public.v_owner_session_points to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.v_pick_status to authenticated;

grant maintain, references, trigger, truncate on table public.v_pick_status to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.v_pot_check to authenticated;

grant maintain, references, trigger, truncate on table public.v_pot_check to service_role;

grant maintain, references, trigger, truncate on table public.v_recap_best_pick to anon;

grant maintain, references, select, trigger, truncate on table public.v_recap_best_pick to authenticated;

grant maintain, references, select, trigger, truncate on table public.v_recap_best_pick to service_role;

grant maintain, references, trigger, truncate on table public.v_recap_best_single to anon;

grant maintain, references, select, trigger, truncate on table public.v_recap_best_single to authenticated;

grant maintain, references, select, trigger, truncate on table public.v_recap_best_single to service_role;

grant maintain, references, trigger, truncate on table public.v_recap_drivers to anon;

grant maintain, references, select, trigger, truncate on table public.v_recap_drivers to authenticated;

grant maintain, references, select, trigger, truncate on table public.v_recap_drivers to service_role;

grant maintain, references, trigger, truncate on table public.v_recap_fav_pick to anon;

grant maintain, references, select, trigger, truncate on table public.v_recap_fav_pick to authenticated;

grant maintain, references, select, trigger, truncate on table public.v_recap_fav_pick to service_role;

grant maintain, references, trigger, truncate on table public.v_recap_picks to anon;

grant maintain, references, select, trigger, truncate on table public.v_recap_picks to authenticated;

grant maintain, references, select, trigger, truncate on table public.v_recap_picks to service_role;

grant maintain, references, trigger, truncate on table public.v_recap_top_driver to anon;

grant maintain, references, select, trigger, truncate on table public.v_recap_top_driver to authenticated;

grant maintain, references, select, trigger, truncate on table public.v_recap_top_driver to service_role;

grant delete, insert, maintain, references, select, trigger, truncate, update on table public.v_session_scores to authenticated;

grant maintain, references, trigger, truncate on table public.v_session_scores to service_role;

grant maintain, references, trigger, truncate on table public.v_sprint_pick_eff to anon;

grant maintain, references, select, trigger, truncate on table public.v_sprint_pick_eff to authenticated;

grant maintain, references, select, trigger, truncate on table public.v_sprint_pick_eff to service_role;

grant update (display_name) on public.profiles to authenticated;

grant update (notify_email) on public.profiles to authenticated;

grant update (notify_push) on public.profiles to authenticated;

grant update (notify_results) on public.profiles to authenticated;

grant update (remind_hours) on public.profiles to authenticated;

grant update (spoiler_guard) on public.profiles to authenticated;

grant update (timezone) on public.profiles to authenticated;

revoke all on function public.add_league_member(p_league integer, p_user uuid, p_role text) from public, anon, authenticated, service_role;
grant execute on function public.add_league_member(p_league integer, p_user uuid, p_role text) to authenticated;

revoke all on function public.admin_set_picks(p_race_id integer, p_owner uuid, p_rows integer[]) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_picks(p_race_id integer, p_owner uuid, p_rows integer[]) to authenticated;
grant execute on function public.admin_set_picks(p_race_id integer, p_owner uuid, p_rows integer[]) to service_role;

revoke all on function public.admin_set_sprint_pick(p_race_id integer, p_owner uuid, p_row_rank integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_sprint_pick(p_race_id integer, p_owner uuid, p_row_rank integer) to authenticated;

revoke all on function public.admin_user_directory() from public, anon, authenticated, service_role;
grant execute on function public.admin_user_directory() to authenticated;

revoke all on function public.apply_member_group(p_league integer, p_user uuid) from public, anon, authenticated, service_role;

revoke all on function public.apply_profile_group(p_user uuid) from public, anon, authenticated, service_role;

revoke all on function public.audit_row() from public, anon, authenticated, service_role;
grant execute on function public.audit_row() to service_role;

revoke all on function public.auto_ingest_results(p_race_id integer, p_body jsonb) from public, anon, authenticated, service_role;
grant execute on function public.auto_ingest_results(p_race_id integer, p_body jsonb) to service_role;

revoke all on function public.auto_ingest_sprint(p_race_id integer, p_body jsonb) from public, anon, authenticated, service_role;

revoke all on function public.auto_ingest_standings(p_season_id integer, p_round integer, p_body jsonb) from public, anon, authenticated, service_role;
grant execute on function public.auto_ingest_standings(p_season_id integer, p_round integer, p_body jsonb) to service_role;

revoke all on function public.auto_log(p_op text, p_data jsonb) from public, anon, authenticated, service_role;
grant execute on function public.auto_log(p_op text, p_data jsonb) to service_role;

revoke all on function public.auto_meta(p_key text, p_val text) from public, anon, authenticated, service_role;

revoke all on function public.auto_request(p_kind text, p_url text, p_season integer, p_race integer, p_round integer, p_year integer) from public, anon, authenticated, service_role;
grant execute on function public.auto_request(p_kind text, p_url text, p_season integer, p_race integer, p_round integer, p_year integer) to service_role;

revoke all on function public.automation_tick() from public, anon, authenticated, service_role;
grant execute on function public.automation_tick() to service_role;

revoke all on function public.autopilot_status() from public, anon, authenticated, service_role;
grant execute on function public.autopilot_status() to authenticated;

revoke all on function public.build_sheet(p_race_id integer, p_forced jsonb, p_replace boolean) from public, anon, authenticated, service_role;
grant execute on function public.build_sheet(p_race_id integer, p_forced jsonb, p_replace boolean) to service_role;

revoke all on function public.cancel_invite(p_email text) from public, anon, authenticated, service_role;
grant execute on function public.cancel_invite(p_email text) to authenticated;
grant execute on function public.cancel_invite(p_email text) to service_role;

revoke all on function public.cancel_race(p_race_id integer) from public, anon, authenticated, service_role;
grant execute on function public.cancel_race(p_race_id integer) to authenticated;
grant execute on function public.cancel_race(p_race_id integer) to service_role;

revoke all on function public.cancel_race_refund(p_race_id integer) from public, anon, authenticated, service_role;
grant execute on function public.cancel_race_refund(p_race_id integer) to authenticated;
grant execute on function public.cancel_race_refund(p_race_id integer) to service_role;

revoke all on function public.cancel_season(p_season_id integer) from public, anon, authenticated, service_role;
grant execute on function public.cancel_season(p_season_id integer) to authenticated;
grant execute on function public.cancel_season(p_season_id integer) to service_role;

revoke all on function public.carry_over_picks(p_race_id integer) from public, anon, authenticated, service_role;
grant execute on function public.carry_over_picks(p_race_id integer) to authenticated;
grant execute on function public.carry_over_picks(p_race_id integer) to service_role;

revoke all on function public.create_league(p_name text, p_admin_email text) from public, anon, authenticated, service_role;
grant execute on function public.create_league(p_name text, p_admin_email text) to authenticated;

revoke all on function public.create_placeholder_owner(p_name text, p_season_id integer) from public, anon, authenticated, service_role;
grant execute on function public.create_placeholder_owner(p_name text, p_season_id integer) to authenticated;

revoke all on function public.create_practice_league(p_source_season integer) from public, anon, authenticated, service_role;
grant execute on function public.create_practice_league(p_source_season integer) to authenticated;

revoke all on function public.delete_all_placeholders() from public, anon, authenticated, service_role;
grant execute on function public.delete_all_placeholders() to authenticated;

revoke all on function public.delete_placeholder(p_placeholder uuid) from public, anon, authenticated, service_role;
grant execute on function public.delete_placeholder(p_placeholder uuid) to authenticated;

revoke all on function public.delete_practice_league(p_league integer) from public, anon, authenticated, service_role;
grant execute on function public.delete_practice_league(p_league integer) to authenticated;

revoke all on function public.delete_privilege_group(p_id integer) from public, anon, authenticated, service_role;
grant execute on function public.delete_privilege_group(p_id integer) to authenticated;

revoke all on function public.do_carry_over(p_race_id integer) from public, anon, authenticated, service_role;
grant execute on function public.do_carry_over(p_race_id integer) to service_role;

revoke all on function public.do_finalize(p_race_id integer) from public, anon, authenticated, service_role;
grant execute on function public.do_finalize(p_race_id integer) to service_role;

revoke all on function public.do_lock_race(p_race_id integer) from public, anon, authenticated, service_role;
grant execute on function public.do_lock_race(p_race_id integer) to service_role;

revoke all on function public.do_publish_sheet(p_race_id integer) from public, anon, authenticated, service_role;
grant execute on function public.do_publish_sheet(p_race_id integer) to service_role;

revoke all on function public.ensure_entries(p_race_id integer) from public, anon, authenticated, service_role;
grant execute on function public.ensure_entries(p_race_id integer) to authenticated;
grant execute on function public.ensure_entries(p_race_id integer) to service_role;

revoke all on function public.export_backup() from public, anon, authenticated, service_role;
grant execute on function public.export_backup() to authenticated;

revoke all on function public.finalize_race(p_race_id integer, p_acknowledge_reviews boolean) from public, anon, authenticated, service_role;
grant execute on function public.finalize_race(p_race_id integer, p_acknowledge_reviews boolean) to authenticated;
grant execute on function public.finalize_race(p_race_id integer, p_acknowledge_reviews boolean) to service_role;

revoke all on function public.generate_pots(p_season_id integer, p_min numeric, p_max numeric, p_step numeric) from public, anon, authenticated, service_role;
grant execute on function public.generate_pots(p_season_id integer, p_min numeric, p_max numeric, p_step numeric) to authenticated;
grant execute on function public.generate_pots(p_season_id integer, p_min numeric, p_max numeric, p_step numeric) to service_role;

revoke all on function public.generate_sheet(p_race_id integer, p_forced jsonb, p_replace boolean) from public, anon, authenticated, service_role;
grant execute on function public.generate_sheet(p_race_id integer, p_forced jsonb, p_replace boolean) to authenticated;
grant execute on function public.generate_sheet(p_race_id integer, p_forced jsonb, p_replace boolean) to service_role;

revoke all on function public.get_notify_admin() from public, anon, authenticated, service_role;
grant execute on function public.get_notify_admin() to authenticated;

revoke all on function public.get_recap(p_season integer, p_rebuild boolean) from public, anon, authenticated, service_role;
grant execute on function public.get_recap(p_season integer, p_rebuild boolean) to authenticated;

revoke all on function public.get_reminder_defaults() from public, anon, authenticated, service_role;
grant execute on function public.get_reminder_defaults() to authenticated;

revoke all on function public.get_vapid_public() from public, anon, authenticated, service_role;
grant execute on function public.get_vapid_public() to authenticated;

revoke all on function public.group_perm_array(p_perms jsonb) from public, anon, authenticated, service_role;
grant execute on function public.group_perm_array(p_perms jsonb) to public;

revoke all on function public.handle_new_user() from public, anon, authenticated, service_role;
grant execute on function public.handle_new_user() to authenticated;
grant execute on function public.handle_new_user() to service_role;

revoke all on function public.has_perm(p text) from public, anon, authenticated, service_role;
grant execute on function public.has_perm(p text) to authenticated;
grant execute on function public.has_perm(p text) to service_role;

revoke all on function public.has_perm_league(p text, lid integer) from public, anon, authenticated, service_role;
grant execute on function public.has_perm_league(p text, lid integer) to authenticated;
grant execute on function public.has_perm_league(p text, lid integer) to service_role;

revoke all on function public.has_perm_race(p text, rid integer) from public, anon, authenticated, service_role;
grant execute on function public.has_perm_race(p text, rid integer) to authenticated;
grant execute on function public.has_perm_race(p text, rid integer) to service_role;

revoke all on function public.has_perm_season(p text, sid integer) from public, anon, authenticated, service_role;
grant execute on function public.has_perm_season(p text, sid integer) to authenticated;
grant execute on function public.has_perm_season(p text, sid integer) to service_role;

revoke all on function public.has_view_perm(p text) from public, anon, authenticated, service_role;
grant execute on function public.has_view_perm(p text) to authenticated;
grant execute on function public.has_view_perm(p text) to public;

revoke all on function public.import_fia_standings(p_season_id integer, p_after_round integer, p_rows jsonb) from public, anon, authenticated, service_role;
grant execute on function public.import_fia_standings(p_season_id integer, p_after_round integer, p_rows jsonb) to authenticated;
grant execute on function public.import_fia_standings(p_season_id integer, p_after_round integer, p_rows jsonb) to service_role;

revoke all on function public.import_race_results(p_race_id integer, p_rows jsonb, p_session text) from public, anon, authenticated, service_role;
grant execute on function public.import_race_results(p_race_id integer, p_rows jsonb, p_session text) to authenticated;
grant execute on function public.import_race_results(p_race_id integer, p_rows jsonb, p_session text) to service_role;

revoke all on function public.inbox_add_all(p_kind text, p_title text, p_body text, p_url text, p_race integer, p_league integer) from public, anon, authenticated, service_role;
grant execute on function public.inbox_add_all(p_kind text, p_title text, p_body text, p_url text, p_race integer, p_league integer) to service_role;

revoke all on function public.invite_owner(p_email text, p_name text, p_season_id integer, p_league_id integer) from public, anon, authenticated, service_role;
grant execute on function public.invite_owner(p_email text, p_name text, p_season_id integer, p_league_id integer) to authenticated;

revoke all on function public.is_member() from public, anon, authenticated, service_role;
grant execute on function public.is_member() to authenticated;
grant execute on function public.is_member() to service_role;

revoke all on function public.is_principal() from public, anon, authenticated, service_role;
grant execute on function public.is_principal() to authenticated;
grant execute on function public.is_principal() to service_role;

revoke all on function public.is_service() from public, anon, authenticated, service_role;
grant execute on function public.is_service() to authenticated;
grant execute on function public.is_service() to service_role;

revoke all on function public.is_test_season(sid integer) from public, anon, authenticated, service_role;
grant execute on function public.is_test_season(sid integer) to authenticated;
grant execute on function public.is_test_season(sid integer) to service_role;

revoke all on function public.lock_due_races() from public, anon, authenticated, service_role;
grant execute on function public.lock_due_races() to authenticated;
grant execute on function public.lock_due_races() to service_role;

revoke all on function public.lock_race(p_race_id integer) from public, anon, authenticated, service_role;
grant execute on function public.lock_race(p_race_id integer) to authenticated;
grant execute on function public.lock_race(p_race_id integer) to service_role;

revoke all on function public.log_privilege(p_what text, p_detail jsonb) from public, anon, authenticated, service_role;

revoke all on function public.merge_placeholder(p_placeholder uuid, p_real uuid) from public, anon, authenticated, service_role;
grant execute on function public.merge_placeholder(p_placeholder uuid, p_real uuid) to authenticated;

revoke all on function public.my_admin_league_ids() from public, anon, authenticated, service_role;
grant execute on function public.my_admin_league_ids() to authenticated;
grant execute on function public.my_admin_league_ids() to service_role;

revoke all on function public.my_league_ids() from public, anon, authenticated, service_role;
grant execute on function public.my_league_ids() to authenticated;
grant execute on function public.my_league_ids() to service_role;

revoke all on function public.my_perm_leagues(p text) from public, anon, authenticated, service_role;
grant execute on function public.my_perm_leagues(p text) to authenticated;
grant execute on function public.my_perm_leagues(p text) to service_role;

revoke all on function public.my_view_leagues(p text) from public, anon, authenticated, service_role;
grant execute on function public.my_view_leagues(p text) to authenticated;
grant execute on function public.my_view_leagues(p text) to public;

revoke all on function public.next_season_of(p_season integer) from public, anon, authenticated, service_role;
grant execute on function public.next_season_of(p_season integer) to public;

revoke all on function public.normalize_status(position_text text, status_text text) from public, anon, authenticated, service_role;
grant execute on function public.normalize_status(position_text text, status_text text) to authenticated;
grant execute on function public.normalize_status(position_text text, status_text text) to service_role;

revoke all on function public.notify_admins(p_title text, p_body text, p_url text) from public, anon, authenticated, service_role;

revoke all on function public.notify_dispatch() from public, anon, authenticated, service_role;

revoke all on function public.nudge_unpicked(p_race_id integer) from public, anon, authenticated, service_role;
grant execute on function public.nudge_unpicked(p_race_id integer) to authenticated;

revoke all on function public.ordinal_text(n integer) from public, anon, authenticated, service_role;
grant execute on function public.ordinal_text(n integer) to public;

revoke all on function public.perms_cover(a text[], b text[]) from public, anon, authenticated, service_role;
grant execute on function public.perms_cover(a text[], b text[]) to public;

revoke all on function public.pick_counts(p_race_id integer) from public, anon, authenticated, service_role;
grant execute on function public.pick_counts(p_race_id integer) to authenticated;

revoke all on function public.picks_guard() from public, anon, authenticated, service_role;
grant execute on function public.picks_guard() to authenticated;
grant execute on function public.picks_guard() to service_role;

revoke all on function public.ping() from public, anon, authenticated, service_role;
grant execute on function public.ping() to anon;   -- the weekly keep-awake workflow calls it with the public key
grant execute on function public.ping() to authenticated;
grant execute on function public.ping() to service_role;

revoke all on function public.practice_step(p_season integer, p_whole_race boolean) from public, anon, authenticated, service_role;
grant execute on function public.practice_step(p_season integer, p_whole_race boolean) to authenticated;

revoke all on function public.publish_sheet(p_race_id integer) from public, anon, authenticated, service_role;
grant execute on function public.publish_sheet(p_race_id integer) to authenticated;
grant execute on function public.publish_sheet(p_race_id integer) to service_role;

revoke all on function public.queue_results_notice(p_race_id integer) from public, anon, authenticated, service_role;

revoke all on function public.reassign_owner_rows(p_from uuid, p_to uuid) from public, anon, authenticated, service_role;

revoke all on function public.recompute_group(p_group integer) from public, anon, authenticated, service_role;

revoke all on function public.redistribute_unscored(p_race_id integer) from public, anon, authenticated, service_role;
grant execute on function public.redistribute_unscored(p_race_id integer) to service_role;

revoke all on function public.reminders_core() from public, anon, authenticated, service_role;

revoke all on function public.remove_league_member(p_league integer, p_user uuid) from public, anon, authenticated, service_role;
grant execute on function public.remove_league_member(p_league integer, p_user uuid) to authenticated;

revoke all on function public.remove_push_subscription(p_endpoint text) from public, anon, authenticated, service_role;
grant execute on function public.remove_push_subscription(p_endpoint text) to authenticated;

revoke all on function public.rename_owner(p_user uuid, p_name text) from public, anon, authenticated, service_role;
grant execute on function public.rename_owner(p_user uuid, p_name text) to authenticated;
grant execute on function public.rename_owner(p_user uuid, p_name text) to service_role;

revoke all on function public.reopen_race(p_race_id integer) from public, anon, authenticated, service_role;
grant execute on function public.reopen_race(p_race_id integer) to authenticated;
grant execute on function public.reopen_race(p_race_id integer) to service_role;

revoke all on function public.replace_driver(p_race_id integer, p_out_code text, p_in_code text) from public, anon, authenticated, service_role;
grant execute on function public.replace_driver(p_race_id integer, p_out_code text, p_in_code text) to authenticated;
grant execute on function public.replace_driver(p_race_id integer, p_out_code text, p_in_code text) to service_role;

revoke all on function public.request_test_notification() from public, anon, authenticated, service_role;
grant execute on function public.request_test_notification() to authenticated;

revoke all on function public.restore_backup(p jsonb, p_confirm text) from public, anon, authenticated, service_role;
grant execute on function public.restore_backup(p jsonb, p_confirm text) to authenticated;

revoke all on function public.rls_auto_enable() from public, anon, authenticated, service_role;
grant execute on function public.rls_auto_enable() to authenticated;
grant execute on function public.rls_auto_enable() to service_role;

revoke all on function public.run_automation(p_season_id integer) from public, anon, authenticated, service_role;
grant execute on function public.run_automation(p_season_id integer) to service_role;

revoke all on function public.run_automation_now(p_season_id integer) from public, anon, authenticated, service_role;
grant execute on function public.run_automation_now(p_season_id integer) to authenticated;
grant execute on function public.run_automation_now(p_season_id integer) to service_role;

revoke all on function public.run_reminders_now() from public, anon, authenticated, service_role;
grant execute on function public.run_reminders_now() to authenticated;

revoke all on function public.save_privilege_group(p_id integer, p_name text, p_desc text, p_scope text, p_is_admin boolean, p_perms jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_privilege_group(p_id integer, p_name text, p_desc text, p_scope text, p_is_admin boolean, p_perms jsonb) to authenticated;

revoke all on function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_ua text) from public, anon, authenticated, service_role;
grant execute on function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_ua text) to authenticated;

revoke all on function public.season_available_purse(p_season_id integer) from public, anon, authenticated, service_role;
grant execute on function public.season_available_purse(p_season_id integer) to authenticated;
grant execute on function public.season_available_purse(p_season_id integer) to service_role;

revoke all on function public.season_carry_in(p_season integer, p_owner uuid) from public, anon, authenticated, service_role;
grant execute on function public.season_carry_in(p_season integer, p_owner uuid) to authenticated;

revoke all on function public.season_carry_out(p_season integer, p_owner uuid) from public, anon, authenticated, service_role;
grant execute on function public.season_carry_out(p_season integer, p_owner uuid) to authenticated;

revoke all on function public.seed_season_scoring() from public, anon, authenticated, service_role;
grant execute on function public.seed_season_scoring() to authenticated;
grant execute on function public.seed_season_scoring() to service_role;

revoke all on function public.send_announcement(p_title text, p_body text, p_league_id integer) from public, anon, authenticated, service_role;
grant execute on function public.send_announcement(p_title text, p_body text, p_league_id integer) to authenticated;

revoke all on function public.set_headshot_pattern(p text) from public, anon, authenticated, service_role;
grant execute on function public.set_headshot_pattern(p text) to authenticated;

revoke all on function public.set_league_reply_to(p_league integer, p_email text) from public, anon, authenticated, service_role;
grant execute on function public.set_league_reply_to(p_league integer, p_email text) to authenticated;

revoke all on function public.set_member_approved(p_user uuid, p_approved boolean, p_league integer) from public, anon, authenticated, service_role;
grant execute on function public.set_member_approved(p_user uuid, p_approved boolean, p_league integer) to authenticated;

revoke all on function public.set_member_perms(p_league integer, p_user uuid, p_role text, p_permissions text[]) from public, anon, authenticated, service_role;
grant execute on function public.set_member_perms(p_league integer, p_user uuid, p_role text, p_permissions text[]) to authenticated;

revoke all on function public.set_my_next_status(p_season_id integer, p_status text) from public, anon, authenticated, service_role;
grant execute on function public.set_my_next_status(p_season_id integer, p_status text) to authenticated;

revoke all on function public.set_next_status(p_season_id integer, p_owner uuid, p_status text) from public, anon, authenticated, service_role;
grant execute on function public.set_next_status(p_season_id integer, p_owner uuid, p_status text) to authenticated;

revoke all on function public.set_notify_settings(p_hours integer[], p_app_url text) from public, anon, authenticated, service_role;
grant execute on function public.set_notify_settings(p_hours integer[], p_app_url text) to authenticated;

revoke all on function public.set_permissions(p_user uuid, p_is_admin boolean, p_permissions text[]) from public, anon, authenticated, service_role;
grant execute on function public.set_permissions(p_user uuid, p_is_admin boolean, p_permissions text[]) to authenticated;
grant execute on function public.set_permissions(p_user uuid, p_is_admin boolean, p_permissions text[]) to service_role;

revoke all on function public.set_result(p_race_id integer, p_code text, p_status result_status, p_position integer, p_session text) from public, anon, authenticated, service_role;
grant execute on function public.set_result(p_race_id integer, p_code text, p_status result_status, p_position integer, p_session text) to authenticated;
grant execute on function public.set_result(p_race_id integer, p_code text, p_status result_status, p_position integer, p_session text) to service_role;

revoke all on function public.set_result_order(p_race_id integer, p_codes text[], p_session text) from public, anon, authenticated, service_role;
grant execute on function public.set_result_order(p_race_id integer, p_codes text[], p_session text) to authenticated;
grant execute on function public.set_result_order(p_race_id integer, p_codes text[], p_session text) to service_role;

revoke all on function public.set_sheet_order(p_race_id integer, p_driver_ids integer[]) from public, anon, authenticated, service_role;
grant execute on function public.set_sheet_order(p_race_id integer, p_driver_ids integer[]) to authenticated;
grant execute on function public.set_sheet_order(p_race_id integer, p_driver_ids integer[]) to service_role;

revoke all on function public.set_sprint_pick(p_race_id integer, p_row_rank integer) from public, anon, authenticated, service_role;
grant execute on function public.set_sprint_pick(p_race_id integer, p_row_rank integer) to authenticated;

revoke all on function public.set_user_group(p_user uuid, p_scope text, p_league integer, p_group integer) from public, anon, authenticated, service_role;
grant execute on function public.set_user_group(p_user uuid, p_scope text, p_league integer, p_group integer) to authenticated;

revoke all on function public.spread_pot(p_ids integer[], p_amount numeric) from public, anon, authenticated, service_role;
grant execute on function public.spread_pot(p_ids integer[], p_amount numeric) to service_role;

revoke all on function public.submit_picks(p_race_id integer, p_rows integer[]) from public, anon, authenticated, service_role;
grant execute on function public.submit_picks(p_race_id integer, p_rows integer[]) to authenticated;
grant execute on function public.submit_picks(p_race_id integer, p_rows integer[]) to service_role;

revoke all on function public.swap_grid_driver(p_season_id integer, p_out_code text, p_in_code text) from public, anon, authenticated, service_role;
grant execute on function public.swap_grid_driver(p_season_id integer, p_out_code text, p_in_code text) to authenticated;
grant execute on function public.swap_grid_driver(p_season_id integer, p_out_code text, p_in_code text) to service_role;

revoke all on function public.transfer_principal(p_to uuid, p_confirm text) from public, anon, authenticated, service_role;
grant execute on function public.transfer_principal(p_to uuid, p_confirm text) to authenticated;

revoke all on function public.trg_announcement_inbox() from public, anon, authenticated, service_role;
grant execute on function public.trg_announcement_inbox() to service_role;

revoke all on function public.trg_guard_principal() from public, anon, authenticated, service_role;
grant execute on function public.trg_guard_principal() to public;

revoke all on function public.trg_member_default_group() from public, anon, authenticated, service_role;
grant execute on function public.trg_member_default_group() to public;

revoke all on function public.trg_profile_default_league() from public, anon, authenticated, service_role;
grant execute on function public.trg_profile_default_league() to service_role;

revoke all on function public.trg_profile_new_account() from public, anon, authenticated, service_role;
grant execute on function public.trg_profile_new_account() to public;

revoke all on function public.trg_results_inbox() from public, anon, authenticated, service_role;
grant execute on function public.trg_results_inbox() to service_role;

revoke all on function public.trg_season_owner_next() from public, anon, authenticated, service_role;
grant execute on function public.trg_season_owner_next() to public;

revoke all on function public.trg_season_pull_owners() from public, anon, authenticated, service_role;
grant execute on function public.trg_season_pull_owners() to public;

revoke all on function public.valid_perm_keys() from public, anon, authenticated, service_role;
grant execute on function public.valid_perm_keys() to public;

select cron.schedule('f1-autopilot', '*/10 * * * *', 'select automation_tick()');

select cron.schedule('f1-housekeeping', '17 4 * * *', '
  delete from cron.job_run_details where end_time < now() - interval ''3 days'';
  delete from audit_log where at < now() - interval ''400 days''
');

select cron.schedule('f1-reminders', '*/5 * * * *', 'select reminders_core()');

CREATE OR REPLACE FUNCTION public.rename_league(p_league integer, p_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_name text := trim(coalesce(p_name, ''));
begin
  if not is_principal() then raise exception 'Only the principal admin can rename leagues'; end if;
  if v_name = '' then raise exception 'Give the league a name'; end if;
  if char_length(v_name) > 60 then raise exception 'The name can be at most 60 characters'; end if;
  if exists (select 1 from leagues where id <> p_league and lower(name) = lower(v_name)) then raise exception 'Another league already has that name'; end if;
  update leagues set name = v_name where id = p_league;
  if not found then raise exception 'League not found'; end if;
end $function$;

revoke all on function public.rename_league(integer, text) from public, anon, authenticated, service_role;
grant execute on function public.rename_league(integer, text) to authenticated;

-- v1.7.0: Team Names and logos
-- 2. One team per person per league: a name and a small round picture
create table if not exists public.league_teams (
  league_id  integer     not null references public.leagues(id)   on delete cascade,
  user_id    uuid        not null references public.profiles(user_id) on delete cascade,
  team_name  text,
  logo       text,
  updated_at timestamptz not null default now(),
  primary key (league_id, user_id),
  constraint league_teams_name_len check (team_name is null or char_length(team_name) between 1 and 30),
  constraint league_teams_logo_ok  check (logo is null or (logo like 'data:image/%;base64,%' and char_length(logo) <= 60000))
);
create unique index if not exists league_teams_name_uq on public.league_teams (league_id, lower(team_name)) where team_name is not null;

alter table public.league_teams enable row level security;
drop policy if exists read_league_teams on public.league_teams;
create policy read_league_teams on public.league_teams as permissive for select to authenticated
  using ((( SELECT is_principal() AS is_principal) OR (league_id IN ( SELECT my_league_ids() AS my_league_ids))));
revoke all on table public.league_teams from anon, authenticated;
grant select on table public.league_teams to authenticated;
grant all on table public.league_teams to service_role;

-- 3. Saving a team name or logo: yourself, or an admin with the Owners privilege for that league
create or replace function public.set_team(p_league integer, p_user uuid, p_name text, p_logo text, p_what text)
 returns void language plpgsql security definer set search_path to 'public' as $function$
declare v_name text := nullif(trim(coalesce(p_name, '')), '');
begin
  if auth.uid() is null then raise exception 'Not allowed'; end if;
  if not (p_user = auth.uid() or has_perm_league('owners', p_league)) then raise exception 'Not allowed'; end if;
  if not exists (select 1 from league_members where league_id = p_league and user_id = p_user) then raise exception 'That person is not in this league'; end if;
  if p_what not in ('name', 'logo') then raise exception 'Nothing to save'; end if;
  if p_what = 'name' and v_name is not null and char_length(v_name) > 30 then raise exception 'The team name can be at most 30 characters'; end if;
  if p_what = 'logo' and p_logo is not null and not (p_logo like 'data:image/%;base64,%' and char_length(p_logo) <= 60000) then raise exception 'That picture is not valid or is too large'; end if;
  insert into league_teams (league_id, user_id) values (p_league, p_user) on conflict do nothing;
  if p_what = 'name' then update league_teams set team_name = v_name, updated_at = now() where league_id = p_league and user_id = p_user;
  else update league_teams set logo = p_logo, updated_at = now() where league_id = p_league and user_id = p_user; end if;
  delete from league_teams where league_id = p_league and user_id = p_user and team_name is null and logo is null;
exception when unique_violation then
  raise exception 'Another team in this league already uses that name';
end $function$;
revoke all on function public.set_team(integer, uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.set_team(integer, uuid, text, text, text) to authenticated;

-- 4. Turning Team Names on or off for a league (league admins with the Season settings privilege)
create or replace function public.set_league_team_names(p_league integer, p_on boolean)
 returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if not has_perm_league('settings', p_league) then raise exception 'Not allowed'; end if;
  update leagues set use_team_names = coalesce(p_on, false) where id = p_league;
  if not found then raise exception 'League not found'; end if;
end $function$;
revoke all on function public.set_league_team_names(integer, boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_league_team_names(integer, boolean) to authenticated;

select 'Done. Leagues can now use Team Names and logos.' as result;

