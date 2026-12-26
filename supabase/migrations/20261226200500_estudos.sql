-- Módulo `estudos`: a biblioteca (PDF, artigo e vídeo) e o bucket privado dos PDFs.
-- O evento `library.item.added` leva só o id do material; título, link e arquivo ficam só aqui.

create table public.estudos_items (
  id               uuid primary key,            -- gerado no cliente; também é o nome do arquivo
  owner_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind             text not null check (kind in ('pdf', 'artigo', 'video')),
  title            text not null check (char_length(title) between 1 and 200),
  url              text check (url ~ '^https?://' and char_length(url) <= 2048),
  file_size        integer check (file_size between 1 and 52428800),
  file_uploaded_at timestamptz,                 -- nulo num PDF: o arquivo não chegou, e a tela avisa
  deleted_at       timestamptz,                 -- excluído na tela; o arquivo sai do bucket
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- PDF leva arquivo; artigo e vídeo levam link.
  check (case when kind = 'pdf' then url is null and file_size is not null
              else url is not null and file_size is null and file_uploaded_at is null end)
);
create index estudos_items_owner_idx on public.estudos_items (owner_id);

alter table public.estudos_items enable row level security;
create policy estudos_items_all on public.estudos_items for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Só o usuário logado usa a tabela, e ele marca como excluído em vez de apagar.
revoke all on public.estudos_items from anon, authenticated;
grant select, insert, update on public.estudos_items to authenticated;

-- Arquivos em `<id do dono>/<id do material>.pdf`. Sem `on conflict`: se já houver um bucket com
-- este nome, talvez público, a migration deve falhar em vez de aproveitá-lo.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('estudos', 'estudos', false, 52428800, array['application/pdf']);

-- Vale para enviar, substituir, apagar e criar URL assinada: só na pasta do próprio dono.
create policy estudos_files_all on storage.objects for all to authenticated
  using (bucket_id = 'estudos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'estudos' and (storage.foldername(name))[1] = (select auth.uid())::text);
