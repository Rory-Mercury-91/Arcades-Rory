-- Petit Bac : la lettre déjà écrite dans la case ne compte pas si elle est seule.
-- À coller tel quel dans l'éditeur SQL, après 20261130194000_bac_saved_cats.sql.

create or replace function arcade.bac_play(p_text text, p_letter text)
returns text
language sql
immutable
as $$
  select case
    when left(arcade.bac_fold(coalesce(p_letter, '')), 1) <> ''
     and arcade.bac_stem(p_text) = left(arcade.bac_fold(p_letter), 1)
      then ''
    else left(trim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')), 48)
  end;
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
      where arcade.bac_play(word, p_letter) = ''
         or not arcade.bac_starts(arcade.bac_play(word, p_letter), p_letter)
    );
$$;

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
  v_peer text;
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
  v_cats integer := greatest(1, jsonb_array_length(coalesce(p_answers->0, '[]'::jsonb)));
begin
  for v_seat in 0..p_humans - 1 loop
    v_row := '[]'::jsonb;
    for v_cat in 0..v_cats - 1 loop
      v_row := v_row || jsonb_build_array(jsonb_build_object('text', '', 'points', 0, 'accepted', false, 'key', '', 'reason', 'empty'));
    end loop;
    v_marks := v_marks || jsonb_build_array(v_row);
  end loop;

  for v_cat in 0..v_cats - 1 loop
    v_group := '{}'::jsonb;
    v_ok := 0;
    for v_seat in 0..p_humans - 1 loop
      v_text := arcade.bac_play(coalesce(p_answers->v_seat->>v_cat, ''), p_letter);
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
        v_peer := arcade.bac_play(coalesce(p_answers->v_other->>v_cat, ''), p_letter);
        if arcade.bac_starts(v_peer, p_letter) and arcade.bac_key(v_peer) = v_key then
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
