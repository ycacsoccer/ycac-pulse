begin;

alter table public.players
  add column if not exists is_pulse_band_member boolean;

comment on column public.players.is_pulse_band_member is
  'Membership in the YC&AC Pulse BAND group: true = Pulse Team Player, false = External Player, null = not verified.';

-- Add only the public classification; club, student and helper fields keep
-- their existing permissions.
create or replace view public.public_players as
select id, display_name, display_name_full, nickname, shirt_number,
       primary_position, secondary_positions, preferred_foot, photo_path,
       bio, active, age_band, is_ycac_member, is_ycac_staff, is_pulse_band_member
from public.players;

notify pgrst, 'reload schema';
commit;
