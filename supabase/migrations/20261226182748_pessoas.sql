-- Módulo `pessoas`: o cadastro de pessoas e o detalhe de cada interação.
-- O que rende XP e forma o histórico é o evento `person.interaction` em public.events, que só
-- leva o id da pessoa: eventos não podem ser apagados, então dado pessoal fica só aqui.

create table public.pessoas_people (
  id          uuid primary key,                 -- gerado no cliente
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  how_met     text not null default '' check (char_length(how_met) <= 200),
  dates       jsonb not null default '[]'::jsonb  -- [{ label, date }], date = AAAA-MM-DD ou MM-DD
                check (jsonb_typeof(dates) = 'array'),
  notes       text not null default '' check (char_length(notes) <= 4000),
  archived_at timestamptz,                      -- pessoa não é apagada pelo app: o histórico aponta para ela
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index pessoas_people_owner_idx on public.pessoas_people (owner_id);

create table public.pessoas_interactions (
  id          uuid primary key,                 -- o mesmo id do evento
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Sem chave estrangeira: o celular envia as tabelas em paralelo, e a interação pode chegar
  -- antes da pessoa cadastrada sem internet.
  person_id   uuid not null,
  kind        text not null check (kind in ('encontro', 'ligacao', 'mensagem')),
  occurred_at timestamptz not null
);
create index pessoas_interactions_owner_person_idx on public.pessoas_interactions (owner_id, person_id);

alter table public.pessoas_people enable row level security;
create policy pessoas_people_all on public.pessoas_people for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

alter table public.pessoas_interactions enable row level security;
create policy pessoas_interactions_all on public.pessoas_interactions for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Só o usuário logado usa as tabelas, e ele arquiva em vez de apagar.
revoke all on public.pessoas_people, public.pessoas_interactions from anon, authenticated;
grant select, insert, update on public.pessoas_people, public.pessoas_interactions to authenticated;
