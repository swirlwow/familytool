create table public.card_books (
  owner uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  revision integer not null default 1,
  bills jsonb not null check (jsonb_typeof(bills)='array')
);
alter table public.card_books enable row level security;
revoke all on public.card_books from anon, authenticated;
grant select,insert,update on public.card_books to authenticated;
create policy own_card_book on public.card_books for all to authenticated
using (owner = (select auth.uid())) with check (owner = (select auth.uid()));