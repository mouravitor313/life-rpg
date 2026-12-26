-- Módulo `habitos`: o cadastro dos hábitos.
-- As marcações não têm tabela: são os eventos `habit.checked` em public.events.

create table public.habitos_habits (
  id             uuid primary key,              -- gerado no cliente
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 80),
  frequency      text not null check (frequency in ('daily', 'weekdays', 'weekly')),
  weekdays       smallint[],                    -- 0 = domingo … 6 = sábado
  times_per_week smallint,
  reminder_time  time,                          -- horário local do aparelho; nulo = sem lembrete
  difficulty     smallint not null check (difficulty in (1, 2, 3, 5)),
  attribute      text not null check (attribute in
                   ('vigor', 'mente', 'oficio', 'riqueza', 'vinculos', 'cultura', 'disciplina')),
  archived_at    timestamptz,                   -- hábito não é apagado: o histórico aponta para ele
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint habitos_habits_weekdays_check check (
    case when frequency = 'weekdays'
      then weekdays is not null and cardinality(weekdays) > 0
           and weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]
      else weekdays is null end),
  constraint habitos_habits_times_check check (
    case when frequency = 'weekly'
      then times_per_week is not null and times_per_week between 1 and 7
      else times_per_week is null end)
);
create index habitos_habits_owner_idx on public.habitos_habits (owner_id);

alter table public.habitos_habits enable row level security;
create policy habitos_habits_all on public.habitos_habits for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Só o usuário logado usa a tabela, e ele arquiva em vez de apagar.
revoke all on public.habitos_habits from anon, authenticated;
grant select, insert, update on public.habitos_habits to authenticated;
