begin;

alter table public.players add column is_ycac_staff boolean not null default false
  check (not is_ycac_staff or is_ycac_member is false);

comment on column public.players.is_ycac_staff is
  'YC&AC staff membership type; staff are exempt from match participation fees.';

update public.players
set is_ycac_staff = true, is_ycac_member = false
where id = 'umit';

notify pgrst, 'reload schema';
commit;
