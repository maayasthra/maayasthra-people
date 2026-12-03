-- Bind the upload's eventual profile save to the employee who opened the form.
create function public.save_my_profile_for(p_employee bigint, p_phone text, p_bio text, p_photo text,
  p_emergency_name text, p_emergency_phone text, p_emergency_relation text)
returns void language plpgsql security definer set search_path=public,auth as $$
declare current_photo text;
begin
  if p_employee is null or public.my_employee_id() is distinct from p_employee or not public.is_staff()
    then raise exception 'The signed-in employee changed'; end if;
  select photo into strict current_photo from public.employees where id=p_employee for update;
  perform public.update_my_profile(p_phone,p_bio,coalesce(p_photo,current_photo),p_emergency_name,p_emergency_phone,p_emergency_relation);
end $$;
revoke all on function public.save_my_profile_for(bigint,text,text,text,text,text,text) from public,anon;
grant execute on function public.save_my_profile_for(bigint,text,text,text,text,text,text) to authenticated;
