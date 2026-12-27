-- Central level policies. Existing NULL-level passes keep their prior access.
insert into public.settings(key,value) values('qr_access_policies','{}'::jsonb) on conflict(key) do nothing;

create or replace function public.validate_vehicle_access() returns trigger language plpgsql
set search_path = public as $$
declare policy jsonb;
begin
  if new.access_level is null then return new; end if;
  -- Blocking an existing pass must remain possible even after a gate has been disabled.
  if tg_op='UPDATE' and new.status='blocked' and old.status in ('approved','blocked')
    and (new.access_level,new.allowed_gate_ids,new.access_valid_from,new.access_valid_until)
      is not distinct from (old.access_level,old.allowed_gate_ids,old.access_valid_from,old.access_valid_until)
    then return new; end if;
  -- A configured level always wins over any individual gate list sent by an old client.
  select value->new.access_level into policy from public.settings where key='qr_access_policies' and deleted_at is null;
  if new.access_level <> 'vvip' and jsonb_typeof(policy->'gate_ids')='array' then
    new.allowed_gate_ids := array(select jsonb_array_elements_text(policy->'gate_ids'));
  end if;

  if tg_op = 'UPDATE' and (new.access_level,new.allowed_gate_ids,new.status,new.access_valid_from,new.access_valid_until)
    is not distinct from (old.access_level,old.allowed_gate_ids,old.status,old.access_valid_from,old.access_valid_until)
    then return new; end if;
  if new.status in ('approved','blocked') then
    if new.access_level <> 'vvip' and cardinality(new.allowed_gate_ids) = 0 then
      raise exception 'Select at least one allowed gate';
    end if;
    if exists (select 1 from unnest(new.allowed_gate_ids) as assigned(gate_id) where not exists (
      select 1 from public.gates g where g.id=assigned.gate_id and g.active and g.deleted_at is null)) then
      raise exception 'Allowed gates must be enabled gates';
    end if;
    if new.category='visitor' and (tg_op='INSERT' or old.access_level is null or old.status not in ('approved','blocked')
      or (new.access_valid_from,new.access_valid_until) is distinct from (old.access_valid_from,old.access_valid_until)) then
      if new.access_valid_from is null or new.access_valid_until is null then
        raise exception 'Set the visitor start and expiry date and time';
      end if;
      if new.access_valid_until-new.access_valid_from > make_interval(days =>
        coalesce(public._setting_text('visitor_max_days')::int,30)) then
        raise exception 'Visitor validity exceeds the configured maximum';
      end if;
    end if;
  end if;
  if new.access_level='vvip' then new.allowed_gate_ids := '{}'; end if;
  return new;
end $$;

-- One transaction updates the policy and every issued pass with that level.
create function public.set_access_level_gates(p_level text,p_gate_ids text[])
returns jsonb language plpgsql security definer set search_path=public as $$
declare ids text[]; changed int;
begin
  perform public._require_admin();
  if p_level is null or p_level not in ('regular','vip') then
    raise exception 'Only Regular and VIP have assigned gates; VVIP uses all enabled gates';
  end if;
  select array_agg(distinct id order by id) into ids from unnest(p_gate_ids) id;
  if coalesce(cardinality(ids),0)=0 then raise exception 'Select at least one enabled gate'; end if;
  if exists(select 1 from unnest(ids) as assigned(gate_id) where not exists(
    select 1 from public.gates g where g.id=assigned.gate_id and g.active and g.deleted_at is null)) then
    raise exception 'Select enabled gates only';
  end if;
  -- Serialize policy changes. The subsequent trigger reads this same committed policy.
  update public.settings set value=jsonb_set(value,array[p_level],jsonb_build_object('gate_ids',to_jsonb(ids)))
    where key='qr_access_policies' and deleted_at is null;
  if not found then raise exception 'Access level configuration is unavailable'; end if;
  update public.vehicles set allowed_gate_ids=ids
    where access_level=p_level and status in ('approved','blocked') and deleted_at is null
      and allowed_gate_ids is distinct from ids;
  get diagnostics changed=row_count;
  return jsonb_build_object('level',p_level,'gate_ids',ids,'updated_passes',changed);
