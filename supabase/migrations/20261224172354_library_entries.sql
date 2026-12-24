create table public.library_entries (
 id uuid primary key default gen_random_uuid(),
 owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
 folder smallint not null check(folder between 0 and 3),
 title text not null check(length(trim(title)) between 1 and 500),
 category text not null default '未分類',
 body text not null default '',
 tags text not null default '',
 url text check(url ~ '^https?://' and octet_length(url)<=2000),
 source_note text,
 fav boolean not null default false,
 pin boolean not null default false,
 filename text,
 attachment text check(length(attachment)<=1400000 and attachment ~ '^data:(image/(jpeg|png|webp)|application/pdf);base64,'),
 cover text check(length(cover)<=160000 and cover like 'data:image/webp;base64,%'),
 updated_at timestamptz not null default now(),
 revision int not null default 1,
 unique(owner,url), unique(owner,source_note)
);
alter table public.library_entries enable row level security;
revoke all on public.library_entries from public, anon, authenticated;
grant select,insert,update,delete on public.library_entries to authenticated;
create policy personal_library on public.library_entries for all to authenticated
using(owner=(select auth.uid())) with check(owner=(select auth.uid()));
