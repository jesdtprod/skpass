-- Hosted API sessions enforce pg-safeupdate, including statements inside triggers.
-- Target the existing singleton by its primary key and retain its atomic version lock.
-- CREATE OR REPLACE preserves the trigger binding, owner, and execution privileges.
create or replace function public.track_pass_list_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_version bigint;
begin
  if tg_op = 'INSERT' then
    if not public._on_pass_list(new) then return null; end if;
  elsif not public._on_pass_list(old) and not public._on_pass_list(new) then
    return null;
  elsif (old.token, old.plate, old.owner_name, old.category, old.vehicle_type, old.color,
         old.status, old.valid_from, old.valid_to, old.deleted_at)
        is not distinct from
        (new.token, new.plate, new.owner_name, new.category, new.vehicle_type, new.color,
         new.status, new.valid_from, new.valid_to, new.deleted_at) then
    return null;
  end if;
  update public.pass_list_version
     set version = version + 1
   where id = (select id from public.pass_list_version)
   returning version into v_version;
  insert into public.pass_list_changes (vehicle_id, version, created_by)
  values (new.id, v_version, auth.uid())
  on conflict (vehicle_id) do update set version = excluded.version;
  return null;
end;
$$;
