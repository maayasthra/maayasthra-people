-- Run after staff-photo-storage.sql, before releasing the updated client.
begin;
create table public.staff_photo_retirements (
  path text primary key, detached_at timestamptz not null default now(),
  purging boolean not null default false
);
alter table public.staff_photo_retirements enable row level security;
revoke all on public.staff_photo_retirements from public, anon, authenticated;

create function public.guard_staff_photo() returns trigger
language plpgsql security definer set search_path='' as $$
declare new_path text;
begin
  if tg_op='UPDATE' and new.photo is not distinct from old.photo then return new; end if;
  if tg_op <> 'DELETE' and coalesce(new.photo,'') <> '' then
    new_path := substr(new.photo,length('storage:staff-photos/')+1);
    if auth.uid() is null or not public.is_staff() or
       new.photo <> 'storage:staff-photos/' || new_path or split_part(new_path,'/',1) <> auth.uid()::text then
      raise exception 'Choose a photo uploaded by this account';
    end if;
    -- Serialize an attachment with the cleanup claim on the same immutable object.
    perform 1 from storage.objects where bucket_id='staff-photos' and name=new_path for share;
    if not found or exists(select 1 from public.staff_photo_retirements r where r.path=new_path) then
      raise exception 'Choose the photo again';
    end if;
  end if;
  if tg_op <> 'INSERT' and old.photo like 'storage:staff-photos/%' then
    insert into public.staff_photo_retirements(path) values(substr(old.photo,length('storage:staff-photos/')+1))
    on conflict on constraint staff_photo_retirements_pkey do update set detached_at=now();
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.guard_staff_photo() from public,anon,authenticated;
create trigger guard_staff_photo before insert or update of photo or delete on public.employees
for each row execute function public.guard_staff_photo();

create function public.staff_photo_retired(p_path text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.staff_photo_retirements where path=p_path)
$$;
create function public.can_purge_staff_photo(p_path text) returns boolean
language sql stable security definer set search_path='' as $$
  select public.is_staff() and public.is_admin()
    and exists(select from public.staff_photo_retirements where path=p_path and purging)
    and not exists(select from public.employees where photo='storage:staff-photos/' || p_path)
$$;
revoke all on function public.staff_photo_retired(text), public.can_purge_staff_photo(text) from public,anon;
grant execute on function public.staff_photo_retired(text), public.can_purge_staff_photo(text) to authenticated;
alter policy "Staff photo reads" on storage.objects using (
  bucket_id='staff-photos' and public.is_staff() and (
    exists(select from public.employees e where e.photo='storage:staff-photos/' || storage.objects.name)
    or (split_part(name,'/',1)=auth.uid()::text and created_at > now()-interval '1 hour' and not public.staff_photo_retired(name))
    or public.can_purge_staff_photo(name)
  ));
alter policy "Staff photo uploads" on storage.objects with check (
  bucket_id='staff-photos' and public.is_staff() and split_part(name,'/',1)=auth.uid()::text
  and name ~ '^[0-9a-f-]{36}/([0-9a-f-]{36}/)?[0-9a-f]{64}\.(jpeg|png|webp|gif)$'
  and not public.staff_photo_retired(name));
create policy "Purge retired staff photos" on storage.objects for delete to authenticated
using(bucket_id='staff-photos' and public.can_purge_staff_photo(name));

create function public.claim_retired_staff_photos() returns setof text
language plpgsql security definer set search_path='' as $$
declare candidate text;
begin
  if not public.is_staff() or not public.is_admin() then raise exception 'Admins only'; end if;
  -- The Storage API deletes bytes. Keep the marker until the object is gone.
  delete from public.staff_photo_retirements r where r.purging and not exists
    (select from storage.objects where bucket_id='staff-photos' and name=r.path);
  for candidate in select o.name from storage.objects o
    left join public.staff_photo_retirements r on r.path=o.name
    where o.bucket_id='staff-photos' and (r.purging or coalesce(r.detached_at,o.created_at) < now()-interval '30 days')
      and not exists(select from public.employees where photo='storage:staff-photos/'||o.name)
    order by coalesce(r.detached_at,o.created_at),o.name limit 100 for update of o skip locked
  loop
    -- Fresh statement snapshot after locking the object. Recheck the retention clock too.
    if not exists(select from public.employees where photo='storage:staff-photos/'||candidate) then
      insert into public.staff_photo_retirements(path,purging) values(candidate,true)
      on conflict(path) do update set purging=true where staff_photo_retirements.detached_at < now()-interval '30 days' or staff_photo_retirements.purging;
      if found then return next candidate; end if;
    end if;
  end loop;
end $$;
revoke all on function public.claim_retired_staff_photos() from public,anon;
grant execute on function public.claim_retired_staff_photos() to authenticated;
-- The original backfill checks the content hash. Permit a fresh generation when the
-- same bytes previously belonged to a retired upload. The trigger verifies ownership and existence.
create or replace function public.migrate_staff_photo(p_id bigint,p_previous text,p_ref text)
returns boolean language plpgsql security invoker set search_path=public as $$
declare mime text; filename text; path text;
begin
  if not public.is_staff() or not public.is_admin() then raise exception 'Admins only'; end if;
  mime := substring(p_previous from '^data:image/(jpeg|png|webp|gif);base64,');
  if mime is null then raise exception 'Unsupported legacy image'; end if;
  filename := encode(sha256(decode(split_part(p_previous, ',', 2),'base64')), 'hex') || '.' || mime;
  path := substr(p_ref,length('storage:staff-photos/')+1);
  if p_ref is null or p_ref <> 'storage:staff-photos/'||path
     or path !~ ('^'||auth.uid()::text||'/([0-9a-f-]{36}/)?'||split_part(filename,'.',1)||'[.]'||mime||'$')
     or not exists(select from storage.objects where bucket_id='staff-photos' and name=path) then
    raise exception 'Picture verification failed';
  end if;
  update public.employees set photo=p_ref where id=p_id and photo=p_previous;
  return found;
end $$;
commit;
