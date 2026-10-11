create schema if not exists vaultly_private;
revoke all on schema vaultly_private from public, anon, authenticated;
grant usage on schema vaultly_private to service_role;

create table vaultly_private.receipt_scans (
  request_id uuid primary key,
  user_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  lease_until timestamptz not null default clock_timestamp() + interval '90 seconds',
  status text not null default 'reserved' check (status in ('reserved','success','error','cancelled')),
  submitted boolean not null default true,
  duration_ms integer, input_tokens integer, output_tokens integer, estimated_cost numeric(14,8)
);
create index receipt_scans_created_idx on vaultly_private.receipt_scans(created_at);
create index receipt_scans_user_created_idx on vaultly_private.receipt_scans(user_id,created_at);
alter table vaultly_private.receipt_scans enable row level security;
revoke all on vaultly_private.receipt_scans from public, anon, authenticated;
grant select, insert, update on vaultly_private.receipt_scans to service_role;

create function public.reserve_receipt_scan(p_user_id uuid, p_request_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_day timestamptz := date_trunc('day', v_now at time zone 'UTC') at time zone 'UTC';
  v_user integer; v_global integer; v_active integer;
begin
  perform pg_advisory_xact_lock(834751982);
  select count(*) into v_user from vaultly_private.receipt_scans where user_id=p_user_id and created_at>=v_day and created_at<v_day+interval '1 day' and submitted;
  select count(*) into v_global from vaultly_private.receipt_scans where created_at>=v_day and created_at<v_day+interval '1 day' and submitted;
  if v_user>=10 or v_global>=100 then
    return jsonb_build_object('allowed',false,'code','limit','remaining',greatest(0,least(10-v_user,100-v_global)),'reset_at',v_day+interval '1 day');
  end if;
  select count(*) into v_active from vaultly_private.receipt_scans where status='reserved' and lease_until>v_now;
  if v_active>=3 or exists(select 1 from vaultly_private.receipt_scans where user_id=p_user_id and status='reserved' and lease_until>v_now) then
    return jsonb_build_object('allowed',false,'code','busy','remaining',least(10-v_user,100-v_global),'reset_at',v_day+interval '1 day');
  end if;
  insert into vaultly_private.receipt_scans(request_id,user_id,created_at,lease_until) values(p_request_id,p_user_id,v_now,v_now+interval '90 seconds');
  return jsonb_build_object('allowed',true,'remaining',least(9-v_user,99-v_global),'reset_at',v_day+interval '1 day');
end $$;

create function public.finish_receipt_scan(p_request_id uuid, p_status text, p_submitted boolean, p_duration_ms integer, p_input_tokens integer, p_output_tokens integer, p_cost numeric)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if p_status not in ('success','error','cancelled') then raise exception 'Invalid scan status'; end if;
  perform pg_advisory_xact_lock(834751982);
  update vaultly_private.receipt_scans set status=p_status, submitted=p_submitted,
    duration_ms=p_duration_ms, input_tokens=p_input_tokens, output_tokens=p_output_tokens, estimated_cost=p_cost,
    lease_until=clock_timestamp()
    where request_id=p_request_id and status='reserved';
end $$;

revoke all on function public.reserve_receipt_scan(uuid,uuid) from public,anon,authenticated;
revoke all on function public.finish_receipt_scan(uuid,text,boolean,integer,integer,integer,numeric) from public,anon,authenticated;
grant execute on function public.reserve_receipt_scan(uuid,uuid) to service_role;
grant execute on function public.finish_receipt_scan(uuid,text,boolean,integer,integer,integer,numeric) to service_role;
