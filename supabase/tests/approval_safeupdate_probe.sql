-- Real-Postgres approval regression probe. Run against an explicitly verified project:
-- supabase db query --remote=<project-ref> --yes --file supabase/tests/approval_safeupdate_probe.sql
-- Temporary registrations, audit entries, tokens, and version changes are all rolled back.
-- This verifies authenticated approval behavior. Hosted safeupdate coverage also checks the
-- deployed function predicate and authenticator preload configuration (LOAD is restricted).
begin;

create temp table skpass_approval_probe (vehicle_id text primary key);
grant select on skpass_approval_probe to authenticated;

do $setup$
declare
  v_admin uuid;
  v_category text;
  v_id text;
begin
  select id into strict v_admin from public.profiles
   where role = 'admin' and active and deleted_at is null order by created_at, id limit 1;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  foreach v_category in array array['employee', 'official', 'visitor'] loop
    insert into public.vehicles
      (category, plate, owner_name, phone, vehicle_type, office, position, agency,
       host_name, purpose, valid_from, valid_to)
    values
      (v_category, 'VFY' || left(replace(gen_random_uuid()::text, '-', ''), 10),
       'Approval regression probe', '09170000000', 'car', 'Validation', 'Validation',
       'Validation', 'Validation', 'Rollback-only test',
       case when v_category = 'visitor' then current_date end,
       case when v_category = 'visitor' then current_date + 1 end)
    returning id into v_id;
    insert into skpass_approval_probe values (v_id);
  end loop;
end;
$setup$;

set local role authenticated;
do $verify$
declare
  v_row record;
  v_before bigint;
  v_after bigint;
begin
  select version into strict v_before from public.pass_list_version;
  for v_row in select vehicle_id from skpass_approval_probe order by vehicle_id loop
    perform public.approve_vehicle(v_row.vehicle_id);
    if not exists (select 1 from public.vehicles where id = v_row.vehicle_id and status = 'approved'
                    and token is not null and approved_by = auth.uid()) then
      raise exception 'Approval did not issue the expected pass';
    end if;
  end loop;
  select version into strict v_after from public.pass_list_version;
  if v_after <> v_before + 3 then
    raise exception 'Unexpected offline pass-list version change';
  end if;
end;
$verify$;
reset role;
rollback;
