-- Chat Doku : croix manuelles, et mode guidé qui n'applique que les règles.

create or replace function arcade.doku_zeros(p_len integer)
returns jsonb
language sql
immutable
as $$
  select coalesce((select jsonb_agg(0) from generate_series(1, greatest(p_len, 0))), '[]'::jsonb);
$$;

create or replace function arcade.doku_with_marks(p_board jsonb, p_len integer)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_board jsonb := coalesce(p_board, '{}'::jsonb);
begin
  if p_len <= 0 then
    return v_board;
  end if;
  if jsonb_typeof(coalesce(v_board->'marks', 'null'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(v_board->'marks', '[]'::jsonb)) <> p_len then
    v_board := jsonb_set(v_board, '{marks}', arcade.doku_zeros(p_len));
  end if;
  return v_board;
end;
$$;

create or replace function arcade.doku_load(p_game text, p_payload jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_kind text := arcade.doku_kind(p_game);
  v_size integer := coalesce((p_payload->>'size')::integer, 0);
  v_len integer;
  v_given jsonb;
  v_solution jsonb;
  v_colors jsonb := '[]'::jsonb;
  v_i integer;
begin
  if v_kind is null then
    return jsonb_build_object('error', 'Jeu inconnu.');
  end if;
  if v_kind = 'sudoku' and v_size not in (4, 6, 9) then
    return jsonb_build_object('error', 'Taille inconnue.');
  end if;
  if v_kind = 'chatdoku' and (v_size < 5 or v_size > 9) then
    return jsonb_build_object('error', 'Taille inconnue.');
  end if;
  v_len := v_size * v_size;
  v_given := arcade.doku_ints(p_payload->'given', v_len, 0, case when v_kind = 'chatdoku' then 1 else v_size end);
  v_solution := arcade.doku_ints(p_payload->'solution', v_len, 0, case when v_kind = 'chatdoku' then 1 else v_size end);
  if v_given is null or v_solution is null then
    return jsonb_build_object('error', 'Grille invalide.');
  end if;
  if v_kind = 'chatdoku' then
    v_colors := arcade.doku_ints(p_payload->'colors', v_len, 0, v_size - 1);
    if v_colors is null then
      return jsonb_build_object('error', 'Couleurs invalides.');
    end if;
  end if;
  for v_i in 0..v_len - 1 loop
    if coalesce((v_given->>v_i)::integer, 0) <> 0 and (v_given->>v_i) is distinct from (v_solution->>v_i) then
      return jsonb_build_object('error', 'Les indices ne correspondent pas.');
    end if;
  end loop;
  if not arcade.doku_solved(v_kind, v_size, v_solution, v_colors) then
    return jsonb_build_object('error', 'La solution n''est pas valide.');
  end if;
  return jsonb_build_object(
    'error', '',
    'board', jsonb_build_object(
      'size', v_size,
      'given', v_given,
      'values', v_given,
      'marks', arcade.doku_zeros(v_len),
      'colors', v_colors,
      'stamp', md5(v_given::text || v_solution::text)
    ),
    'secret', jsonb_build_object('solution', v_solution)
  );
end;
$$;

create or replace function arcade.doku_act(
  p_game text,
  p_board jsonb,
  p_secret jsonb,
  p_action text,
  p_payload jsonb
)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_kind text := arcade.doku_kind(p_game);
  v_board jsonb := coalesce(p_board, '{}'::jsonb);
  v_secret jsonb := coalesce(p_secret, '{}'::jsonb);
  v_loaded jsonb;
  v_size integer := coalesce((v_board->>'size')::integer, 0);
  v_index integer;
  v_value integer;
  v_mark integer;
  v_i integer;
  v_len integer;
begin
  if v_kind is null then
    return jsonb_build_object('error', 'Jeu inconnu.');
  end if;
  if p_action in ('deal', 'again') then
    v_loaded := arcade.doku_load(p_game, coalesce(p_payload, '{}'::jsonb));
    if coalesce(v_loaded->>'error', '') <> '' then
      return v_loaded;
    end if;
    return jsonb_build_object(
      'error', '',
      'board', v_loaded->'board',
      'secret', v_loaded->'secret',
      'phase', 'play',
      'winner', null
    );
  end if;
  if v_size <= 0 or coalesce(v_board->'given', '[]'::jsonb) = '[]'::jsonb then
    return jsonb_build_object('error', 'La grille n''est pas prête.');
  end if;
  v_len := v_size * v_size;
  v_board := arcade.doku_with_marks(v_board, v_len);
  if arcade.doku_solved(v_kind, v_size, v_board->'values', v_board->'colors') then
    return jsonb_build_object('error', '', 'board', v_board, 'secret', v_secret, 'phase', 'done', 'winner', 0);
  end if;
  if p_action = 'place' then
    v_index := (p_payload->>'i')::integer;
    if v_index is null or v_index < 0 or v_index >= v_len then
      return jsonb_build_object('error', 'Case invalide.');
    end if;
    if coalesce((v_board->'given'->>v_index)::integer, 0) <> 0 then
      return jsonb_build_object('error', 'Cette case est déjà donnée.');
    end if;
    if v_kind = 'chatdoku' and coalesce((p_payload->>'mark')::boolean, false) then
      v_mark := 1 - coalesce((v_board->'marks'->>v_index)::integer, 0);
      if v_mark not in (0, 1) then
        v_mark := 0;
      end if;
      v_board := jsonb_set(v_board, array['marks', v_index::text], to_jsonb(v_mark));
      if v_mark = 1 then
        v_board := jsonb_set(v_board, array['values', v_index::text], to_jsonb(0));
      end if;
    else
      v_value := (p_payload->>'v')::integer;
      if v_kind = 'chatdoku' then
        if v_value not in (0, 1) then
          return jsonb_build_object('error', 'Valeur inconnue.');
        end if;
      elsif v_value is null or v_value < 0 or v_value > v_size then
        return jsonb_build_object('error', 'Chiffre inconnu.');
      end if;
      v_board := jsonb_set(v_board, array['values', v_index::text], to_jsonb(v_value));
      if v_kind = 'chatdoku' then
        v_board := jsonb_set(v_board, array['marks', v_index::text], to_jsonb(0));
      end if;
    end if;
  elsif p_action = 'hint' then
    for v_i in 0..v_len - 1 loop
      if coalesce((v_board->'values'->>v_i)::integer, 0) is distinct from coalesce((v_secret->'solution'->>v_i)::integer, 0) then
        v_board := jsonb_set(v_board, array['values', v_i::text], to_jsonb(coalesce((v_secret->'solution'->>v_i)::integer, 0)));
        if v_kind = 'chatdoku' then
          v_board := jsonb_set(v_board, array['marks', v_i::text], to_jsonb(0));
        end if;
        exit;
      end if;
    end loop;
  else
    return jsonb_build_object('error', 'Coup inconnu.');
  end if;
  if arcade.doku_solved(v_kind, v_size, v_board->'values', v_board->'colors') then
    return jsonb_build_object(
      'error', '',
      'board', v_board,
      'secret', v_secret,
      'phase', 'done',
      'winner', 0
    );
  end if;
  return jsonb_build_object(
    'error', '',
    'board', v_board,
    'secret', v_secret,
    'phase', 'play',
    'winner', null
  );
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
  v_tries := arcade.mm_tries((v_config->>'tries')::integer);
  v_config := jsonb_build_object('bot', v_bot, 'humans', v_humans, 'size', v_size, 'mark', v_mark, 'maker', v_maker, 'tries', v_tries);
  if v_game in ('triomino', 'chatdoku') then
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

create or replace function arcade.public_state(p_code text, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = arcade, public
as $$
#variable_conflict use_column
declare
  v_room arcade.rooms%rowtype;
  v_seat integer := -1;
  v_names jsonb;
  v_view jsonb;
  v_bac jsonb;
begin
  select rooms.* into v_room from arcade.rooms as rooms where rooms.code = upper(coalesce(p_code, ''));
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Table introuvable.');
  end if;
  select players.seat into v_seat
  from arcade.players as players
  where players.room_code = v_room.code and players.token = coalesce(p_token, '');
  if v_seat is null then
    return jsonb_build_object('ok', false, 'error', 'Joueur inconnu sur cette table.');
  end if;
  if v_room.game = 'bac' and v_room.phase = 'play' then
    v_bac := arcade.bac_act(v_room.board, v_room.secret, v_seat, coalesce((v_room.config->>'humans')::integer, 2), coalesce((v_room.config->>'rounds')::integer, 5), 'tick', '{}'::jsonb);
    if coalesce(v_bac->>'error', '') = '' and v_bac->'board' is not null and (v_bac->>'phase' is distinct from v_room.phase or v_bac->'board' <> v_room.board) then
      v_room.board := v_bac->'board';
      v_room.secret := v_bac->'secret';
      v_room.phase := coalesce(v_bac->>'phase', v_room.phase);
      update arcade.rooms as rooms
      set board = v_room.board,
          secret = v_room.secret,
          phase = v_room.phase
      where rooms.code = v_room.code;
    end if;
  end if;
  select coalesce(jsonb_agg(players.name order by players.seat), '[]'::jsonb)
    into v_names
  from arcade.players as players
  where players.room_code = v_room.code;
  if v_room.game = 'morpion' then
    v_view := jsonb_build_object(
      'cells', v_room.board->'cells',
      'marks', jsonb_build_array(
        case when coalesce(v_room.config->>'mark', 'X') = 'O' then 'O' else 'X' end,
        case when coalesce(v_room.config->>'mark', 'X') = 'O' then 'X' else 'O' end
      )
    );
  elsif v_room.game = 'mastermind' then
    v_view := jsonb_build_object(
      'guesses', coalesce(v_room.board->'guesses', '[]'::jsonb),
      'solved', coalesce((v_room.board->>'solved')::boolean, false),
      'pending', v_room.board->'pending',
      'secret', case
        when v_room.phase = 'done' then v_room.secret->'code'
        when coalesce((v_room.config->>'bot')::boolean, false) then null
        when v_seat = coalesce((v_room.config->>'maker')::integer, 0) and v_room.phase in ('code', 'play', 'mark') then v_room.secret->'code'
        else null
      end
    );
  elsif v_room.game = 'triomino' then
    v_view := jsonb_build_object(
      'placed', coalesce(v_room.board->'placed', '[]'::jsonb),
      'scores', coalesce(v_room.board->'scores', '[]'::jsonb),
      'draws', coalesce((v_room.board->>'draws')::integer, 0),
      'pile', jsonb_array_length(coalesce(v_room.secret->'pile', '[]'::jsonb)),
      'deal', coalesce(v_room.board->>'deal', ''),
      'need', coalesce((v_room.board->>'need')::integer, 0),
      'hand', coalesce(v_room.secret->'hands'->v_seat, '[]'::jsonb),
      'counts', (
        select coalesce(jsonb_agg(jsonb_array_length(hands.value) order by hands.ord), '[]'::jsonb)
        from jsonb_array_elements(coalesce(v_room.secret->'hands', '[]'::jsonb)) with ordinality as hands(value, ord)
      ),
      'last', v_room.board->'last',
      'must', case when v_seat = v_room.turn_seat then v_room.board->'must' else null end,
      'rest', case when v_room.phase = 'done' then v_room.secret->'hands' else null end
    );
  elsif v_room.game = 'mines' then
    v_view := jsonb_build_object(
      'size', coalesce((v_room.config->>'size')::integer, 9),
      'revealed', coalesce(v_room.board->'revealed', '{}'::jsonb),
      'eliminated', coalesce(v_room.board->'eliminated', '[]'::jsonb),
      'flags', coalesce(v_room.board->'flags', '[]'::jsonb),
      'mines', case when v_room.phase = 'done' then v_room.secret->'mines' else '[]'::jsonb end
    );
  elsif arcade.doku_kind(v_room.game) is not null then
    v_view := jsonb_build_object(
      'size', coalesce((v_room.board->>'size')::integer, coalesce((v_room.config->>'size')::integer, 9)),
      'given', coalesce(v_room.board->'given', '[]'::jsonb),
      'values', coalesce(v_room.board->'values', '[]'::jsonb),
      'marks', coalesce(v_room.board->'marks', '[]'::jsonb),
      'colors', v_room.board->'colors',
      'stamp', v_room.board->>'stamp'
    );
  elsif v_room.game = 'bac' then
    v_view := jsonb_build_object(
      'letter', coalesce(v_room.board->>'letter', ''),
      'round', coalesce((v_room.board->>'round')::integer, 1),
      'rounds', coalesce((v_room.board->>'rounds')::integer, 5),
      'used', coalesce(v_room.board->'used', '[]'::jsonb),
      'categories', coalesce(v_room.board->'categories', v_room.config->'categories', '[]'::jsonb),
      'spinner', coalesce((v_room.board->>'spinner')::integer, 0),
      'letterVoted', coalesce(v_room.board->'letterVoted', '[]'::jsonb),
      'letterMarks', coalesce(v_room.board->'letterMarks', '{}'::jsonb),
      'scores', coalesce(v_room.board->'scores', '[]'::jsonb),
      'gained', coalesce(v_room.board->'gained', '[]'::jsonb),
      'submitted', coalesce(v_room.board->'submitted', '[]'::jsonb),
      'voted', coalesce(v_room.board->'voted', '[]'::jsonb),
      'stopAt', (v_room.board->>'stopAt')::bigint,
      'step', coalesce(v_room.board->>'step', 'write'),
      'marks', case when v_room.phase in ('show', 'done') then v_room.board->'marks' else null end,
      'mine', coalesce(v_room.secret->'answers'->v_seat, arcade.bac_row(greatest(3, jsonb_array_length(coalesce(v_room.board->'categories', '[]'::jsonb))))),
      'answers', case
        when v_room.phase in ('vote', 'show', 'done') then coalesce(v_room.secret->'answers', '[]'::jsonb)
        else null
      end,
      'ballot', coalesce(v_room.secret->'ballots'->v_seat, '{}'::jsonb)
    );
  else
    v_view := '{}'::jsonb;
  end if;
  return jsonb_build_object(
    'ok', true,
    'token', p_token,
    'state', jsonb_build_object(
      'code', v_room.code,
      'game', v_room.game,
      'phase', v_room.phase,
      'you', v_seat,
      'turn', v_room.turn_seat,
      'winner', v_room.winner,
      'names', v_names,
      'config', v_room.config,
      'view', v_view
    )
  );
end;
$$;
