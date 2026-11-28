-- Petit Bac : la lettre compte, un vote par mot, lettres déjà sorties visibles.
-- À coller tel quel dans l'éditeur SQL, après 20261112170000_doku.sql.

create or replace function arcade.bac_stem(p_text text)
returns text
language sql
immutable
as $$
  select regexp_replace(arcade.bac_fold(p_text), '^(le|la|les|un|une|des|de|l|d) ', '');
$$;

create or replace function arcade.bac_key(p_text text)
returns text
language plpgsql
immutable
as $$
declare
  v text := arcade.bac_stem(p_text);
begin
  if length(v) > 3 and right(v, 3) = 'aux' then
    v := left(v, length(v) - 3) || 'al';
  elsif length(v) > 1 and right(v, 1) = 'x' then
    v := left(v, length(v) - 1);
  elsif length(v) > 1 and right(v, 1) = 's' and right(v, 2) <> 'ss' then
    v := left(v, length(v) - 1);
  end if;
  return v;
end;
$$;

create or replace function arcade.bac_starts(p_text text, p_letter text)
returns boolean
language sql
immutable
as $$
  select left(arcade.bac_stem(p_text), 1) <> ''
    and left(arcade.bac_stem(p_text), 1) = left(arcade.bac_fold(p_letter), 1);
$$;

create or replace function arcade.bac_ready(p_row jsonb, p_letter text)
returns boolean
language sql
immutable
as $$
  select arcade.bac_filled(p_row)
    and not exists (
      select 1
      from jsonb_array_elements_text(coalesce(p_row, '[]'::jsonb)) as word
      where not arcade.bac_starts(word, p_letter)
    );
$$;

drop function if exists arcade.bac_tally(jsonb, jsonb, integer);

create or replace function arcade.bac_tally(p_answers jsonb, p_ballots jsonb, p_humans integer, p_letter text)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_cat integer;
  v_seat integer;
  v_other integer;
  v_text text;
  v_key text;
  v_yes integer;
  v_no integer;
  v_ok integer;
  v_gain integer;
  v_points integer[] := array_fill(0, array[p_humans]);
  v_marks jsonb := '[]'::jsonb;
  v_row jsonb;
  v_item jsonb;
  v_accepted boolean;
  v_group jsonb;
  v_reason text;
