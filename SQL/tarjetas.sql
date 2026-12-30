-- Ejecutar en Supabase (SQL Editor) después de cargos.sql
-- Agrega la columna pagina para las tarjetas y textos editables de especialidad.html.
alter table public.especialidad_paginas
  add column if not exists pagina jsonb not null default '{}'::jsonb;
