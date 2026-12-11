begin;

-- The only administrator is the existing, verified club account. Bind the
-- permission to the Auth user ID, not to a claim a client can supply.
alter table public.coach_roster add column if not exists user_id uuid;
insert into public.coach_roster (email, user_id)
select 'ycacsoccer@gmail.com', id
from auth.users
where lower(email) = 'ycacsoccer@gmail.com' and email_confirmed_at is not null
on conflict (email) do update set user_id = excluded.user_id;

do $$
begin
  if not exists (select 1 from public.coach_roster where email = 'ycacsoccer@gmail.com' and user_id is not null) then
    raise exception 'Verified YC&AC administrator account is missing';
  end if;
end $$;

create or replace function public.is_coach()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.coach_roster r
    join auth.users u on u.id = r.user_id
    where r.email = 'ycacsoccer@gmail.com'
      and r.user_id = auth.uid()
      and lower(u.email) = r.email
      and u.email_confirmed_at is not null
  )
$$;
revoke all on function public.is_coach() from public, anon, authenticated;
grant execute on function public.is_coach() to authenticated;

-- This public projection deliberately excludes student and helper status.
-- The view owner can read the base table after it becomes admin-only; grant
-- SELECT alone, since a simple view could otherwise be writable.
create or replace view public.public_players as
select id, display_name, display_name_full, nickname, shirt_number,
       primary_position, secondary_positions, preferred_foot, photo_path,
       bio, active, age_band, is_ycac_member, is_ycac_staff
from public.players;

revoke all on public.public_players from public, anon, authenticated;
grant select on public.public_players to anon, authenticated, service_role;

create or replace view public.public_matches as
select id, date, competition, opponent, venue, home_away, ycac_goals,
       opponent_goals, kickoff, squad_confirmed_at, is_official
from public.matches;
revoke all on public.public_matches from public, anon, authenticated;
grant select on public.public_matches to anon, authenticated, service_role;

create or replace function public.confirmed_signup_count(p_match_id text)
returns integer language sql stable security definer set search_path = '' as $$
  select (select count(*)::integer from public.signups s
          where s.match_id = m.id and s.status = 'confirmed')
  from public.matches m
  cross join (select now() at time zone 'Asia/Tokyo' as local_now) t
  where m.id = p_match_id
    and (m.ycac_goals is null or m.opponent_goals is null)
    and t.local_now < m.date + case
      when btrim(m.kickoff) ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then btrim(m.kickoff)::time
      else time '00:00'
    end
$$;
revoke all on function public.confirmed_signup_count(text) from public, anon, authenticated;
grant execute on function public.confirmed_signup_count(text) to anon, authenticated;

create table if not exists public.team_bookings (
  id text primary key default gen_random_uuid()::text,
  match_id text not null references public.matches(id) on delete cascade,
  player_id text not null references public.players(id) on delete cascade
);
alter table public.team_bookings enable row level security;
revoke all on public.team_bookings from public, anon, authenticated;
grant select, insert, update, delete on public.team_bookings to authenticated, service_role;
drop policy if exists "admin manages team bookings" on public.team_bookings;
create policy "admin manages team bookings" on public.team_bookings
  for all to authenticated using ((select public.is_coach())) with check ((select public.is_coach()));

notify pgrst, 'reload schema';
commit;
