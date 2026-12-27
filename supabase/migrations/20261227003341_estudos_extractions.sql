-- Módulo `estudos`: o que a Edge Function `ingest` extrai de cada material (título, capítulos e texto).
-- Fica fora de `estudos_items`: falha na extração não alcança o material. A função grava com o token
-- do usuário, então valem as políticas daqui.

create table public.estudos_extractions (
  id            uuid primary key references public.estudos_items (id) on delete cascade, -- o id do material
  owner_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  attempt_id    uuid not null,                -- só a tentativa mais recente grava o resultado
  status        text not null check (status in ('processing', 'ready', 'error')),
  error_code    text check (char_length(error_code) <= 40),
  source_uploaded_at timestamptz,             -- qual envio do PDF foi lido; nulo em link
  started_at    timestamptz not null,         -- `processing` antigo = interrompido; quem calcula é a tela
  title         text check (char_length(title) between 1 and 300),
  -- Lista de {title, level, page}, em ordem de leitura.
  chapters      jsonb not null default '[]' check (jsonb_typeof(chapters) = 'array' and jsonb_array_length(chapters) <= 500),
  page_count    integer check (page_count > 0),
  text_pages    integer check (text_pages >= 0), -- páginas do PDF já lidas; nulo em artigo
  text_complete boolean not null default false,
  text_stop     text check (text_stop in ('size', 'time')), -- por que o texto parou antes do fim
  content       text not null default '' check (char_length(content) <= 1000000), -- os apps não baixam esta coluna
  text_length   integer generated always as (char_length(content)) stored,
  check ((status = 'error') = (error_code is not null))
);
create index estudos_extractions_owner_idx on public.estudos_extractions (owner_id);

alter table public.estudos_extractions enable row level security;
-- O material também precisa ser do dono e não estar excluído.
create policy estudos_extractions_all on public.estudos_extractions for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.estudos_items i
      where i.id = estudos_extractions.id and i.owner_id = (select auth.uid()) and i.deleted_at is null
    )
  );

revoke all on public.estudos_extractions from anon, authenticated;
grant select, insert, update, delete on public.estudos_extractions to authenticated;

-- Excluir o material apaga o texto extraído dele, mesmo se a exclusão veio de um aparelho sem internet.
create function public.estudos_drop_extraction() returns trigger
  language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.estudos_extractions where id = new.id;
  return null;
end $$;
create trigger estudos_items_drop_extraction after update of deleted_at on public.estudos_items
  for each row when (new.deleted_at is not null) execute function public.estudos_drop_extraction();
revoke all on function public.estudos_drop_extraction() from public, anon, authenticated;
