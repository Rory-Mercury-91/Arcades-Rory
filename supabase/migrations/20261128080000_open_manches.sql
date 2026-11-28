-- Une manche à la fois : on n'en programme plus le nombre, on enchaîne à la fin.

create or replace function arcade.bac_open(
  p_humans integer,
  p_rounds integer,
  p_used jsonb default '[]'::jsonb,
  p_scores jsonb default null,
  p_cats jsonb default null,
  p_spinner integer default 0
)
returns jsonb
language plpgsql
volatile
as $$
declare
  v_humans integer := greatest(2, least(5, coalesce(p_humans, 2)));
  v_rounds integer := 1;
  v_cats jsonb := arcade.bac_cats(p_cats);
  v_n integer := jsonb_array_length(v_cats);
  v_spinner integer := ((coalesce(p_spinner, 0) % v_humans) + v_humans) % v_humans;
  v_answers jsonb;
  v_ballots jsonb;
  v_round integer := jsonb_array_length(coalesce(p_used, '[]'::jsonb)) + 1;
begin
  select coalesce(jsonb_agg(arcade.bac_row(v_n) order by gs), '[]'::jsonb)
    into v_answers
  from generate_series(1, v_humans) as gs;
  select coalesce(jsonb_agg('{}'::jsonb order by gs), '[]'::jsonb)
    into v_ballots
  from generate_series(1, v_humans) as gs;
  return jsonb_build_object(
    'board', jsonb_build_object(
      'letter', '',
      'round', v_round,
      'rounds', v_rounds,
      'used', coalesce(p_used, '[]'::jsonb),
      'categories', v_cats,
      'spinner', v_spinner,
      'letterMarks', '{}'::jsonb,
      'letterVoted', arcade.bac_flags(v_humans, false),
      'scores', coalesce(p_scores, arcade.bac_zeros(v_humans)),
      'gained', arcade.bac_zeros(v_humans),
      'submitted', arcade.bac_flags(v_humans, false),
      'voted', arcade.bac_flags(v_humans, false),
      'step', 'spin'
    ),
    'secret', jsonb_build_object(
      'answers', v_answers,
      'ballots', v_ballots
    )
  );
end;
$$;

create or replace function arcade.bac_finish(p_board jsonb, p_secret jsonb, p_humans integer)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_board jsonb := p_board;
  v_tally jsonb := arcade.bac_tally(p_secret->'answers', p_secret->'ballots', p_humans, coalesce(p_board->>'letter', ''));
  v_points jsonb := v_tally->'points';
  v_seat integer;
  v_score integer;
  v_best integer := -1;
  v_tops integer := 0;
  v_winner integer := -1;
begin
  v_board := jsonb_set(v_board, '{gained}', v_points);
  v_board := jsonb_set(v_board, '{marks}', v_tally->'marks');
  for v_seat in 0..p_humans - 1 loop
    v_score := coalesce((v_board->'scores'->>v_seat)::integer, 0) + coalesce((v_points->>v_seat)::integer, 0);
    v_board := jsonb_set(v_board, array['scores', v_seat::text], to_jsonb(v_score));
    if v_score > v_best then
      v_best := v_score;
      v_tops := 1;
      v_winner := v_seat;
    elsif v_score = v_best then
      v_tops := v_tops + 1;
    end if;
  end loop;
  v_board := jsonb_set(v_board, '{step}', to_jsonb('done'::text));
  if v_tops <> 1 then
    v_winner := -1;
  end if;
  return jsonb_build_object('board', v_board, 'winner', v_winner);
end;
$$;

create or replace function public.arcade_create(p_game text, p_name text, p_config jsonb)
returns jsonb
language plpgsql
security definer
set search_path = arcade, public
as $$
#variable_conflict use_column
declare
  v_game text := lower(coalesce(p_game, ''));
  v_name text := left(coalesce(nullif(trim(p_name), ''), 'Joueur'), 24);
  v_config jsonb := coalesce(p_config, '{}'::jsonb);
  v_bot boolean := coalesce((v_config->>'bot')::boolean, false);
  v_humans integer;
  v_rounds integer := 1;
  v_size integer := 9;
  v_code text := '';
  v_token text := md5(random()::text || clock_timestamp()::text);
  v_board jsonb;
  v_secret jsonb := '{}'::jsonb;
  v_phase text;
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_try integer;
  v_step integer;
  v_mark text;
  v_maker integer;
  v_tries integer;
  v_opened jsonb;
