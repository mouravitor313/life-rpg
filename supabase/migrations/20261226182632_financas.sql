-- Módulo `financas`: contas e gastos.
-- O evento `expense.logged` leva só o id do gasto; valor e descrição ficam apenas aqui.

create table public.financas_accounts (
  id          uuid primary key,                 -- gerado no cliente
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 40),
  archived_at timestamptz,                      -- conta não é apagada: os gastos apontam para ela
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index financas_accounts_owner_idx on public.financas_accounts (owner_id);

create table public.financas_expenses (
  id           uuid primary key,                -- gerado no cliente
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  amount_cents bigint not null check (amount_cents between 1 and 9999999999), -- centavos inteiros
  category     text not null check (category ~ '^[a-z0-9-]{1,40}$'),          -- lista em packages/modules/financas
  -- Sem chave estrangeira de propósito: cada tabela tem a sua fila de envio, e o gasto feito
  -- sem internet pode chegar antes da conta nova. A chave recusaria o lote inteiro.
  account_id   uuid not null,
  description  text not null default '' check (char_length(description) <= 120),
  spent_on     date not null,                   -- dia do gasto, no fuso do app
  deleted_at   timestamptz,                     -- excluído na tela; fora das listas e dos totais
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index financas_expenses_owner_day_idx on public.financas_expenses (owner_id, spent_on);

alter table public.financas_accounts enable row level security;
create policy financas_accounts_all on public.financas_accounts for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

alter table public.financas_expenses enable row level security;
create policy financas_expenses_all on public.financas_expenses for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Só o usuário logado usa as tabelas, e ele arquiva ou marca como excluído em vez de apagar.
revoke all on public.financas_accounts, public.financas_expenses from anon, authenticated;
grant select, insert, update on public.financas_accounts, public.financas_expenses to authenticated;
