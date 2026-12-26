-- Migration 17: daily movements.
--  * "Inside now" starts empty at midnight, site time: only today's movements count.
--  * Double-entry and double-exit warnings look at today only.
--  * At an entrance + exit gate the guard's direction is accepted, and scanners that can show the
--    question are asked for it when the system cannot know.
--  * A scan that arrives late corrects the warning of the movement after it.
--  * missing_exit: an entry with no exit by the end of its day, worked out when shown.
-- Calls in the old form (five arguments or fewer) keep working and never get the question.

-- ------------------------------------------------------------------- site day
create function public.site_day(p_at timestamptz)
returns date
language sql
stable
security definer
set search_path = public
as $$
  select (p_at at time zone coalesce(public._setting_text('timezone'), 'Asia/Manila'))::date
$$;

create function public.site_day_start()
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select public.site_day(now())::timestamp
           at time zone coalesce(public._setting_text('timezone'), 'Asia/Manila')
$$;

revoke execute on function public.site_day(timestamptz) from public, anon;
revoke execute on function public.site_day_start() from public, anon;
grant execute on function public.site_day(timestamptz) to authenticated, service_role;
grant execute on function public.site_day_start() to authenticated, service_role;

-- ------------------------------------------------------------- currently inside
create or replace view public.v_vehicles_inside
with (security_invoker = true) as
select
  v.id            as vehicle_id,
  v.plate,
  v.owner_name,
  v.category,
  v.vehicle_type,
  v.color,
  v.photo_path,
  l.gate_id,
  l.scanned_at    as entered_at
from public.vehicles v
join lateral (
  select gl.gate_id, gl.direction, gl.scanned_at
  from public.gate_logs gl
  where gl.vehicle_id = v.id and gl.deleted_at is null
  order by gl.scanned_at desc
  limit 1
) l on true
where v.deleted_at is null and l.direction = 'IN'
  and l.scanned_at >= (select public.site_day_start());  -- in a subquery: read once, not per row

-- ------------------------------------------------------------------ missing exit
-- A computed column: select "missing_exit" from gate_logs. No OUT record is ever invented.
create function public.missing_exit(p_log public.gate_logs)
returns boolean
language sql
stable
set search_path = public
as $$
  select p_log.direction = 'IN'
     and p_log.scanned_at < public.site_day_start()
     and coalesce((
       select public.site_day(n.scanned_at) > public.site_day(p_log.scanned_at)
         from public.gate_logs n
        where n.vehicle_id = p_log.vehicle_id and n.deleted_at is null
          and n.scanned_at > p_log.scanned_at
        order by n.scanned_at limit 1
     ), true)
$$;
revoke execute on function public.missing_exit(public.gate_logs) from public, anon;
grant execute on function public.missing_exit(public.gate_logs) to authenticated, service_role;

-- --------------------------------------------------------------- scan helpers
create function public._movement_warning(
  p_direction text, p_prev_direction text, p_prev_same_day boolean
)
returns text
language sql
immutable
as $$
  select case
    when p_direction = 'IN' and p_prev_direction = 'IN' and p_prev_same_day then 'double_in'
    when p_direction = 'OUT' and p_prev_direction = 'OUT' and p_prev_same_day then 'double_out'
    when p_direction = 'OUT' and coalesce(p_prev_direction, 'OUT') = 'OUT' then 'no_entry_record'
  end
$$;

