-- Migration 18: checking passes offline.
--  * pass_list(): the reduced list of passes that a guard's phone keeps. No phone number, ID number,
--    photo path or QR token; the token is sent as a SHA-256 hash. After the first download only
--    changes are sent.
--  * pass_list_version: one row that staff may watch, so phones know when to ask for changes.
--  * gate_incidents: what guards decided offline that is not a normal movement.
--  * scan_vehicle accepts the guard's offline decision, and the token's hash for saved scans.
-- Calls in the old form keep working and are answered as before.

-- ------------------------------------------------------------------ token hash
create function public.token_hash(p_token text)
returns text
language sql
immutable
strict
set search_path = pg_catalog
as $$
  select encode(sha256(convert_to(p_token, 'utf8')), 'hex')
$$;
revoke execute on function public.token_hash(text) from public, anon, authenticated;
-- An index expression runs with the rights of whoever writes the row, and administrators edit
-- vehicles directly from the dashboard.
grant execute on function public.token_hash(text) to authenticated, service_role;

create index vehicles_token_hash_idx on public.vehicles (public.token_hash(token))
  where token is not null;

-- ------------------------------------------------------------------- versions
create table public.pass_list_version (
  id          text primary key default public.gen_ulid(),
  version     bigint not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  created_by  uuid
);
create unique index pass_list_version_single on public.pass_list_version ((true));
insert into public.pass_list_version default values;

create table public.pass_list_changes (
  id          text primary key default public.gen_ulid(),
  vehicle_id  text not null unique references public.vehicles (id),
  version     bigint not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  created_by  uuid
);
create index pass_list_changes_version_idx on public.pass_list_changes (version);

create trigger trg_pass_list_version_updated_at before update on public.pass_list_version
  for each row execute function public.set_updated_at();
create trigger trg_pass_list_changes_updated_at before update on public.pass_list_changes
  for each row execute function public.set_updated_at();

alter table public.pass_list_version enable row level security;
alter table public.pass_list_changes enable row level security;
revoke all on public.pass_list_version from anon, authenticated;
revoke all on public.pass_list_changes from anon, authenticated;
grant select on public.pass_list_version to authenticated;
create policy pass_list_version_select on public.pass_list_version for select to authenticated
  using (deleted_at is null and public.is_staff());

-- Whether a guard's phone should know this vehicle.
create function public._on_pass_list(p_vehicle public.vehicles)
returns boolean
language sql
immutable
as $$
  select coalesce(p_vehicle.status in ('approved', 'blocked')
                  and p_vehicle.token is not null and p_vehicle.deleted_at is null, false)
$$;

-- A new version is taken by updating the single row, not from a sequence: its lock makes versions
-- become visible in order, so a phone that asks "what changed since 7" can never miss number 6.
create function public.track_pass_list_change()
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
  update public.pass_list_version set version = version + 1 returning version into v_version;
  insert into public.pass_list_changes (vehicle_id, version, created_by)
  values (new.id, v_version, auth.uid())
  on conflict (vehicle_id) do update set version = excluded.version;
  return null;
end;
$$;
create trigger trg_vehicles_pass_list after insert or update on public.vehicles
  for each row execute function public.track_pass_list_change();

-- ------------------------------------------------------------------- pass_list
-- p_since: the version the phone has. Null, or a version this database never had, gives everything.
create function public.pass_list(p_since bigint default null)
returns jsonb
language plpgsql
stable  -- one snapshot for the version and the passes
security definer
set search_path = public
as $$
declare
  v_version bigint;
  v_full boolean;
  v_passes jsonb;
  v_removed jsonb;
begin
  if not public.is_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select version into v_version from public.pass_list_version;
  v_full := p_since is null or p_since > v_version;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', v.id, 'h', public.token_hash(v.token), 'plate', v.plate, 'owner', v.owner_name,
           'category', v.category, 'type', v.vehicle_type, 'color', v.color, 'status', v.status,
           'from', v.valid_from, 'to', v.valid_to)), '[]'::jsonb)
    into v_passes
    from public.vehicles v
   where v.status in ('approved', 'blocked') and v.token is not null and v.deleted_at is null
     and (v_full or v.id in (
       select c.vehicle_id from public.pass_list_changes c where c.version > p_since));

  if v_full then
    v_removed := '[]'::jsonb;
  else
    select coalesce(jsonb_agg(c.vehicle_id), '[]'::jsonb) into v_removed
      from public.pass_list_changes c
      join public.vehicles v on v.id = c.vehicle_id
     where c.version > p_since and not public._on_pass_list(v);
  end if;

  return jsonb_build_object(
    'version', v_version, 'full', v_full, 'server_time', clock_timestamp(),
    'timezone', coalesce(public._setting_text('timezone'), 'Asia/Manila'),
    'max_age_hours', coalesce(public._setting_text('offline_max_age_hours')::int, 72),
    'passes', v_passes, 'removed', v_removed);