begin
  if not arcade.known_game(v_game) then
    return jsonb_build_object('ok', false, 'error', 'Jeu inconnu.');
  end if;
  if v_game = 'triomino' then
    v_bot := false;
    v_humans := greatest(2, least(5, coalesce((v_config->>'humans')::integer, 2)));
  elsif v_game = 'bac' then
    v_bot := false;
    v_humans := greatest(2, least(5, coalesce((v_config->>'humans')::integer, 2)));
    v_rounds := 1;
  elsif arcade.doku_kind(v_game) is not null then
    v_bot := false;
    v_humans := 1;
    v_size := coalesce((v_config->>'size')::integer, case when v_game = 'chatdoku' then 7 else 9 end);
    if v_game = 'sudoku' and v_size not in (4, 6, 9) then
      v_size := 9;
    end if;
    if v_game = 'chatdoku' then
      v_size := greatest(5, least(9, v_size));
    end if;
  elsif v_game = 'mines' then
    v_size := coalesce((v_config->>'size')::integer, 9);
    if v_size not in (8, 9, 12, 16) then
      v_size := 9;
    end if;
    v_humans := case when v_bot then 1 else greatest(2, least(4, coalesce((v_config->>'humans')::integer, 2))) end;
  else
    v_humans := case when v_bot then 1 else 2 end;
  end if;
  v_mark := case when upper(coalesce(v_config->>'mark', 'X')) = 'O' then 'O' else 'X' end;
  v_maker := case when lower(coalesce(v_config->>'role', 'maker')) = 'breaker' then 1 else 0 end;
  v_tries := coalesce((v_config->>'tries')::integer, 8);
  if v_tries < 4 then v_tries := 4; end if;
  if v_tries > 12 then v_tries := 12; end if;
  v_config := jsonb_build_object('bot', v_bot, 'humans', v_humans, 'size', v_size, 'mark', v_mark, 'maker', v_maker, 'tries', v_tries);
  if v_game = 'triomino' then
    v_config := v_config || jsonb_build_object('aid', case when coalesce(p_config->>'aid', 'guide') = 'free' then 'free' else 'guide' end);
  end if;
  if v_game = 'bac' then
    v_config := v_config || jsonb_build_object('rounds', v_rounds, 'categories', arcade.bac_cats(p_config->'categories'));
  end if;
  if arcade.doku_kind(v_game) is not null then
    v_config := v_config || jsonb_build_object(
      'level', case when coalesce(p_config->>'level', 'easy') in ('medium', 'hard') then p_config->>'level' else 'easy' end
    );
  end if;
  perform arcade.purge_old();
  for v_try in 1..20 loop
    v_code := '';
    for v_step in 1..4 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::integer, 1);
    end loop;
    exit when not exists (select 1 from arcade.rooms as rooms where rooms.code = v_code);
  end loop;
  v_board := arcade.fresh_board(v_game, v_bot);
  if v_game = 'mastermind' and v_bot then
    v_secret := jsonb_build_object('code', v_board->'secret');
    v_board := '{"guesses":[]}'::jsonb;
    v_phase := 'play';
  elsif v_game = 'mines' then
    v_secret := '{"mines":[]}'::jsonb;
    v_phase := case when v_humans = 1 then 'play' else 'lobby' end;
  elsif v_game = 'mastermind' then
    v_phase := 'lobby';
  elsif arcade.doku_kind(v_game) is not null then
    v_phase := 'play';
    v_secret := '{}'::jsonb;
    if coalesce(p_config->'given', '[]'::jsonb) <> '[]'::jsonb then
      v_opened := arcade.doku_load(v_game, p_config);
      if coalesce(v_opened->>'error', '') = '' then
        v_board := v_opened->'board';
        v_secret := v_opened->'secret';
      end if;
    end if;
  else
    v_phase := case when v_bot then 'play' else 'lobby' end;
  end if;
  insert into arcade.rooms as rooms (code, game, phase, config, board, secret)
  values (v_code, v_game, v_phase, v_config, v_board, v_secret);
  insert into arcade.players as players (room_code, seat, name, token, bot)
  values (v_code, 0, v_name, v_token, false);
  if v_bot then
    insert into arcade.players as players (room_code, seat, name, token, bot)
    values (v_code, 1, 'Ordi', md5(random()::text || clock_timestamp()::text), true);
  end if;
  return arcade.public_state(v_code, v_token);