-- Gates do not report their contact yet; a later migration replaces the body.
create function public._other_gate_out_of_contact(p_gate_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select false
$$;

revoke execute on function public._movement_warning(text, text, boolean)
  from public, anon, authenticated;
revoke execute on function public._other_gate_out_of_contact(text)
  from public, anon, authenticated;
grant execute on function public._movement_warning(text, text, boolean) to service_role;
grant execute on function public._other_gate_out_of_contact(text) to service_role;

create or replace function public._scan_message(p_code text, p_result text, p_dir text)
returns text
language sql
immutable
as $$
  select case p_code
    when 'ok' then case p_dir when 'IN' then 'Entry Recorded' else 'Exit Recorded' end
    when 'cooldown' then 'Already scanned a moment ago'
    when 'double_in' then case p_result when 'warning'
      then 'Entry Recorded, but the vehicle was already inside' else 'Vehicle is already inside' end
    when 'double_out' then case p_result when 'warning'
      then 'Exit Recorded, but the vehicle was already outside' else 'Vehicle is already outside' end
    when 'no_entry_record' then case p_result when 'warning'
      then 'Exit Recorded, but no entry was found' else 'No entry record for this vehicle' end
    when 'choose_direction' then 'Is the vehicle going in or out?'
    when 'unregistered' then 'QR code not recognised'
    when 'invalid_gate' then 'This gate is not available'
    when 'pending' then 'Registration not approved yet'
    when 'rejected' then 'Registration was rejected'
    when 'blocked' then 'Vehicle is blocked'
    when 'expired' then 'Pass has expired'
    when 'not_yet_valid' then 'Pass is not valid yet'
    else 'Not allowed'
  end
$$;

-- ------------------------------------------------- scan_vehicle (v4: daily rules)
drop function public.scan_vehicle(text, text, text, timestamptz, boolean);

create or replace function public.scan_vehicle(
  p_token text,
  p_gate_id text,
  p_idempotency_key text,
  p_scanned_at timestamptz default null,  -- only for offline replay; bounded, see below
  p_offline boolean default false,         -- true when replayed from a device's offline queue
  p_direction text default null,           -- the guard's choice; used only at two-way gates
  p_can_ask boolean default false          -- the scanner can show an IN / OUT question
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.vehicles;
  g public.gates;
  lg public.gate_logs;
  prev public.gate_logs;
  v_time timestamptz;
  v_dir text;
  v_warn text;
  v_cooldown int;
  v_tz text;
  v_day date;
  v_max_age interval;
  v_same_day boolean;
  nxt public.gate_logs;
begin
  if not public.is_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9_-]{16,64}$' then
    raise exception 'invalid idempotency key';
  end if;
  if p_direction is not null and p_direction not in ('IN', 'OUT') then
    raise exception 'invalid direction';
  end if;

  -- 1. Replay of a request we already processed: return the original result, write nothing.
  select * into lg from public.gate_logs where idempotency_key = p_idempotency_key;
  if found then
    if lg.scanned_by <> auth.uid() and not public.is_admin() then
      raise exception 'idempotency_conflict';
    end if;
    select * into v from public.vehicles where id = lg.vehicle_id;
    select * into g from public.gates where id = lg.gate_id;
    return public._scan_payload(
      case when lg.result = 'warning' then 'warning' else 'ok' end,
      coalesce(lg.warning, 'ok'), v, g, lg.direction, lg.warning, lg.scanned_at, lg.id, true);
  end if;

  -- 2. Gate
  select * into g from public.gates where id = p_gate_id and deleted_at is null and active;
  if not found then
    return public._scan_denied('invalid_gate', null::public.vehicles, null::public.gates, p_offline);
  end if;

  -- 2b. Guards may only scan at the gates an administrator assigned to them.
  if not public.is_admin() and not exists (
    select 1 from public.staff_gates sg
     where sg.profile_id = auth.uid() and sg.gate_id = g.id and sg.deleted_at is null
  ) then
    return public._scan_denied('invalid_gate', null::public.vehicles, g, p_offline);
  end if;

  -- 3. Vehicle by token
  select * into v from public.vehicles where token = p_token and deleted_at is null;
  if not found then
    return public._scan_denied('unregistered', null::public.vehicles, g, p_offline);
  end if;

  -- 4. Serialize all scans of this vehicle, then re-read it under the lock.
  perform pg_advisory_xact_lock(hashtextextended(v.id, 0));
  select * into v from public.vehicles where id = v.id;
  if v.deleted_at is not null or v.token is distinct from p_token then
    return public._scan_denied('unregistered', null::public.vehicles, g, p_offline);
  end if;

  if v.status <> 'approved' then
    return public._scan_denied(v.status, v, g, p_offline);   -- pending | rejected | blocked
  end if;

  -- 5. Effective time. A client-supplied time (offline replay) is accepted only inside a bounded
  --    window (setting offline_max_age_hours, default 72); otherwise the server clock is used.
  v_max_age := make_interval(hours => coalesce(public._setting_text('offline_max_age_hours')::int, 72));
  v_time := case
    when p_scanned_at is not null
         and p_scanned_at between clock_timestamp() - v_max_age
                              and clock_timestamp() + interval '2 minutes'
    then p_scanned_at
    else clock_timestamp()
  end;

  -- 6. Validity window (in the site's timezone), evaluated at the time of the scan
  v_tz := coalesce(public._setting_text('timezone'), 'Asia/Manila');
  v_day := (v_time at time zone v_tz)::date;
  if v.valid_to is not null and v.valid_to < v_day then
    return public._scan_denied('expired', v, g, p_offline);
  end if;
  if v.valid_from is not null and v.valid_from > v_day then
    return public._scan_denied('not_yet_valid', v, g, p_offline);
  end if;

  -- 7. Previous movement, cooldown
  select * into prev from public.gate_logs
   where vehicle_id = v.id and deleted_at is null and scanned_at <= v_time
   order by scanned_at desc limit 1;

  v_cooldown := coalesce(public._setting_text('cooldown_seconds')::int, 5);
  if prev.id is not null and extract(epoch from (v_time - prev.scanned_at)) < v_cooldown then
    return public._scan_payload('duplicate', 'cooldown', v, g, prev.direction, null,
                                prev.scanned_at, prev.id);
  end if;

  -- 8. Direction. A new day starts with nobody inside, so only today's movements count.
  v_same_day := prev.id is not null and public.site_day(prev.scanned_at) = v_day;
  if g.direction_mode = 'in' then
    v_dir := 'IN';
  elsif g.direction_mode = 'out' then
    v_dir := 'OUT';
  elsif p_direction is not null then
    v_dir := p_direction;
  elsif p_can_ask and not p_offline and (
    (prev.direction = 'IN' and not v_same_day) or public._other_gate_out_of_contact(g.id)
  ) then
    -- Nothing is recorded: the scanner asks the guard and repeats the request with p_direction.
    return public._scan_payload('choose', 'choose_direction', v, g, null, null, null, null);
  else
    v_dir := case when v_same_day and prev.direction = 'IN' then 'OUT' else 'IN' end;
  end if;

  -- 8b. Anti-passback. Only one-way gates can refuse; at a two-way gate the guard has decided.
  v_warn := public._movement_warning(v_dir, prev.direction, v_same_day);
  if v_warn is not null and g.direction_mode in ('in', 'out')
     and coalesce(public._setting_text('anti_passback_mode'), 'warn') = 'block' then
    return public._scan_denied(v_warn, v, g, p_offline);
  end if;

  -- 9. Record the movement (the unique idempotency key guards against concurrent duplicates)
  begin
    insert into public.gate_logs (
      vehicle_id, gate_id, direction, result, warning, scanned_by, scanned_at,
      idempotency_key, created_by, source
    ) values (
      v.id, g.id, v_dir, case when v_warn is null then 'ok' else 'warning' end, v_warn,
      auth.uid(), v_time, p_idempotency_key, auth.uid(),
      case when p_offline then 'offline' else 'online' end
    ) returning * into lg;
  exception when unique_violation then
    select * into lg from public.gate_logs where idempotency_key = p_idempotency_key;
    if not found then raise; end if;
    return public._scan_payload(
      case when lg.result = 'warning' then 'warning' else 'ok' end,
      coalesce(lg.warning, 'ok'), v, g, lg.direction, lg.warning, lg.scanned_at, lg.id, true);
  end;

  -- 10. A scan that arrives late can change the warning of the movement after it, and only that one:
  --     a warning depends on nothing but the movement before. Directions are never changed.
  select * into nxt from public.gate_logs
   where vehicle_id = v.id and deleted_at is null and scanned_at > v_time
   order by scanned_at limit 1;
  if nxt.id is not null then
    nxt.warning := public._movement_warning(
      nxt.direction, v_dir, public.site_day(nxt.scanned_at) = v_day);
    update public.gate_logs
       set warning = nxt.warning,
           result = case when nxt.warning is null then 'ok' else 'warning' end
     where id = nxt.id and warning is distinct from nxt.warning;
  end if;

  return public._scan_payload(
    case when v_warn is null then 'ok' else 'warning' end,
    coalesce(v_warn, 'ok'), v, g, v_dir, v_warn, v_time, lg.id);
end;
$$;

revoke execute on function public.scan_vehicle(
  text, text, text, timestamptz, boolean, text, boolean) from public, anon;
grant execute on function public.scan_vehicle(
  text, text, text, timestamptz, boolean, text, boolean) to authenticated, service_role;
