-- Módulo `gtd`: caixa de entrada, próximas ações, agenda, aguardando, projetos, algum dia e referência.
-- Tudo é um item em alguma lista; projeto também, e os outros apontam para ele.

create table public.gtd_items (
  id           uuid primary key,                -- gerado no cliente
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 200),
  notes        text not null default '' check (char_length(notes) <= 4000),
  list         text not null check (list in
                 ('inbox', 'next', 'calendar', 'waiting', 'project', 'someday', 'reference', 'trash')),
  context      text check (context in ('computador', 'rua', 'casa', 'ligacoes')),
  project_id   uuid references public.gtd_items (id) on delete set null check (project_id <> id),
  waiting_for  text check (char_length(waiting_for) <= 120),
  remind_at    timestamptz,
  repeat       text check (repeat in ('daily', 'weekly', 'monthly')),
  repeat_day   smallint check (repeat_day between 1 and 31), -- dia escolhido na repetição mensal
  focus        boolean not null default false,  -- prioridade da semana
  difficulty   smallint not null check (difficulty in (1, 2, 3, 5)),
  attribute    text not null check (attribute in
                 ('vigor', 'mente', 'oficio', 'riqueza', 'vinculos', 'cultura', 'disciplina')),
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint gtd_items_waiting_needs_who check (list <> 'waiting' or coalesce(waiting_for, '') <> ''),
  constraint gtd_items_calendar_needs_date check (list <> 'calendar' or remind_at is not null),
  constraint gtd_items_repeat_needs_date check (repeat is null or remind_at is not null),
  constraint gtd_items_monthly_needs_day check ((repeat is not distinct from 'monthly') = (repeat_day is not null))
);
create index gtd_items_owner_idx on public.gtd_items (owner_id);
create index gtd_items_project_idx on public.gtd_items (project_id);

alter table public.gtd_items enable row level security;
create policy gtd_items_all on public.gtd_items for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Só o usuário logado usa a tabela, e ele move para o lixo em vez de apagar.
revoke all on public.gtd_items from anon, authenticated;
grant select, insert, update on public.gtd_items to authenticated;
