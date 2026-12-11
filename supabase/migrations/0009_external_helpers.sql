alter table public.players
  add column if not exists is_external_helper boolean not null default false;

comment on column public.players.is_external_helper is
  'External helper classification for participation reporting; does not change fees.';

notify pgrst, 'reload schema';
