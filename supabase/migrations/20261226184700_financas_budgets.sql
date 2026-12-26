-- Módulo `financas`: limite mensal por categoria.
-- Cada linha vale do seu mês em diante, até a próxima da mesma categoria. O fechamento do mês
-- é o evento `budget.month.closed`, que leva só contagens; os valores ficam apenas aqui.

create table public.financas_budgets (
  id          uuid primary key,                 -- gerado no cliente, a partir da categoria e do mês
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category    text not null check (category ~ '^[a-z0-9-]{1,40}$'),        -- lista em packages/modules/financas
  month       date not null check (extract(day from month) = 1),           -- primeiro dia do mês
  limit_cents bigint check (limit_cents between 1 and 9999999999),         -- centavos; nulo = sem limite desde este mês
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index financas_budgets_owner_month_idx on public.financas_budgets (owner_id, month);

alter table public.financas_budgets enable row level security;
create policy financas_budgets_all on public.financas_budgets for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Só o usuário logado usa a tabela, e tirar um limite é gravar nulo, não apagar.
revoke all on public.financas_budgets from anon, authenticated;
grant select, insert, update on public.financas_budgets to authenticated;
