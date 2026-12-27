import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'

const migration = (name: string) => readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8')

export const OWNER = '7c1d2e3f-4a5b-4c6d-8e7f-a0b1c2d3e4f5'
export const STRANGER = '11111111-2222-4333-8444-555555555555'

/** Postgres local com as migrations do módulo e só o necessário do Auth e do Storage simulado. */
export async function createDatabase() {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid, bucket_id text, name text);
    create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
    insert into auth.users values ('${OWNER}'), ('${STRANGER}');
  `)
  await db.exec(migration('20261226212034_estudos.sql'))
  await db.exec(migration('20261227003341_estudos_extractions.sql'))

  /** Roda como o PostgREST: no papel do usuário, com o id dele, numa transação. */
  const as = <T = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = []) =>
    db.transaction(async (tx) => {
      await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}; set local request.uid = '${user ?? ''}'`)
      return (await tx.query<T>(sql, params)).rows
    })
  return { db, as }
}
