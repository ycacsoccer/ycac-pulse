begin;

alter table public.players drop constraint if exists players_age_band_check;
alter table public.players add constraint players_age_band_check
  check (age_band is null or age_band in ('16-20', '17-20', '20s', '30s', '40s', '40+', '50s'));

notify pgrst, 'reload schema';
commit;
