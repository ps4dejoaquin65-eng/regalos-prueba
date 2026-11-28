-- =====================================================================
--  Lista de regalos familiar · Esquema de Supabase
--  Pegar entero en: Supabase > SQL Editor > New query > Run
-- =====================================================================

-- 1. Tabla principal ----------------------------------------------------
create table if not exists public.regalos (
  id            uuid primary key default gen_random_uuid(),
  persona       text not null check (persona in ('mama', 'papa', 'joaquin', 'lydia')),
  titulo        text not null,
  precio        numeric(10, 2),
  moneda        text not null default 'EUR',
  tienda        text,
  url           text not null,
  imagen_url    text,            -- URL pública de la foto guardada en Storage
  imagen_path   text,            -- ruta dentro del bucket (para borrarla)
  notas         text,            -- talla, color, etc.
  orden         double precision not null default 0,
  reservado_por text check (reservado_por in ('mama', 'papa', 'joaquin', 'lydia')),
  creado_por    text,
  creado_en     timestamptz not null default now()
);

create index if not exists regalos_persona_orden_idx on public.regalos (persona, orden);

-- 2. Seguridad: solo la cuenta familiar (usuarios autenticados) puede leer y escribir
alter table public.regalos enable row level security;

drop policy if exists "familia_select" on public.regalos;
drop policy if exists "familia_insert" on public.regalos;
drop policy if exists "familia_update" on public.regalos;
drop policy if exists "familia_delete" on public.regalos;

create policy "familia_select" on public.regalos for select to authenticated using (true);
create policy "familia_insert" on public.regalos for insert to authenticated with check (true);
create policy "familia_update" on public.regalos for update to authenticated using (true) with check (true);
create policy "familia_delete" on public.regalos for delete to authenticated using (true);

-- 3. Actualización en directo entre móviles -------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'regalos'
  ) then
    alter publication supabase_realtime add table public.regalos;
  end if;
end $$;

-- 4. Almacenamiento de fotos ----------------------------------------------
insert into storage.buckets (id, name, public)
values ('regalos', 'regalos', true)
on conflict (id) do update set public = true;

-- La función del servidor sube las fotos con permisos de servicio.
-- La web solo necesita poder borrarlas cuando se elimina un regalo.
drop policy if exists "familia_borra_fotos" on storage.objects;
create policy "familia_borra_fotos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'regalos');

-- Fotos subidas o pegadas directamente desde la web
drop policy if exists "familia_sube_fotos" on storage.objects;
create policy "familia_sube_fotos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'regalos');
