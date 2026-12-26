-- Módulo `corpo`: peso, total de passos por dia e ajustes.
-- As medidas ficam só aqui. Os eventos dizem apenas que algo aconteceu, porque não podem ser apagados.
-- O id vem do cliente e, em registro importado, é derivado de dono, fonte e id de origem (em passos,
-- dono, fonte, dia e fuso): reimportar grava a mesma linha.

create table public.corpo_weights (
  id           uuid primary key,
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source       text not null check (source in ('manual', 'health-connect', 'ble')),
  external_id  text check (external_id <> ''),   -- id do registro na origem; nulo no manual
  source_app   text check (source_app <> ''),    -- pacote de origem, só para mostrar
  basis        text not null check (basis in ('measured', 'estimated')),
  measured_at  timestamptz,
  kg           numeric(7, 3) check (kg > 0 and kg <= 1000),
  revisions    jsonb not null default '[]'::jsonb  -- [{ measuredAt, kg, replacedAt }]
                 check (jsonb_typeof(revisions) = 'array'),
  corrected_at timestamptz,                      -- corrigido por você: a importação não altera mais
  deleted_at   timestamptz,                      -- a marca impede que a importação traga o registro de volta
  updated_at   timestamptz not null default now(),
  constraint corpo_weights_imported_needs_external_id check ((source = 'manual') = (external_id is null)),
  -- Excluído não guarda medida nenhuma; fora disso, nenhuma pode faltar.
  constraint corpo_weights_deleted_has_no_values check (
    case when deleted_at is null
      then measured_at is not null and kg is not null
      else measured_at is null and kg is null and revisions = '[]'::jsonb end)
);
create index corpo_weights_owner_time_idx on public.corpo_weights (owner_id, measured_at);

create table public.corpo_steps (
  id           uuid primary key,
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source       text not null check (source in ('manual', 'health-connect')),
  source_app   text check (source_app <> ''),
  basis        text not null check (basis in ('measured', 'estimated')),
  day          date not null,                    -- dia no fuso do app; fica mesmo no registro excluído
  time_zone    text not null check (time_zone <> ''),
  total        bigint check (total >= 0),        -- total do dia: é substituído, nunca somado
  read_at      timestamptz,
  revisions    jsonb not null default '[]'::jsonb  -- [{ count, replacedAt }]
                 check (jsonb_typeof(revisions) = 'array'),
  corrected_at timestamptz,
  deleted_at   timestamptz,
  updated_at   timestamptz not null default now(),
  -- Zero no Health Connect é ausência de dado, e ausência não vira linha.
  constraint corpo_steps_imported_not_zero check (source = 'manual' or total <> 0),
  constraint corpo_steps_deleted_has_no_values check (
    case when deleted_at is null
      then total is not null and read_at is not null
      else total is null and read_at is null and revisions = '[]'::jsonb end)
);
create index corpo_steps_owner_day_idx on public.corpo_steps (owner_id, day);

create table public.corpo_settings (
  id                   uuid primary key,         -- derivado do dono
  owner_id             uuid not null unique default auth.uid() references auth.users (id) on delete cascade,
  weight_goal_kg       numeric(7, 3) check (weight_goal_kg > 0 and weight_goal_kg <= 1000),
  health_connect_since timestamptz,              -- consentimento; nulo = não importar
  updated_at           timestamptz not null default now()
);

alter table public.corpo_weights enable row level security;
create policy corpo_weights_all on public.corpo_weights for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

alter table public.corpo_steps enable row level security;
create policy corpo_steps_all on public.corpo_steps for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

alter table public.corpo_settings enable row level security;
create policy corpo_settings_all on public.corpo_settings for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Só o usuário logado usa as tabelas. O `delete` existe para "Apagar os dados do Corpo"; excluir
-- um registro é um `update`, que deixa a marca.
revoke all on public.corpo_weights, public.corpo_steps, public.corpo_settings from anon, authenticated;
grant select, insert, update, delete on public.corpo_weights, public.corpo_steps, public.corpo_settings
  to authenticated;
