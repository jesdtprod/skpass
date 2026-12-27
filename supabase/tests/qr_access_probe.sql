-- Hosted functional probe. All records, audit entries, QR tokens and versions roll back.
begin;
create temp table access_probe_ids(id text primary key);
create temp table access_probe_gates(id text primary key);
grant select on access_probe_ids,access_probe_gates to authenticated;
do $setup$
declare a uuid; i int; v text;
begin
 select id into strict a from profiles where role='admin' and active and deleted_at is null order by id limit 1;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 for i in 1..2 loop
  insert into gates(name,code,direction_mode) values('QR access rollback probe','VF'||left(replace(gen_random_uuid()::text,'-',''),9),'in') returning id into v;
  insert into access_probe_gates values(v);
 end loop;
 for i in 1..3 loop
  insert into vehicles(category,plate,owner_name,phone,vehicle_type,access_level,host_name,purpose)
  values('visitor','VFY'||left(replace(gen_random_uuid()::text,'-',''),10),'QR access rollback probe','09170000000','car','regular','Validation','Rollback-only probe') returning id into v;
  insert into access_probe_ids values(v);
 end loop;
end $setup$;
set local role authenticated;
do $verify$
declare ids text[]; v_gate_ids text[]; v public.vehicles; r jsonb; ver bigint;
begin
 select array_agg(id order by id) into ids from access_probe_ids;
 select array_agg(id order by id) into v_gate_ids from access_probe_gates;
 r:=approve_vehicle_access(ids,'regular',array[v_gate_ids[1]],now()-interval '1 minute',now()+interval '1 hour');
 if (r->>'approved')::int<>3 then raise exception 'Batch approval failed'; end if;
 for v in select * from vehicles where id=any(ids) loop
  r:=scan_vehicle(v.token,v_gate_ids[2],gen_random_uuid()::text,p_direction=>'IN',p_can_ask=>true);
  if r->>'code'<>'wrong_gate' then raise exception 'Wrong-gate enforcement failed'; end if;
  r:=scan_vehicle(v.token,v_gate_ids[1],gen_random_uuid()::text,p_direction=>'IN',p_can_ask=>true);
  if r->>'result'<>'ok' then raise exception 'Assigned-gate scan failed'; end if;
 end loop;
 select version into ver from pass_list_version;
 perform set_vehicle_access(ids[1],'vvip','{}',now()-interval '1 minute',now()+interval '1 hour');
 r:=pass_list(ver);
 if r->>'access_version'<>'1' or jsonb_array_length(r->'passes')<>1 then raise exception 'Offline delta failed'; end if;
 select * into v from vehicles where id=ids[1];
 r:=scan_vehicle(v.token,v_gate_ids[2],gen_random_uuid()::text,p_scanned_at=>now()+interval '10 seconds',p_direction=>'IN',p_can_ask=>true);
 if r->>'result' not in ('ok','warning','duplicate') then raise exception 'VVIP access failed'; end if;
 update vehicles set status='blocked' where id=ids[1];
 r:=scan_vehicle(v.token,v_gate_ids[1],gen_random_uuid()::text,p_direction=>'IN');
 if r->>'code'<>'blocked' then raise exception 'VVIP blocked rule failed'; end if;
 update gates set active=false where id=v_gate_ids[2];
 r:=pass_list();
 if r->'enabled_gate_ids' ? v_gate_ids[2] then raise exception 'Disabled gate remains available offline'; end if;
end $verify$;
reset role;
rollback;
select count(*)::int as probe_records_remaining from vehicles where owner_name='QR access rollback probe';