end;
$$;
revoke execute on function public.pass_list(bigint) from public, anon;
grant execute on function public.pass_list(bigint) to authenticated, service_role;

-- ------------------------------------------------------------------- incidents
create table public.gate_incidents (
  id               text primary key default public.gen_ulid(),
  kind             text not null check (kind in ('let_through_invalid', 'turned_away')),
  code             text not null,  -- 'valid', or why the pass was refused
  vehicle_id       text references public.vehicles (id),
  gate_id          text references public.gates (id),
  direction        text check (direction in ('IN', 'OUT')),
  reported_by      uuid not null references public.profiles (id),
  happened_at      timestamptz not null,
  idempotency_key  text not null unique,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  created_by       uuid
);
create index gate_incidents_time_idx on public.gate_incidents (happened_at desc);

create trigger trg_gate_incidents_updated_at before update on public.gate_incidents
  for each row execute function public.set_updated_at();

alter table public.gate_incidents enable row level security;
revoke all on public.gate_incidents from anon, authenticated;
grant select on public.gate_incidents to authenticated;  -- written only by scan_vehicle
create policy gate_incidents_select on public.gate_incidents for select to authenticated
  using (deleted_at is null and public.is_admin());

alter publication supabase_realtime add table public.pass_list_version, public.gate_incidents;

-- --------------------------------------------------------------- scan messages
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
    when 'turned_away' then 'Turned away. Recorded.'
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

-- ---------------------------------------------------------- refusals, incidents
create function public._incident_payload(
  p_incident public.gate_incidents, p_vehicle public.vehicles, p_gate public.gates,
  p_replayed boolean
)
returns jsonb
language sql
immutable
as $$
  select case p_incident.kind
    when 'turned_away' then public._scan_payload('recorded', 'turned_away', p_vehicle, p_gate,
      null, null, p_incident.happened_at, null, p_replayed)
    else public._scan_payload('denied', p_incident.code, p_vehicle, p_gate,
      null, null, null, null, p_replayed)
  end
$$;

