\set ON_ERROR_STOP on
begin;

insert into auth.users (id, raw_user_meta_data) values
  ('00000000-0000-4000-8000-000000000001', '{"display_name":"Prüfprofil 1"}'),
  ('00000000-0000-4000-8000-000000000002', '{"display_name":"Prüfprofil 2"}'),
  ('00000000-0000-4000-8000-000000000003', '{"display_name":"Prüfprofil 3"}');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select set_config('ghost_test.invite', public.ghost_invite()::text, true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);

do $$
declare
  pair_id uuid;
begin
  pair_id := public.ghost_accept(current_setting('ghost_test.invite')::uuid);
  if pair_id <> public.ghost_accept(current_setting('ghost_test.invite')::uuid) then
    raise exception 'Invite retry must return the same friendship';
  end if;
  perform public.ghost_score(pair_id, 100, 'Ein Grund', '10000000-0000-4000-8000-000000000001');
  perform public.ghost_score(pair_id, 100, 'Ein Grund', '10000000-0000-4000-8000-000000000001');
  perform public.ghost_score(pair_id, -25, 'War lieb', '10000000-0000-4000-8000-000000000002');
  perform public.ghost_checkin('low', 'Privat', false, '20000000-0000-4000-8000-000000000001');
  perform public.ghost_checkin('good', 'Geteilt', true, '20000000-0000-4000-8000-000000000002');
  if (public.ghost_board() #>> '{friends,0,outgoing}')::int is distinct from 75 then
    raise exception 'Outgoing points or retry behavior incorrect';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
do $$
begin
  if (public.ghost_board() #>> '{friends,0,incoming}')::int is distinct from 75
      or public.ghost_board() #>> '{friends,0,status,note}' is distinct from 'Geteilt'
      or exists (select from public.checkins) then
    raise exception 'Board sharing or journal privacy incorrect';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000003', true);
do $$
begin
  if exists (select from public.friendships) or exists (select from public.score_events)
      or exists (select from public.statuses) or exists (select from public.checkins)
      or (select count(*) from public.profiles) <> 1 then
    raise exception 'Prüfprofil 3 can read a private row';
  end if;
  begin
    perform public.ghost_accept(current_setting('ghost_test.invite')::uuid);
    raise exception 'Expected consumed invite to fail' using errcode = 'P0002';
  exception when raise_exception then
    null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select public.ghost_push_subscribe(jsonb_build_object(
  'endpoint', 'https://fcm.googleapis.com/fcm/send/ghosted-test',
  'keys', jsonb_build_object('p256dh', repeat('a', 87), 'auth', repeat('b', 22))
));
select set_config('ghost_test.score', (select id::text from public.score_events where delta = 100), true);

do $$
begin
  if has_table_privilege('public.push_subscriptions', 'select')
      or has_function_privilege('public.ghost_claim_push(uuid)', 'execute') then
    raise exception 'Push addresses are exposed to browser clients';
  end if;
end;
$$;

set local role service_role;
do $$
begin
  if (select count(*) from public.ghost_claim_push(current_setting('ghost_test.score')::uuid)) <> 1
      or (select count(*) from public.ghost_claim_push(current_setting('ghost_test.score')::uuid)) <> 0 then
    raise exception 'Push dispatch must be claimed once only';
  end if;
end;
$$;

rollback;