exception when others then
  return jsonb_build_object('ok', false, 'error', sqlerrm);
end;
$$;

create or replace function public.yams_create_room(
  p_name text,
  p_players integer,
  p_manches integer,
  p_mode text,
  p_timed boolean,
  p_hints boolean
)
returns jsonb
language plpgsql
security definer
set search_path = yams, public
as $$
declare
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  new_code text;
  new_token text;
  tries integer := 0;
  cap integer := greatest(1, least(coalesce(p_players, 1), 5));
  manches integer := 1;
  mode text := case when p_mode = 'physical' then 'physical' else 'virtual' end;
begin
  perform yams.purge_old();
  loop
    tries := tries + 1;
    new_code := '';
    for i in 1..4 loop
      new_code := new_code || substr(alphabet, 1 + floor(random() * length(alphabet))::integer, 1);
    end loop;
    exit when not exists (select 1 from yams.rooms where code = new_code);
    if tries > 20 then
      return jsonb_build_object('ok', false, 'error', 'Impossible de créer la table.');
    end if;
  end loop;
  new_token := md5(random()::text || clock_timestamp()::text);
  insert into yams.rooms (code, phase, player_cap, manche_count, play_mode, timed, hints)
  values (new_code, 'lobby', cap, manches, mode, false, coalesce(p_hints, true));
  insert into yams.players (room_code, seat, name, token, scores)
  values (new_code, 0, left(coalesce(nullif(btrim(p_name), ''), 'Joueur 1'), 24), new_token, yams.empty_book(manches));
  return yams.room_state(new_code, new_token);
end;
$$;

create or replace function public.yams_add_manche(p_code text, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = yams, public
as $$
#variable_conflict use_column
declare
  room yams.rooms%rowtype;
  you_seat integer;
begin
  select rooms.* into room from yams.rooms as rooms where rooms.code = upper(coalesce(p_code, '')) for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Table introuvable.');
  end if;
  select players.seat into you_seat from yams.players as players where players.room_code = room.code and players.token = coalesce(p_token, '');
  if you_seat is null then
    return jsonb_build_object('ok', false, 'error', 'Joueur inconnu sur cette table.');
  end if;
  if room.phase = 'lobby' then
    return jsonb_build_object('ok', false, 'error', 'Lance d''abord la partie.');
  end if;
  if room.manche_count >= 30 then
    return jsonb_build_object('ok', false, 'error', 'Trente manches maximum.');
  end if;
  update yams.players as players
    set scores = players.scores || jsonb_build_array(yams.empty_scores())
    where players.room_code = room.code;
  update yams.rooms as rooms
    set manche_count = rooms.manche_count + 1,
        current_manche = rooms.manche_count,
        dice = array[0,0,0,0,0],
        held = array[false,false,false,false,false],
        rolls = 0,
        phase = 'play',
        seen = now(),
        revision = rooms.revision + 1
    where rooms.code = room.code;
  perform yams.arm_timer(room.code);
  return yams.room_state(room.code, p_token);
end;
$$;

revoke all on function public.yams_create_room(text, integer, integer, text, boolean, boolean) from public;
revoke all on function public.yams_add_manche(text, text) from public;
grant execute on function public.yams_create_room(text, integer, integer, text, boolean, boolean) to anon, authenticated;
grant execute on function public.yams_add_manche(text, text) to anon, authenticated;
