-- The revision and rows are computed in one statement using the caller's permissions.
create function public.visible_leave_snapshot(p_revision text default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with mine as materialized (
    select id, employee_id, type, from_date, to_date, days, half, reason, state, decided_by, decided_at
    from public.leave_requests where state <> 'cancelled'
  ), payload as (
    select jsonb_build_object(
      'requests', coalesce((select jsonb_agg(to_jsonb(m) order by from_date desc, id) from mine m), '[]'),
      'away', coalesce((select jsonb_agg(to_jsonb(a) order by id) from public.leave_away a
         where not exists (select 1 from mine m where m.id = a.id)), '[]')
    ) as value
  ), snapshot as (
    select value, md5(value::text) as revision from payload
  )
  select jsonb_build_object('revision', revision) ||
    case when revision = p_revision then '{}'::jsonb else value end from snapshot;
$$;
revoke all on function public.visible_leave_snapshot(text) from public, anon;
grant execute on function public.visible_leave_snapshot(text) to authenticated;
