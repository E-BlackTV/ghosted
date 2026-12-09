create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 24),
  avatar smallint not null default 0 check (avatar between 0 and 4)
);

create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  member_low uuid not null references public.profiles(id) on delete cascade,
  member_high uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (member_low < member_high),
  unique (member_low, member_high)
);

create index friendships_member_high_idx on public.friendships (member_high);

create table public.ghost_invites (
  code uuid primary key default gen_random_uuid(),
  issuer uuid not null references public.profiles(id) on delete cascade,
  redeemed_by uuid references public.profiles(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days'
);

create table public.score_events (
  id uuid primary key default gen_random_uuid(),
  friendship_id uuid not null references public.friendships(id) on delete cascade,
  actor_id uuid not null references public.profiles(id) on delete cascade,
  target_id uuid not null references public.profiles(id) on delete cascade,
  delta integer not null check (delta between -999 and 999 and delta <> 0),
  reason text not null check (char_length(btrim(reason)) between 1 and 100),
  nonce uuid not null,
  created_at timestamptz not null default now(),
  check (actor_id <> target_id),
  unique (actor_id, nonce)
);

create index score_events_friend_created_idx on public.score_events (friendship_id, created_at desc);
create index score_events_target_idx on public.score_events (target_id, created_at desc);

create table public.checkins (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  mood text not null check (mood in ('great', 'good', 'okay', 'low', 'rough')),
  note text not null default '' check (char_length(note) <= 180),
  shared boolean not null default false,
  created_at timestamptz not null default now(),
  nonce uuid not null,
  unique (owner_id, nonce)
);

create index checkins_owner_created_idx on public.checkins (owner_id, created_at desc);

create table public.statuses (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  mood text check (mood in ('great', 'good', 'okay', 'low', 'rough')),
  note text not null default '' check (char_length(note) <= 180),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.ghost_invites enable row level security;
alter table public.score_events enable row level security;
alter table public.checkins enable row level security;
alter table public.statuses enable row level security;

revoke all on public.profiles, public.friendships, public.ghost_invites,
  public.score_events, public.checkins, public.statuses from public, anon, authenticated;
grant select on public.profiles, public.friendships, public.score_events,
  public.checkins, public.statuses to authenticated;

create policy "Own friendships" on public.friendships for select to authenticated
  using ((select auth.uid()) in (member_low, member_high));

create policy "Own and friends' profiles" on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1 from public.friendships
      where (member_low = (select auth.uid()) and member_high = profiles.id)
         or (member_high = (select auth.uid()) and member_low = profiles.id)
    )
  );

create policy "Own points history" on public.score_events for select to authenticated
  using ((select auth.uid()) in (actor_id, target_id));

create policy "Own journal" on public.checkins for select to authenticated
  using (owner_id = (select auth.uid()));

create policy "Own and friends' shared statuses" on public.statuses for select to authenticated
  using (
    owner_id = (select auth.uid())
    or exists (
      select 1 from public.friendships
      where (member_low = (select auth.uid()) and member_high = statuses.owner_id)
         or (member_high = (select auth.uid()) and member_low = statuses.owner_id)
    )
  );

create function public.ghost_new_profile() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, name, avatar)
  values (
    new.id,
    coalesce(nullif(left(btrim(new.raw_user_meta_data ->> 'display_name'), 24), ''), 'Geist'),
    get_byte(uuid_send(new.id), 0) % 5
  );
  return new;
end;
$$;

revoke all on function public.ghost_new_profile() from public, anon, authenticated;
create trigger ghost_create_profile after insert on auth.users
  for each row execute function public.ghost_new_profile();

create function public.ghost_invite() returns uuid
language sql security definer set search_path = ''
as $$
  insert into public.ghost_invites (issuer) values (auth.uid()) returning code;
$$;