-- The end of every scan that is not a movement. Without a decision: denied, as before.
create function public._scan_refused(
  p_code text, p_vehicle public.vehicles, p_gate public.gates, p_offline boolean,
  p_decision text, p_direction text, p_key text, p_time timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  inc public.gate_incidents;
begin
  if p_decision is null then
    return public._scan_denied(p_code, p_vehicle, p_gate, p_offline);
  end if;
  insert into public.gate_incidents (
    kind, code, vehicle_id, gate_id, direction, reported_by, happened_at, idempotency_key, created_by
  ) values (
    case p_decision when 'turned_away' then 'turned_away' else 'let_through_invalid' end,
    p_code, p_vehicle.id, p_gate.id,
    case p_gate.direction_mode when 'in' then 'IN' when 'out' then 'OUT' else p_direction end,
    auth.uid(), p_time, p_key, auth.uid()
  )
  on conflict (idempotency_key) do nothing
  returning * into inc;
  if inc.id is null then
    select * into inc from public.gate_incidents where idempotency_key = p_key;
  elsif p_decision = 'let_through' then
    perform public._scan_denied(p_code, p_vehicle, p_gate, p_offline);  -- the audit trail, as before
  end if;
  return public._incident_payload(inc, p_vehicle, p_gate, false);
end;
$$;

revoke execute on function public._on_pass_list(public.vehicles) from public, anon, authenticated;
revoke execute on function public.track_pass_list_change() from public, anon, authenticated;
revoke execute on function public._incident_payload(
  public.gate_incidents, public.vehicles, public.gates, boolean) from public, anon, authenticated;
revoke execute on function public._scan_refused(
  text, public.vehicles, public.gates, boolean, text, text, text, timestamptz)
  from public, anon, authenticated;

-- --------------------------------------------- scan_vehicle (v5: offline decisions)
drop function public.scan_vehicle(text, text, text, timestamptz, boolean, text, boolean);

create or replace function public.scan_vehicle(
  p_token text,
  p_gate_id text,
  p_idempotency_key text,
  p_scanned_at timestamptz default null,  -- only for offline replay; bounded, see below
  p_offline boolean default false,         -- true when replayed from a device's offline queue
  p_direction text default null,           -- the guard's choice; used only at two-way gates
  p_can_ask boolean default false,         -- the scanner can show an IN / OUT question
  p_decision text default null             -- what the guard did offline: let_through | turned_away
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
  inc public.gate_incidents;
  v_token text;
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
  if p_decision is not null
     and (p_decision not in ('let_through', 'turned_away') or p_offline is not true) then
    raise exception 'invalid decision';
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

  -- 1b. The same for a request that ended as an incident.
  select * into inc from public.gate_incidents where idempotency_key = p_idempotency_key;
  if found then
    if inc.reported_by <> auth.uid() and not public.is_admin() then
      raise exception 'idempotency_conflict';
    end if;
    select * into v from public.vehicles where id = inc.vehicle_id;
    select * into g from public.gates where id = inc.gate_id;
    return public._incident_payload(inc, v, g, true);
  end if;

  -- 2. Effective time. A client-supplied time (offline replay) is accepted only inside a bounded
  --    window (setting offline_max_age_hours, default 72); otherwise the server clock is used.
  v_max_age := make_interval(hours => coalesce(public._setting_text('offline_max_age_hours')::int, 72));
  v_time := case
    when p_scanned_at is not null
         and p_scanned_at between clock_timestamp() - v_max_age
                              and clock_timestamp() + interval '2 minutes'
    then p_scanned_at
    else clock_timestamp()
  end;

  -- 3. Gate
  select * into g from public.gates where id = p_gate_id and deleted_at is null and active;
  if not found then
    return public._scan_refused('invalid_gate', null::public.vehicles, null::public.gates, p_offline,
      p_decision, p_direction, p_idempotency_key, v_time);
  end if;

  -- 3b. Guards may only scan at the gates an administrator assigned to them.
  if not public.is_admin() and not exists (
    select 1 from public.staff_gates sg
     where sg.profile_id = auth.uid() and sg.gate_id = g.id and sg.deleted_at is null
  ) then
    return public._scan_refused('invalid_gate', null::public.vehicles, g, p_offline,
      p_decision, p_direction, p_idempotency_key, v_time);
  end if;

  -- 4. Vehicle by token. A saved scan may carry the token's hash instead, so that a phone keeps no
  --    working QR codes. The hash is refused online: there only the QR itself counts.
  if p_offline and p_token ~ '^sha256:[0-9a-f]{64}$' then
    select * into v from public.vehicles
     where public.token_hash(token) = substr(p_token, 8) and token is not null
       and deleted_at is null;
  else
    select * into v from public.vehicles where token = p_token and deleted_at is null;
  end if;
  if not found then
    return public._scan_refused('unregistered', null::public.vehicles, g, p_offline,
      p_decision, p_direction, p_idempotency_key, v_time);
  end if;

  -- 5. Serialize all scans of this vehicle, then re-read it under the lock.
  v_token := v.token;
  perform pg_advisory_xact_lock(hashtextextended(v.id, 0));
  select * into v from public.vehicles where id = v.id;
  if p_scanned_at is null then
    v_time := clock_timestamp();  -- not from before the wait, or a scan just made could be missed
  end if;
  if v.deleted_at is not null or v.token is distinct from v_token then
    return public._scan_refused('unregistered', null::public.vehicles, g, p_offline,
      p_decision, p_direction, p_idempotency_key, v_time);
  end if;

  if v.status <> 'approved' then
    return public._scan_refused(v.status, v, g, p_offline,
      p_decision, p_direction, p_idempotency_key, v_time);   -- pending | rejected | blocked
  end if;

  -- 6. Validity window (in the site's timezone), evaluated at the time of the scan
  v_tz := coalesce(public._setting_text('timezone'), 'Asia/Manila');
  v_day := (v_time at time zone v_tz)::date;
  if v.valid_to is not null and v.valid_to < v_day then
    return public._scan_refused('expired', v, g, p_offline,
      p_decision, p_direction, p_idempotency_key, v_time);
  end if;
  if v.valid_from is not null and v.valid_from > v_day then
    return public._scan_refused('not_yet_valid', v, g, p_offline,
      p_decision, p_direction, p_idempotency_key, v_time);
  end if;

  -- 6b. The pass was valid, but the guard turned the vehicle away.
  if p_decision = 'turned_away' then
    return public._scan_refused('valid', v, g, p_offline,
      p_decision, p_direction, p_idempotency_key, v_time);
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

  -- 8b. Anti-passback. Only one-way gates can refuse; at a two-way gate the guard has decided. A
  --     vehicle that was already let through offline is recorded with the warning.
  v_warn := public._movement_warning(v_dir, prev.direction, v_same_day);
  if v_warn is not null and g.direction_mode in ('in', 'out') and p_decision is null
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
  text, text, text, timestamptz, boolean, text, boolean, text) from public, anon;
grant execute on function public.scan_vehicle(
  text, text, text, timestamptz, boolean, text, boolean, text) to authenticated, service_role;
