create table public.titulos (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 60),
  datos jsonb not null check (jsonb_typeof(datos) = 'object'),
  actualizado timestamptz not null default now(),
  primary key (user_id, id)
);
create table public.ajustes (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  datos jsonb not null default '{}'::jsonb
);
alter table public.titulos enable row level security;
alter table public.ajustes enable row level security;
create policy propio on public.titulos for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy propio on public.ajustes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.titulos, public.ajustes from anon;
grant select, insert, update, delete on public.titulos, public.ajustes to authenticated;
