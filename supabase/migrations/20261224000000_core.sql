-- Núcleo: eventos, ledger de XP e missões.
-- App de um usuário só: toda linha pertence a quem está logado e só ele a enxerga.

create table public.events (
  id          uuid primary key,                 -- gerado no cliente: reenviar não duplica
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  module      text not null,
  type        text not null check (type ~ '^[a-z0-9]+(\.[a-z0-9-]+)+$'),
  occurred_at timestamptz not null,
  payload     jsonb not null default '{}'::jsonb,
  source      text not null check (source in ('manual', 'health-connect', 'spotify-api', 'import', 'system')),
  created_at  timestamptz not null default now()
);
create index events_owner_time_idx on public.events (owner_id, occurred_at desc);
create index events_owner_type_time_idx on public.events (owner_id, type, occurred_at desc);

alter table public.events enable row level security;
-- Eventos são fatos: só leitura e inserção. Sem policy de update/delete, ninguém altera.
create policy events_select on public.events for select to authenticated
  using (owner_id = (select auth.uid()));
create policy events_insert on public.events for insert to authenticated
  with check (owner_id = (select auth.uid()));

-- Ledger derivado dos eventos pelo motor de XP (packages/core). Pode ser apagado e recalculado.
create table public.xp_ledger (
  event_id    uuid not null references public.events (id) on delete cascade,
  rule        text not null,
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  attribute   text not null check (attribute in
                ('vigor', 'mente', 'oficio', 'riqueza', 'vinculos', 'cultura', 'disciplina')),
  amount      integer not null check (amount > 0),
  occurred_at timestamptz not null,
  primary key (event_id, rule)
);
create index xp_ledger_owner_attr_idx on public.xp_ledger (owner_id, attribute, occurred_at desc);

alter table public.xp_ledger enable row level security;
create policy xp_ledger_all on public.xp_ledger for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create table public.quests (
  id           uuid primary key,
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  module       text not null default 'core',
  title        text not null,
  kind         text not null check (kind in ('principal', 'secundaria', 'diaria', 'contato')),
  attribute    text check (attribute in
                 ('vigor', 'mente', 'oficio', 'riqueza', 'vinculos', 'cultura', 'disciplina')),
  parent_id    uuid references public.quests (id) on delete set null,
  starts_at    timestamptz not null default now(),
  ends_at      timestamptz,
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index quests_owner_open_idx on public.quests (owner_id, completed_at, ends_at);

alter table public.quests enable row level security;
create policy quests_all on public.quests for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create table public.quest_objectives (
  id          uuid primary key,
  quest_id    uuid not null references public.quests (id) on delete cascade,
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position    integer not null default 0,
  title       text not null,
  optional    boolean not null default false,
  event_type  text,                              -- nulo = objetivo marcado à mão
  target      integer not null default 1 check (target > 0),
  match       jsonb,                             -- filtro sobre o payload, ex.: {"habitId": "..."}
  done_at     timestamptz                        -- só para objetivos manuais
);
create index quest_objectives_quest_idx on public.quest_objectives (quest_id, position);

alter table public.quest_objectives enable row level security;
create policy quest_objectives_all on public.quest_objectives for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
