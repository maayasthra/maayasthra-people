-- Apply on a Supabase project with Storage before releasing the photo client.
begin;
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('staff-photos','staff-photos',false,300000,array['image/jpeg','image/png','image/webp','image/gif']);
create policy "Staff photo uploads" on storage.objects for insert to authenticated
with check (bucket_id='staff-photos' and public.is_staff() and split_part(name,'/',1)=auth.uid()::text
  and name ~ '^[0-9a-f-]{36}/[0-9a-f]{64}\.(jpeg|png|webp|gif)$');
create policy "Staff photo reads" on storage.objects for select to authenticated
using (bucket_id='staff-photos' and public.is_staff() and
  (split_part(name,'/',1)=auth.uid()::text or exists (
     select 1 from public.employees e where e.photo='storage:staff-photos/' || storage.objects.name
  )));
-- Compare-and-swap preserves an edit made during backfill. The path must point
-- to the same image bytes as the legacy value and an existing stored object.
create function public.migrate_staff_photo(p_id bigint, p_previous text, p_ref text)
returns boolean language plpgsql security invoker set search_path = public as $$
declare mime text; path text;
begin
  if not public.is_staff() or not public.is_admin() then raise exception 'Admins only'; end if;
  mime := substring(p_previous from '^data:image/(jpeg|png|webp|gif);base64,');
  if mime is null then raise exception 'Unsupported legacy image'; end if;
  path := auth.uid()::text || '/' || encode(sha256(decode(split_part(p_previous, ',', 2), 'base64')), 'hex') || '.' || mime;
  if p_ref is distinct from 'storage:staff-photos/' || path or not exists
     (select 1 from storage.objects where bucket_id='staff-photos' and name=path) then
    raise exception 'Picture verification failed';
  end if;
  update public.employees set photo=p_ref where id=p_id and photo=p_previous;
  return found;
end $$;
revoke all on function public.migrate_staff_photo(bigint,text,text) from public, anon;
grant execute on function public.migrate_staff_photo(bigint,text,text) to authenticated;
commit;
