-- Migration 19: which gates are in contact with the server.
--  * gate_contacts: one row per gate and phone; an open scanner reports every 30 seconds.
--  * gate_states(): connected, no contact since..., or closed, for administrators.
--  * close_gate_contact(): an administrator closes a gate whose phone will not come back.
--  * While another gate has no contact its saved scans are unknown, so a two-way gate asks the guard
--    for IN or OUT instead of working it out.
-- Scanners that do not report yet keep working; their gates are shown as closed.

create table public.gate_contacts (
  id           text primary key default public.gen_ulid(),
  gate_id      text not null references public.gates (id),
  device_id    text not null,          -- a random id made by the browser, not a hardware id
  reported_by  uuid not null references public.profiles (id),
  last_seen    timestamptz not null default now(),
  closed_at    timestamptz,            -- set when the scanner closed properly
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  created_by   uuid,
  unique (gate_id, device_id)
);
create index gate_contacts_device_idx on public.gate_contacts (device_id);
create index gate_contacts_open_idx on public.gate_contacts (last_seen) where closed_at is null;

create trigger trg_gate_contacts_updated_at before update on public.gate_contacts
  for each row execute function public.set_updated_at();

alter table public.gate_contacts enable row level security;
revoke all on public.gate_contacts from anon, authenticated;
grant select on public.gate_contacts to authenticated;  -- written only by report_gate_contact
create policy gate_contacts_select on public.gate_contacts for select to authenticated
  using (deleted_at is null and public.is_admin());

create function public.report_gate_contact(
  p_gate_id text, p_device_id text, p_closed boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_device_id is null or p_device_id !~ '^[A-Za-z0-9_-]{16,64}$' then
    raise exception 'invalid device';
  end if;

  -- Closing needs no right to scan: the gate may have been taken away from this guard, or the
  -- account switched off, while the scanner was open. The device id is known to that phone only.
  if p_closed then
    update public.gate_contacts set closed_at = now()
     where device_id = p_device_id and gate_id = p_gate_id and closed_at is null;
    return;
  end if;

  if not public.is_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.gates g where g.id = p_gate_id and g.active and g.deleted_at is null
  ) or not (public.is_admin() or exists (
    select 1 from public.staff_gates sg
     where sg.profile_id = auth.uid() and sg.gate_id = p_gate_id and sg.deleted_at is null
  )) then
    raise exception 'invalid gate' using errcode = '42501';
  end if;

  insert into public.gate_contacts (gate_id, device_id, reported_by, created_by)
  values (p_gate_id, p_device_id, auth.uid(), auth.uid())
  on conflict (gate_id, device_id) do update
    set last_seen = now(), closed_at = null, reported_by = excluded.reported_by;
  -- One phone serves one gate at a time.
  update public.gate_contacts set closed_at = now()
   where device_id = p_device_id and gate_id <> p_gate_id and closed_at is null;
end;
$$;
revoke execute on function public.report_gate_contact(text, text, boolean) from public, anon;
grant execute on function public.report_gate_contact(text, text, boolean)
  to authenticated, service_role;

-- Every active gate at one moment, from that day's reports only. A phone that was never closed
-- counts as lost contact until midnight or until an administrator closes it, because the server
-- cannot tell a dead battery from a lost connection.
create function public._gate_states(p_at timestamptz)
returns table (gate_id text, state text, since timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select g.id,
         case when o.last_seen is null then 'closed'
              when o.last_seen > p_at - interval '90 seconds' then 'connected'
              else 'no_contact' end,
         case when o.last_seen <= p_at - interval '90 seconds' then o.last_seen end
    from public.gates g
    left join lateral (
      select max(c.last_seen) as last_seen from public.gate_contacts c
       where c.gate_id = g.id and c.closed_at is null and c.deleted_at is null
         and c.last_seen >= (select public.site_day(p_at)::timestamp
               at time zone coalesce(public._setting_text('timezone'), 'Asia/Manila'))
    ) o on true
   where g.active and g.deleted_at is null
$$;
revoke execute on function public._gate_states(timestamptz) from public, anon, authenticated;
grant execute on function public._gate_states(timestamptz) to service_role;

create function public.gate_states()
returns table (gate_id text, state text, since timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select s.gate_id, s.state, s.since from public._gate_states(now()) s;
end;
$$;
revoke execute on function public.gate_states() from public, anon;
grant execute on function public.gate_states() to authenticated, service_role;

-- For a phone that will not come back (dead battery, lost, broken). It counts again if it reports.
create function public.close_gate_contact(p_gate_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.gate_contacts set closed_at = now()
   where gate_id = p_gate_id and closed_at is null
     and last_seen <= now() - interval '90 seconds';
end;
$$;
revoke execute on function public.close_gate_contact(text) from public, anon;
grant execute on function public.close_gate_contact(text) to authenticated, service_role;

-- Used by scan_vehicle at two-way gates. Same signature and rights as in migration 17.
create or replace function public._other_gate_out_of_contact(p_gate_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public._gate_states(now()) s
     where s.state = 'no_contact' and s.gate_id <> p_gate_id
  )
$$;
