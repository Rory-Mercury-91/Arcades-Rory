-- Chat Doku : un chat en facile, aucun en difficile, cinq vies.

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
  v_board jsonb;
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
  v_board := jsonb_build_object(
    'size', v_size,
    'given', v_given,
    'values', v_given,
    'marks', arcade.doku_zeros(v_len),
    'colors', v_colors,
    'stamp', md5(v_given::text || v_solution::text)
  );
  if v_kind = 'chatdoku' then
    v_board := v_board || jsonb_build_object('lives', 5, 'lost', false, 'miss', '');
  end if;
  return jsonb_build_object(
    'error', '',
    'board', v_board,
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
  v_lives integer;
  v_lost boolean := coalesce((v_board->>'lost')::boolean, false);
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
  if v_kind = 'chatdoku' then
    v_lives := least(5, greatest(0, coalesce((v_board->>'lives')::integer, 5)));
    v_board := jsonb_set(v_board, '{lives}', to_jsonb(v_lives));
    if v_board->'lost' is null then
      v_board := jsonb_set(v_board, '{lost}', 'false'::jsonb);
    end if;
  end if;
  if arcade.doku_solved(v_kind, v_size, v_board->'values', v_board->'colors') then
    return jsonb_build_object('error', '', 'board', v_board, 'secret', v_secret, 'phase', 'done', 'winner', 0);
  end if;
  if v_kind = 'chatdoku' and (v_lost or v_lives <= 0) then
    v_board := jsonb_set(v_board, '{lost}', 'true'::jsonb);
    return jsonb_build_object('error', '', 'board', v_board, 'secret', v_secret, 'phase', 'done', 'winner', null);
  end if;
  if p_action = 'place' then
    v_index := (p_payload->>'i')::integer;
    if v_index is null or v_index < 0 or v_index >= v_len then
      return jsonb_build_object('error', 'Case invalide.');
    end if;
    if coalesce((v_board->'given'->>v_index)::integer, 0) <> 0 then
      return jsonb_build_object('error', 'Cette case est déjà donnée.');
    end if;
    v_board := jsonb_set(v_board, '{miss}', to_jsonb(''::text));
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
        if v_value = 1 and coalesce((v_board->'values'->>v_index)::integer, 0) = 0
           and coalesce((v_secret->'solution'->>v_index)::integer, 0) = 0 then
          v_lives := v_lives - 1;
          v_board := jsonb_set(v_board, '{lives}', to_jsonb(v_lives));
          if v_lives <= 0 then
            v_board := v_board || jsonb_build_object('lost', true, 'miss', 'Ce n''est pas un chat. Plus de vies.');
            return jsonb_build_object('error', '', 'board', v_board, 'secret', v_secret, 'phase', 'done', 'winner', null);
          end if;
          v_board := jsonb_set(
            v_board,
            '{miss}',
            to_jsonb('Ce n''est pas un chat. ' || v_lives::text || case when v_lives > 1 then ' vies restantes.' else ' vie restante.' end)
          );
        else
          v_board := jsonb_set(v_board, array['values', v_index::text], to_jsonb(v_value));
          v_board := jsonb_set(v_board, array['marks', v_index::text], to_jsonb(0));
        end if;
      else
        if v_value is null or v_value < 0 or v_value > v_size then
          return jsonb_build_object('error', 'Chiffre inconnu.');
        end if;
        v_board := jsonb_set(v_board, array['values', v_index::text], to_jsonb(v_value));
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
      'stamp', v_room.board->>'stamp',
      'lives', coalesce((v_room.board->>'lives')::integer, 5),
      'lost', coalesce((v_room.board->>'lost')::boolean, false),
      'miss', coalesce(v_room.board->>'miss', '')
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
