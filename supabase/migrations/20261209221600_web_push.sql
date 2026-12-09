create table public.push_subscriptions (
  endpoint text primary key check (char_length(endpoint) between 10 and 2048),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  subscription jsonb not null check (octet_length(subscription::text) <= 4096),
  updated_at timestamptz not null default now()
);

create index push_subscriptions_owner_idx on public.push_subscriptions (owner_id, updated_at desc);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select, delete on public.push_subscriptions to service_role;

alter table public.score_events add column push_claimed_at timestamptz;

create function public.ghost_push_subscribe(details jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  address text := details ->> 'endpoint';
begin
  if address is null or address not like 'https://%'
    or coalesce(char_length(details #>> '{keys,p256dh}'), 0) not between 50 and 128
    or coalesce(char_length(details #>> '{keys,auth}'), 0) not between 12 and 64 then
    raise exception 'Dieses Gerät konnte nicht für Push registriert werden.';
  end if;

  insert into public.push_subscriptions (endpoint, owner_id, subscription)
  values (address, auth.uid(), details)
  on conflict (endpoint) do update set owner_id = excluded.owner_id,
    subscription = excluded.subscription, updated_at = now();
end;
$$;

create function public.ghost_push_unsubscribe(address text) returns void
language sql security definer set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = address and owner_id = auth.uid();
$$;

create function public.ghost_claim_push(points_event uuid)
returns table (endpoint text, subscription jsonb, delta integer)
language sql security definer set search_path = ''
as $$
  with event as (
    update public.score_events
    set push_claimed_at = now()
    where id = points_event and push_claimed_at is null and created_at >= now() - interval '10 minutes'
    returning target_id, delta
  )
  select ps.endpoint, ps.subscription, event.delta from event
  join public.push_subscriptions ps on ps.owner_id = event.target_id
  order by ps.updated_at desc
  limit 8;
$$;

revoke all on function public.ghost_push_subscribe(jsonb), public.ghost_push_unsubscribe(text),
  public.ghost_claim_push(uuid) from public, anon, authenticated, service_role;
grant execute on function public.ghost_push_subscribe(jsonb), public.ghost_push_unsubscribe(text) to authenticated;
grant execute on function public.ghost_claim_push(uuid) to service_role;