create function public.ghost_accept(invite_code uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  invitation public.ghost_invites;
  friendship uuid;
begin
  if me is null then raise exception 'Anmeldung erforderlich'; end if;

  select * into invitation from public.ghost_invites where code = invite_code for update;
  if not found or (invitation.redeemed_by is not null and invitation.redeemed_by <> me)
      or (invitation.expires_at <= now() and invitation.redeemed_by is null) then
    raise exception 'Dieser Einladungslink ist abgelaufen oder wurde schon verwendet.';
  end if;
  if invitation.issuer = me then
    raise exception 'Das ist dein eigener Link. Schick ihn an deinen Freund oder deine Freundin.';
  end if;

  insert into public.friendships (member_low, member_high)
  values (least(me, invitation.issuer), greatest(me, invitation.issuer))
  on conflict (member_low, member_high) do nothing;

  select id into friendship from public.friendships
  where member_low = least(me, invitation.issuer) and member_high = greatest(me, invitation.issuer);

  update public.ghost_invites set redeemed_by = me where code = invite_code and redeemed_by is null;
  return friendship;
end;
$$;

create function public.ghost_score(pair_id uuid, points integer, message text, request_id uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  friend uuid;
  event_id uuid;
begin
  select case when member_low = me then member_high else member_low end into friend
  from public.friendships where id = pair_id and me in (member_low, member_high);

  if friend is null then raise exception 'Diese Freundschaft ist nicht verfügbar.'; end if;
  if points is null or points = 0 or abs(points::bigint) > 999 then
    raise exception 'Wähle zwischen 1 und 999 Punkten.';
  end if;
  if message is null or char_length(btrim(message)) not between 1 and 100 then
    raise exception 'Gib einen Grund mit höchstens 100 Zeichen an.';
  end if;

  insert into public.score_events (friendship_id, actor_id, target_id, delta, reason, nonce)
  values (pair_id, me, friend, points, btrim(message), request_id)
  on conflict (actor_id, nonce) do nothing
  returning id into event_id;

  if event_id is null then
    select id into event_id from public.score_events
    where actor_id = me and nonce = request_id;
  end if;
  return event_id;
end;
$$;

create function public.ghost_checkin(feeling text, message text, share boolean, request_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  entry public.checkins;
begin
  insert into public.checkins (owner_id, mood, note, shared, nonce)
  values (auth.uid(), feeling, btrim(coalesce(message, '')), share, request_id)
  on conflict (owner_id, nonce) do nothing
  returning * into entry;

  if entry.shared then
    insert into public.statuses (owner_id, mood, note, created_at)
    values (entry.owner_id, entry.mood, entry.note, entry.created_at)
    on conflict (owner_id) do update
      set mood = excluded.mood, note = excluded.note, created_at = excluded.created_at
      where public.statuses.created_at <= excluded.created_at;
  end if;
end;
$$;

create function public.ghost_hide_status() returns void
language sql security definer set search_path = ''
as $$
  update public.statuses set mood = null, note = '', created_at = now()
  where owner_id = auth.uid() and mood is not null;
$$;

create function public.ghost_board() returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with me as (select auth.uid() as id),
  pairs as (
    select f.id, f.created_at, case when f.member_low = me.id then f.member_high else f.member_low end as friend_id
    from public.friendships f cross join me where me.id in (f.member_low, f.member_high)
  ),
  recent_events as (
    select id, friendship_id, actor_id, target_id, delta, reason, created_at
    from public.score_events order by created_at desc, id desc limit 100
  ),
  recent_journal as (
    select id, mood, note, shared, created_at from public.checkins order by created_at desc, id desc limit 50
  )
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from public.profiles p where p.id = me.id),
    'friends', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', pairs.id, 'profile', to_jsonb(p),
          'outgoing', points.outgoing, 'incoming', points.incoming,
          'status', case when s.mood is not null then to_jsonb(s) end
        ) order by pairs.created_at, pairs.id
      )
      from pairs
      join public.profiles p on p.id = pairs.friend_id
      left join public.statuses s on s.owner_id = p.id
      cross join lateral (
        select coalesce(sum(e.delta) filter (where e.actor_id = me.id), 0) as outgoing,
               coalesce(sum(e.delta) filter (where e.target_id = me.id), 0) as incoming
        from public.score_events e where e.friendship_id = pairs.id
      ) points
    ), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc, e.id desc) from recent_events e), '[]'::jsonb),
    'journal', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc, c.id desc) from recent_journal c), '[]'::jsonb),
    'status', (select to_jsonb(s) from public.statuses s where s.owner_id = me.id and s.mood is not null)
  ) from me;
$$;

revoke all on function public.ghost_invite(), public.ghost_accept(uuid),
  public.ghost_score(uuid, integer, text, uuid), public.ghost_checkin(text, text, boolean, uuid),
  public.ghost_hide_status(), public.ghost_board() from public, anon, authenticated;
grant execute on function public.ghost_invite(), public.ghost_accept(uuid),
  public.ghost_score(uuid, integer, text, uuid), public.ghost_checkin(text, text, boolean, uuid),
  public.ghost_hide_status(), public.ghost_board() to authenticated;

alter publication supabase_realtime add table public.friendships, public.score_events, public.statuses;
