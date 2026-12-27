-- Hosted central-policy probe. Uses a level with no live registrations; everything rolls back.
begin;
create temp table level_probe_config(level text);
create temp table level_probe_ids(id text primary key,token text);
create temp table level_probe_gates(id text primary key);
grant select on level_probe_config,level_probe_gates to authenticated;
grant select,update on level_probe_ids to authenticated;
do $setup$
declare a uuid; lvl text; i int; v text;
begin
 select id into strict a from profiles where role='admin' and active and deleted_at is null order by id limit 1;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 select candidate into lvl from (values('regular'),('vip')) c(candidate)
  where not exists(select 1 from vehicles where access_level=c.candidate and deleted_at is null) limit 1;
 if lvl is null then raise exception 'No unused access level: use isolated tests instead of changing live passes'; end if;
 insert into level_probe_config values(lvl);
 for i in 1..2 loop
  insert into gates(name,code,direction_mode) values('Central policy rollback probe','CF'||left(replace(gen_random_uuid()::text,'-',''),9),'in') returning id into v;
  insert into level_probe_gates values(v);
  insert into vehicles(category,plate,owner_name,phone,vehicle_type,access_level)
  values('employee','CFG'||left(replace(gen_random_uuid()::text,'-',''),10),'Central policy rollback probe','09170000000','car',lvl) returning id into v;
  insert into level_probe_ids(id) values(v);
 end loop;
end $setup$;
set local role authenticated;
do $verify$
declare lvl text; ids text[]; v_gate_ids text[]; pass_row public.vehicles; r jsonb; version_before bigint;
begin
 select level into lvl from level_probe_config;
 select array_agg(id order by id) into ids from level_probe_ids;
 select array_agg(id order by id) into v_gate_ids from level_probe_gates;
 perform set_access_level_gates(lvl,array[v_gate_ids[1]]);
 perform approve_vehicle_access(ids,lvl,array[v_gate_ids[2]]);
 if exists(select 1 from vehicles where id=any(ids) and allowed_gate_ids<>array[v_gate_ids[1]]) then raise exception 'Approval did not use central policy'; end if;
 update level_probe_ids p set token=v.token from vehicles v where v.id=p.id;
 select version into version_before from pass_list_version;
 r:=set_access_level_gates(lvl,array[v_gate_ids[2]]);
 if (r->>'updated_passes')::int<>2 then raise exception 'Not every issued pass was updated'; end if;
 if exists(select 1 from vehicles v join level_probe_ids p on p.id=v.id where v.token<>p.token or v.allowed_gate_ids<>array[v_gate_ids[2]]) then raise exception 'Tokens or global assignments changed incorrectly'; end if;
 r:=pass_list(version_before);
 if jsonb_array_length(r->'passes')<>2 or not (r->'access_level_policies'->lvl->'gate_ids' ? v_gate_ids[2]) then raise exception 'Offline policy update failed'; end if;
 for pass_row in select * from vehicles where id=any(ids) loop
  r:=scan_vehicle(pass_row.token,v_gate_ids[1],gen_random_uuid()::text,p_direction=>'IN');
  if r->>'code'<>'wrong_gate' then raise exception 'Old policy still allowed'; end if;
  r:=scan_vehicle(pass_row.token,v_gate_ids[2],gen_random_uuid()::text,p_direction=>'IN');
  if r->>'result'<>'ok' then raise exception 'New policy not allowed'; end if;
 end loop;
end $verify$;
reset role;
rollback;
select count(*)::int as probe_records_remaining from vehicles where owner_name='Central policy rollback probe';
