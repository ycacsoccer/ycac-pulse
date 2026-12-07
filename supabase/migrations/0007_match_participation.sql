-- Student status is self-reported; NULL means it hasn't been specified.
-- Existing league and friendly matches can be classified by their competition.
alter table public.players add column if not exists is_student boolean;
alter table public.matches add column if not exists is_official boolean;

update public.matches
set is_official = (competition = 'TML Division 3')
where is_official is null and competition in ('TML Division 3', 'Friendly Match');

-- Older importers provide the competition but not the flag.
create or replace function public.set_default_match_type()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_official is null and new.competition in ('TML Division 3', 'Friendly Match') then
    new.is_official := (new.competition = 'TML Division 3');
  end if;
  return new;
end;
$$;

create or replace trigger default_match_type
  before insert on public.matches for each row
  execute function public.set_default_match_type();

comment on column public.players.is_student is
  'Student status: true = student, false = non-student, null = unknown.';
comment on column public.matches.is_official is
  'True for an official league match, false for a non-official match; null for an unclassified legacy match.';

notify pgrst, 'reload schema';