end $$;
revoke all on function public.set_access_level_gates(text,text[]) from public,anon;
grant execute on function public.set_access_level_gates(text,text[]) to authenticated,service_role;
notify pgrst,'reload schema';


-- Resolve the current level policy at scan time; copied per-pass lists remain cache metadata.
create function public._qr_gate_ids(v public.vehicles) returns text[] language sql stable security definer set search_path=public as $$
 select coalesce((select array(select jsonb_array_elements_text(value->v.access_level->'gate_ids'))
   from public.settings where key='qr_access_policies' and deleted_at is null
     and jsonb_typeof(value->v.access_level->'gate_ids')='array'),v.allowed_gate_ids)
$$;
revoke all on function public._qr_gate_ids(public.vehicles) from public,anon;
grant execute on function public._qr_gate_ids(public.vehicles) to authenticated,service_role;

create function public.track_qr_policy_change() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.key<>'qr_access_policies' then return null; end if;
 if tg_op='UPDATE' and new.value is not distinct from old.value then return null; end if;
 update public.pass_list_version set version=version+1 where id=(select id from public.pass_list_version);
 return null;
end $$;
create trigger trg_qr_policy_change after insert or update on public.settings for each row execute function public.track_qr_policy_change();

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

  if v.access_valid_until is not null and v_time >= v.access_valid_until then
    return public._scan_refused('expired',v,g,p_offline,p_decision,p_direction,p_idempotency_key,v_time);
  end if;
  if v.access_valid_from is not null and v_time < v.access_valid_from then
    return public._scan_refused('not_yet_valid',v,g,p_offline,p_decision,p_direction,p_idempotency_key,v_time);
  end if;
  if v.access_level is not null and v.access_level <> 'vvip' and not (g.id=any(public._qr_gate_ids(v))) then
    return public._scan_refused('wrong_gate',v,g,p_offline,p_decision,p_direction,p_idempotency_key,v_time);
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

create or replace function public._scan_payload(
  p_result text, p_code text, p_vehicle public.vehicles, p_gate public.gates,
  p_direction text, p_warning text, p_scanned_at timestamptz, p_log_id text,
  p_replayed boolean default false
)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'result', p_result,
    'code', p_code,
    'message', public._scan_message(p_code, p_result, p_direction),
    'direction', p_direction,
    'warning', p_warning,
    'scanned_at', p_scanned_at,
    'log_id', p_log_id,
    'replayed', p_replayed,
    'gate', case when p_gate.id is null then null else jsonb_build_object(
      'id', p_gate.id, 'code', p_gate.code, 'name', p_gate.name) end,
    'vehicle', case when p_vehicle.id is null then null else jsonb_build_object(
      'id', p_vehicle.id, 'plate', p_vehicle.plate, 'owner_name', p_vehicle.owner_name,
      'category', p_vehicle.category, 'vehicle_type', p_vehicle.vehicle_type,
      'color', p_vehicle.color, 'photo_path', p_vehicle.photo_path,
      'host_name', p_vehicle.host_name, 'valid_from', p_vehicle.valid_from,
      'valid_to', p_vehicle.valid_to,'access_level',p_vehicle.access_level,'allowed_gate_ids',public._qr_gate_ids(p_vehicle),'access_valid_from',p_vehicle.access_valid_from,'access_valid_until',p_vehicle.access_valid_until) end
  )
$$;

create or replace function public.pass_list(p_since bigint default null)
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
           'from', v.valid_from, 'to', v.valid_to, 'access_level',v.access_level,'gate_ids',public._qr_gate_ids(v),'starts_at',v.access_valid_from,'ends_at',v.access_valid_until)), '[]'::jsonb)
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
    'access_level_policies',coalesce((select value from public.settings where key='qr_access_policies' and deleted_at is null),'{}'::jsonb),'access_version',1,'enabled_gate_ids',(select coalesce(jsonb_agg(id),'[]'::jsonb) from public.gates where active and deleted_at is null), 'version', v_version, 'full', v_full, 'server_time', clock_timestamp(),
    'timezone', coalesce(public._setting_text('timezone'), 'Asia/Manila'),
    'max_age_hours', coalesce(public._setting_text('offline_max_age_hours')::int, 72),
    'passes', v_passes, 'removed', v_removed);
end;
$$;

notify pgrst,'reload schema';
