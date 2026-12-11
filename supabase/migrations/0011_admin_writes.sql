begin;

-- Apply after the frontend switches its anonymous player reads to public_players.
do $$
declare
  item text;
begin
  foreach item in array array['players', 'matches', 'appearances', 'goals', 'signups', 'saved_squads',
                             'match_notes', 'team_content', 'injuries', 'coach_notes']
  loop
    execute format('drop policy if exists %I on public.%I', 'open ' || replace(item, '_', ' '), item);
    execute format('drop policy if exists "admin manages records" on public.%I', item);
    execute format('create policy "admin manages records" on public.%I for all to authenticated using ((select public.is_coach())) with check ((select public.is_coach()))', item);
    execute format('revoke all on public.%I from public, anon, authenticated', item);
    execute format('grant select, insert, update, delete on public.%I to authenticated', item);
  end loop;
end $$;

-- There is no public access to advance lineup or scorer data on a fixture
-- whose result has not been entered.
grant select on public.appearances, public.goals to anon;
drop policy if exists "public read played appearances" on public.appearances;
create policy "public read played appearances" on public.appearances for select to anon, authenticated
  using (exists (select 1 from public.public_matches m where m.id = match_id and m.ycac_goals is not null and m.opponent_goals is not null));
drop policy if exists "public read played goals" on public.goals;
create policy "public read played goals" on public.goals for select to anon, authenticated
  using (exists (select 1 from public.public_matches m where m.id = match_id and m.ycac_goals is not null and m.opponent_goals is not null));

drop policy if exists "open player photos" on storage.objects;
drop policy if exists "public read player photos" on storage.objects;
create policy "public read player photos" on storage.objects for select to anon, authenticated using (bucket_id = 'player-photos');
drop policy if exists "admin manages player photos" on storage.objects;
create policy "admin manages player photos" on storage.objects for all to authenticated
  using (bucket_id = 'player-photos' and (select public.is_coach()))
  with check (bucket_id = 'player-photos' and (select public.is_coach()));

-- Keep the existing transactional implementation and the irreversible lock.
-- PostgREST exposes only these role-checked wrappers.
create schema if not exists pulse_private;
revoke all on schema pulse_private from public, anon, authenticated;
do $$
begin
  if to_regprocedure('pulse_private.save_match_squad_draft(text,text,text,text,jsonb,text)') is null then
    alter function public.save_match_squad_draft(text,text,text,text,jsonb,text) set schema pulse_private;
    alter function public.confirm_match_squad(text,text) set schema pulse_private;
  end if;
end $$;
revoke all on function pulse_private.save_match_squad_draft(text,text,text,text,jsonb,text),
  pulse_private.confirm_match_squad(text,text) from public, anon, authenticated;

create or replace function public.save_match_squad_draft(
  p_match_id text, p_expected_group text, p_new_group text, p_formation text, p_players jsonb, p_saved_by text default null
)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_coach() and auth.role() is distinct from 'service_role' then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  return pulse_private.save_match_squad_draft(p_match_id, p_expected_group, p_new_group, p_formation, p_players,
    case when auth.role() = 'service_role' then p_saved_by else 'ycacsoccer@gmail.com' end);
end $$;

create or replace function public.confirm_match_squad(p_match_id text, p_saved_squad_id text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_coach() and auth.role() is distinct from 'service_role' then
    raise exception 'admin_required' using errcode = '42501';
  end if;
  return pulse_private.confirm_match_squad(p_match_id, p_saved_squad_id);
end $$;

revoke all on function public.save_match_squad_draft(text,text,text,text,jsonb,text),
  public.confirm_match_squad(text,text) from public, anon, authenticated;
grant execute on function public.save_match_squad_draft(text,text,text,text,jsonb,text),
  public.confirm_match_squad(text,text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
