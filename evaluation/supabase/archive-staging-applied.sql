-- Staging only. Neither role may log in until dedicated runtime credentials are provisioned.
create role tec_archive_owner nologin nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role tec_archive_gateway nologin nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant tec_archive_owner, tec_archive_gateway to postgres;
grant create on database postgres to tec_archive_owner;
-- Archive-only evaluation. Separate schema and roles; internal protocol 2. Never expose the gateway role to clients.
-- Roles must be provisioned by the database administrator before running this file.

set role tec_archive_owner;
create schema tec_archive authorization tec_archive_owner;
revoke all on schema tec_archive from public;
create table tec_archive.accounts(owner_id uuid primary key, cursor bigint not null default 0);
create table tec_archive.records(owner_id uuid not null references tec_archive.accounts, record_id text not null, entry jsonb not null, primary key(owner_id,record_id));
create table tec_archive.receipts(owner_id uuid not null references tec_archive.accounts, device_id text not null, op_id text not null, operation jsonb not null, response jsonb not null, primary key(owner_id,device_id,op_id));
create table tec_archive.changes(owner_id uuid not null references tec_archive.accounts, cursor bigint not null, entry jsonb not null, primary key(owner_id,cursor));
-- Defense in depth: no direct gateway table access. Owner functions perform scope filtering.
alter table tec_archive.accounts enable row level security;
alter table tec_archive.records enable row level security;
alter table tec_archive.receipts enable row level security;
alter table tec_archive.changes enable row level security;

-- p_owner MUST be derived from verified identity by a trusted server.
-- The gateway must validate v1 domain invariants and verify canonical JS SHA-256 before calling.
-- No direct RPC grant to authenticated/anon. This is NOT a deployed auth implementation.
create function tec_archive.push(p_owner uuid, p_op jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare d text; o text; rid text; h text; b bigint; old_entry jsonb; old_op jsonb; answer jsonb; seq bigint; next_entry jsonb;
begin
  if p_owner is null or p_op is null or jsonb_typeof(p_op) <> 'object' or octet_length(p_op::text)>1048576
     or p_op->'protocol' is distinct from '2'::jsonb then raise exception 'invalid operation'; end if;
  d:=p_op->>'deviceId'; o:=p_op->>'opId'; rid:=p_op->>'recordId'; h:=p_op->>'hash';
  if coalesce(d,'') !~ '^[A-Za-z0-9_-]{1,200}$' or coalesce(o,'') !~ '^[A-Za-z0-9_-]{1,200}$'
     or coalesce(rid,'') !~ '^[A-Za-z0-9_-]{1,200}$' or coalesce(h,'') !~ '^[a-f0-9]{64}$'
     or jsonb_typeof(p_op->'baseRevision') is distinct from 'number'
     or coalesce(p_op->>'baseRevision','') !~ '^[0-9]{1,16}$'
     or jsonb_typeof(p_op->'record') is distinct from 'object'
     or p_op->'record'->>'id' is distinct from rid
     or p_op->'record'->>'status' is distinct from 'completed'
     or p_op->'record'->'archiveVersion' is distinct from '1'::jsonb
     or jsonb_typeof(p_op->'record'->'record') is distinct from 'object'
     or p_op->'record'->'record'->>'id' is distinct from rid
     or coalesce(jsonb_typeof(p_op->'record'->'trial'),'missing') not in ('object','null')
     or (p_op - array['protocol','deviceId','opId','recordId','hash','baseRevision','record']) <> '{}'::jsonb
     then raise exception 'invalid operation'; end if;
  b:=(p_op->>'baseRevision')::bigint;
  if b>9007199254740991 then raise exception 'invalid revision'; end if;
  insert into tec_archive.accounts(owner_id) values(p_owner) on conflict do nothing;
  -- A per-user lock serializes receipt, CAS, and cursor allocation within one transaction.
  select cursor into seq from tec_archive.accounts where owner_id=p_owner for update;
  select operation,response into old_op,answer from tec_archive.receipts where owner_id=p_owner and device_id=d and op_id=o;
  if found then
    if old_op is distinct from p_op then raise exception 'operation ID reuse'; end if;
    return answer;
  end if;
  select entry into old_entry from tec_archive.records where owner_id=p_owner and record_id=rid;
  if old_entry is not null and old_entry->'record'=p_op->'record' then
    if old_entry->>'hash' is distinct from h then raise exception 'hash mismatch'; end if;
    answer:=jsonb_build_object('status','identical','entry',old_entry);
  elsif old_entry is not null and old_entry->>'hash'=h then
    raise exception 'hash collision or invalid hash';
  elsif coalesce((old_entry->>'revision')::bigint,0)<>b
    or (old_entry is not null and old_entry->'record'->'trial' is distinct from 'null'::jsonb
        and old_entry->'record'->'trial' is distinct from p_op->'record'->'trial') then
    answer:=jsonb_build_object('status','conflict','entry',old_entry);
  else
    if seq>=9007199254740991 or b>=9007199254740991 then raise exception 'cursor or revision exhausted'; end if;
    seq:=seq+1;
    next_entry:=jsonb_build_object('recordId',rid,'revision',b+1,'hash',h,'record',p_op->'record','cursor',seq);
    update tec_archive.accounts set cursor=seq where owner_id=p_owner;
    insert into tec_archive.records(owner_id,record_id,entry) values(p_owner,rid,next_entry)
      on conflict(owner_id,record_id) do update set entry=excluded.entry;
    insert into tec_archive.changes values(p_owner,seq,next_entry);
    answer:=jsonb_build_object('status','applied','entry',next_entry);
  end if;
  insert into tec_archive.receipts values(p_owner,d,o,p_op,answer);
  return answer;
end $$;
create function tec_archive.pull(p_owner uuid,p_cursor bigint default 0,p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare head bigint; page jsonb; tail bigint;
begin
  if p_owner is null or p_cursor is null or p_cursor<0 or p_limit is null or p_limit not between 1 and 500 then raise exception 'invalid page'; end if;
  select coalesce((select cursor from tec_archive.accounts where owner_id=p_owner),0) into head;
  if p_cursor>head then raise exception 'invalid cursor'; end if;
  select coalesce(jsonb_agg(entry order by cursor),'[]'::jsonb),coalesce(max(cursor),p_cursor) into page,tail
    from (select cursor,entry from tec_archive.changes where owner_id=p_owner and cursor>p_cursor order by cursor limit p_limit) q;
  return jsonb_build_object('changes',page,'cursor',tail,'hasMore',tail<head);
end $$;
revoke all on all tables in schema tec_archive from public,tec_archive_gateway;
revoke all on all functions in schema tec_archive from public;
grant usage on schema tec_archive to tec_archive_gateway;
grant execute on function tec_archive.push(uuid,jsonb),tec_archive.pull(uuid,bigint,integer) to tec_archive_gateway;
reset role;

revoke create on database postgres from tec_archive_owner;
set role tec_archive_owner;
revoke all on schema tec_archive from anon, authenticated, service_role;
revoke all on all tables in schema tec_archive from anon, authenticated, service_role;
revoke all on all functions in schema tec_archive from anon, authenticated, service_role;
reset role;