begin
  for v_seat in 0..p_humans - 1 loop
    v_row := '[]'::jsonb;
    for v_cat in 0..8 loop
      v_row := v_row || jsonb_build_array(jsonb_build_object('text', '', 'points', 0, 'accepted', false, 'key', '', 'reason', 'empty'));
    end loop;
    v_marks := v_marks || jsonb_build_array(v_row);
  end loop;

  for v_cat in 0..8 loop
    v_group := '{}'::jsonb;
    v_ok := 0;
    for v_seat in 0..p_humans - 1 loop
      v_text := trim(coalesce(p_answers->v_seat->>v_cat, ''));
      if v_text = '' then
        v_marks := jsonb_set(v_marks, array[v_seat::text, v_cat::text], jsonb_build_object(
          'text', '', 'points', 0, 'accepted', false, 'key', '', 'reason', 'empty'
        ));
        continue;
      end if;
      v_key := arcade.bac_key(v_text);
      if not arcade.bac_starts(v_text, p_letter) then
        v_marks := jsonb_set(v_marks, array[v_seat::text, v_cat::text], jsonb_build_object(
          'text', v_text, 'points', 0, 'accepted', false, 'key', v_key, 'reason', 'letter'
        ));
        continue;
      end if;
      v_yes := 0;
      v_no := 0;
      for v_other in 0..p_humans - 1 loop
        if arcade.bac_starts(trim(coalesce(p_answers->v_other->>v_cat, '')), p_letter)
           and arcade.bac_key(p_answers->v_other->>v_cat) = v_key then
          continue;
        end if;
        if coalesce(p_ballots->v_other->> (v_cat::text || ':' || v_key), '') = 'v' then
          v_yes := v_yes + 1;
        elsif coalesce(p_ballots->v_other->> (v_cat::text || ':' || v_key), '') = 'x' then
          v_no := v_no + 1;
        end if;
      end loop;
      v_accepted := not (v_no > v_yes);
      v_reason := case when v_accepted then '' else 'votes' end;
      v_marks := jsonb_set(v_marks, array[v_seat::text, v_cat::text], jsonb_build_object(
        'text', v_text, 'points', 0, 'accepted', v_accepted, 'key', v_key, 'reason', v_reason
      ));
      if v_accepted then
        v_ok := v_ok + 1;
        v_group := jsonb_set(
          v_group,
          array[v_key],
          coalesce(v_group->v_key, '[]'::jsonb) || jsonb_build_array(v_seat)
        );
      end if;
    end loop;
    if v_ok = 1 then
      for v_seat in 0..p_humans - 1 loop
        if coalesce((v_marks->v_seat->v_cat->>'accepted')::boolean, false) then
          v_marks := jsonb_set(v_marks, array[v_seat::text, v_cat::text, 'points'], to_jsonb(15));
          v_points[v_seat + 1] := v_points[v_seat + 1] + 15;
        end if;
      end loop;
    else
      for v_key in select jsonb_object_keys(v_group)
      loop
        v_gain := case when jsonb_array_length(v_group->v_key) >= 2 then 5 else 10 end;
        for v_item in select value from jsonb_array_elements(v_group->v_key)
        loop
          v_seat := (v_item #>> '{}')::integer;
          v_marks := jsonb_set(v_marks, array[v_seat::text, v_cat::text, 'points'], to_jsonb(v_gain));
          v_points[v_seat + 1] := v_points[v_seat + 1] + v_gain;
        end loop;
      end loop;
    end if;
  end loop;

  return jsonb_build_object(
    'points', (select coalesce(jsonb_agg(val), '[]'::jsonb) from unnest(v_points) as val),
    'marks', v_marks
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
  v_round integer := coalesce((p_board->>'round')::integer, 1);
  v_rounds integer := coalesce((p_board->>'rounds')::integer, 5);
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
  if v_round >= v_rounds then
    v_board := jsonb_set(v_board, '{step}', to_jsonb('done'::text));
    if v_tops <> 1 then
      v_winner := -1;
    end if;
    return jsonb_build_object('board', v_board, 'winner', v_winner);
  end if;
  v_board := jsonb_set(v_board, '{step}', to_jsonb('show'::text));
  return jsonb_build_object('board', v_board, 'winner', null);
end;
$$;

create or replace function arcade.bac_act(
  p_board jsonb,
  p_secret jsonb,
  p_seat integer,
  p_humans integer,
  p_rounds integer,
  p_action text,
  p_payload jsonb
)
returns jsonb
language plpgsql
volatile
as $$
declare
  v_board jsonb := p_board;
  v_secret jsonb := p_secret;
  v_closed jsonb;
  v_row jsonb;
  v_ballot jsonb := '{}'::jsonb;
  v_key text;
  v_mark text;
  v_word text;
  v_found boolean;
  v_other integer;
  v_cat integer;
  v_open jsonb;
  v_done jsonb;
  v_humans integer := greatest(2, least(5, coalesce(p_humans, 2)));
  v_letter text := coalesce(p_board->>'letter', '');
begin
  v_closed := arcade.bac_maybe_close(v_board, v_secret, v_humans);
  if v_closed is not null then
    v_board := v_closed->'board';
    v_secret := v_closed->'secret';
  end if;

  if p_action = 'tick' then
    return jsonb_build_object(
      'error', '',
      'board', v_board,
      'secret', v_secret,
      'phase', arcade.bac_phase(v_board->>'step'),
      'turn', 0,
      'winner', null
    );
  end if;

  if p_action in ('draft', 'submit', 'stop') then
    if coalesce(v_board->>'step', 'write') <> 'write' then
      return jsonb_build_object('error', 'Ce n''est plus le moment d''écrire.');
    end if;
    if p_seat < 0 or p_seat >= v_humans then
      return jsonb_build_object('error', 'Joueur inconnu.');
    end if;
    if coalesce((v_board->'submitted'->>p_seat)::boolean, false) then
      return jsonb_build_object('error', 'Tes réponses sont déjà validées.');
    end if;
    v_row := arcade.bac_read_row(p_payload->'answers');
    v_secret := jsonb_set(v_secret, array['answers', p_seat::text], v_row);
    if p_action = 'draft' then
      return jsonb_build_object(
        'error', '',
        'board', v_board,
        'secret', v_secret,
        'phase', 'play',
        'turn', 0,
        'winner', null
      );
    end if;
    if p_action = 'stop' then
      if not arcade.bac_ready(v_row, coalesce(v_board->>'letter', v_letter)) then
        return jsonb_build_object('error', 'Remplis chaque case par un mot qui commence par la lettre pour crier stop.');
      end if;
      if v_board->>'stopAt' is null then
        v_board := jsonb_set(
          v_board,
          '{stopAt}',
          to_jsonb((extract(epoch from clock_timestamp() + interval '60 seconds') * 1000)::bigint)
        );
      end if;
    end if;
    v_board := jsonb_set(v_board, array['submitted', p_seat::text], 'true'::jsonb);
    v_closed := arcade.bac_maybe_close(v_board, v_secret, v_humans);
    if v_closed is not null then
      v_board := v_closed->'board';
      v_secret := v_closed->'secret';
    end if;
    return jsonb_build_object(
      'error', '',
      'board', v_board,
      'secret', v_secret,
      'phase', arcade.bac_phase(v_board->>'step'),
      'turn', 0,
      'winner', null
    );
  end if;

  if p_action = 'vote' then
    if coalesce(v_board->>'step', '') <> 'vote' then
      return jsonb_build_object('error', 'Ce n''est plus le moment de voter.');
    end if;
    if p_seat < 0 or p_seat >= v_humans then
      return jsonb_build_object('error', 'Joueur inconnu.');
    end if;
    if coalesce((v_board->'voted'->>p_seat)::boolean, false) then
      return jsonb_build_object('error', 'Tes votes sont déjà validés.');
    end if;
    v_letter := coalesce(v_board->>'letter', v_letter);
    v_row := coalesce(p_payload->'ballot', '{}'::jsonb);
    if jsonb_typeof(v_row) = 'object' then
      for v_key in select jsonb_object_keys(v_row)
      loop
        begin
          v_cat := split_part(v_key, ':', 1)::integer;
        exception when others then
          continue;
        end;
        v_word := substr(v_key, char_length(split_part(v_key, ':', 1)) + 2);
        if v_cat < 0 or v_cat > 8 or coalesce(v_word, '') = '' then
          continue;
        end if;
        v_mark := v_row->>v_key;
        if v_mark not in ('v', 'x') then
          continue;
        end if;
        v_found := false;
        for v_other in 0..v_humans - 1 loop
          if v_other = p_seat then
            continue;
          end if;
          if arcade.bac_starts(coalesce(v_secret->'answers'->v_other->>v_cat, ''), v_letter)
             and arcade.bac_key(v_secret->'answers'->v_other->>v_cat) = v_word then
            v_found := true;
            exit;
          end if;
        end loop;
        if v_found then
          v_ballot := jsonb_set(v_ballot, array[v_cat::text || ':' || v_word], to_jsonb(v_mark));
        end if;
      end loop;
    end if;
    v_secret := jsonb_set(v_secret, array['ballots', p_seat::text], v_ballot);
    v_board := jsonb_set(v_board, array['voted', p_seat::text], 'true'::jsonb);
    if arcade.bac_all(v_board->'voted') then
      v_done := arcade.bac_finish(v_board, v_secret, v_humans);
      v_board := v_done->'board';
      return jsonb_build_object(
        'error', '',
        'board', v_board,
        'secret', v_secret,
        'phase', arcade.bac_phase(v_board->>'step'),
        'turn', 0,
        'winner', v_done->'winner'
      );
    end if;
    return jsonb_build_object(
      'error', '',
      'board', v_board,
      'secret', v_secret,
      'phase', 'vote',
      'turn', 0,
      'winner', null
    );
  end if;

  if p_action = 'next' then
    if coalesce(v_board->>'step', '') <> 'show' then
      return jsonb_build_object('error', 'La manche n''est pas terminée.');
    end if;
    v_open := arcade.bac_open(v_humans, coalesce((v_board->>'rounds')::integer, p_rounds), coalesce(v_board->'used', '[]'::jsonb), coalesce(v_board->'scores', arcade.bac_zeros(v_humans)));
    return jsonb_build_object(
      'error', '',
      'board', v_open->'board',
      'secret', v_open->'secret',
      'phase', 'play',
      'turn', 0,
      'winner', null
    );
  end if;

  return jsonb_build_object('error', 'Coup inconnu.');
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
      'colors', v_room.board->'colors',
      'stamp', v_room.board->>'stamp'
    );
  elsif v_room.game = 'bac' then
    v_view := jsonb_build_object(
      'letter', coalesce(v_room.board->>'letter', ''),
      'round', coalesce((v_room.board->>'round')::integer, 1),
      'rounds', coalesce((v_room.board->>'rounds')::integer, 5),
      'used', coalesce(v_room.board->'used', '[]'::jsonb),
      'scores', coalesce(v_room.board->'scores', '[]'::jsonb),
      'gained', coalesce(v_room.board->'gained', '[]'::jsonb),
      'submitted', coalesce(v_room.board->'submitted', '[]'::jsonb),
      'voted', coalesce(v_room.board->'voted', '[]'::jsonb),
      'stopAt', (v_room.board->>'stopAt')::bigint,
      'step', coalesce(v_room.board->>'step', 'write'),
      'marks', case when v_room.phase in ('show', 'done') then v_room.board->'marks' else null end,
      'mine', coalesce(v_room.secret->'answers'->v_seat, arcade.bac_row()),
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
