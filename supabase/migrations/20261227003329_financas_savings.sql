-- Módulo `financas`: metas de poupança e seus aportes.
-- O evento `savings.deposit` leva só os ids do aporte e da meta; nome e valores ficam apenas aqui.
-- O progresso não é gravado: é a soma dos aportes sem `deleted_at`.

create table public.financas_goals (
  id           uuid primary key,                -- gerado no cliente
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 60),
  target_cents bigint not null check (target_cents between 1 and 9999999999), -- centavos inteiros
  due_on       date not null,                   -- prazo, no fuso do app
  closed_at    timestamptz,                     -- meta é encerrada, não apagada: os aportes apontam para ela
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index financas_goals_owner_idx on public.financas_goals (owner_id);

create table public.financas_deposits (
  id           uuid primary key,                -- gerado no cliente; é também o id do evento
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Sem chave estrangeira de propósito: as tabelas são enviadas em paralelo, e o aporte feito
  -- sem internet pode chegar antes da meta nova. A chave recusaria o lote inteiro.
  goal_id      uuid not null,
  amount_cents bigint not null check (amount_cents between 1 and 9999999999), -- centavos inteiros
  deposited_on date not null,                   -- dia do aporte, no fuso do app
  deleted_at   timestamptz,                     -- excluído na tela; fora do progresso
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index financas_deposits_owner_goal_idx on public.financas_deposits (owner_id, goal_id);

alter table public.financas_goals enable row level security;
create policy financas_goals_all on public.financas_goals for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

alter table public.financas_deposits enable row level security;
create policy financas_deposits_all on public.financas_deposits for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Só o usuário logado usa as tabelas, e ele encerra ou marca como excluído em vez de apagar.
revoke all on public.financas_goals, public.financas_deposits from anon, authenticated;
grant select, insert, update on public.financas_goals, public.financas_deposits to authenticated;
