-- Preserve the v3 endpoint for old clients. One statement snapshot for v4.
create function public.export_family_backup_v4(p_workspace_id uuid) returns jsonb
language sql stable security invoker set search_path=pg_catalog, public as $$
 select public.export_family_backup(p_workspace_id) ||
 jsonb_build_object(
   'library_entries',(select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb)
     from public.library_entries e where e.owner=(select auth.uid())),
   'card_books',(select coalesce(jsonb_agg(to_jsonb(c) order by c.owner),'[]'::jsonb)
     from public.card_books c where c.owner=(select auth.uid()))
 )
$$;
revoke all on function public.export_family_backup_v4(uuid) from public,anon;
grant execute on function public.export_family_backup_v4(uuid) to authenticated;
