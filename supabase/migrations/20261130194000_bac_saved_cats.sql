-- Petit Bac : catégories ajoutées à la main, proposées sur tous les téléphones.
-- À coller tel quel dans l'éditeur SQL, après 20261128120000_chatdoku_lives.sql.

create table if not exists arcade.bac_saved_cats (
  id text primary key,
  label text not null,
  detail text not null default '',
  fold text not null unique,
  created_at timestamptz not null default now()
);

revoke all on table arcade.bac_saved_cats from public, anon, authenticated;

create or replace function arcade.bac_saved_list()
returns jsonb
language sql
stable
security definer
set search_path = arcade, public
as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', row.id,
      'label', row.label,
      'detail', row.detail
    ) order by row.created_at, row.label)
    from arcade.bac_saved_cats as row
  ), '[]'::jsonb);
$$;

create or replace function arcade.bac_saved_add(p_label text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = arcade, public
as $$
declare
  v_label text := left(trim(regexp_replace(coalesce(p_label, ''), '\s+', ' ', 'g')), 32);
  v_fold text := arcade.bac_fold(v_label);
  v_id text;
  v_count integer;
begin
  if v_fold = '' then
    return jsonb_build_object('ok', false, 'error', 'Écris une catégorie.', 'categories', arcade.bac_saved_list());
  end if;
  if v_fold in (
    'prenom', 'metier', 'objet', 'fruit ou legume', 'fleur ou arbre', 'animal', 'lieu',
    'mer ou fleuve', 'titre', 'celebrite', 'marque', 'sport', 'couleur', 'plat',
    'personnage', 'vetement'
  ) then
    return jsonb_build_object('ok', true, 'error', '', 'categories', arcade.bac_saved_list());
  end if;
  perform pg_advisory_xact_lock(hashtext('arcade.bac_saved_cats'));
  if exists (select 1 from arcade.bac_saved_cats where fold = v_fold) then
    return jsonb_build_object('ok', true, 'error', '', 'categories', arcade.bac_saved_list());
  end if;
  select count(*) into v_count from arcade.bac_saved_cats;
  if v_count >= 80 then
    return jsonb_build_object('ok', false, 'error', 'La liste partagée est pleine.', 'categories', arcade.bac_saved_list());
  end if;
  v_id := 'c' || substr(md5(v_fold), 1, 16);
  insert into arcade.bac_saved_cats (id, label, detail, fold)
  values (v_id, v_label, '', v_fold)
  on conflict (fold) do nothing;
  return jsonb_build_object('ok', true, 'error', '', 'categories', arcade.bac_saved_list());
exception when unique_violation then
  return jsonb_build_object('ok', true, 'error', '', 'categories', arcade.bac_saved_list());
end;
$$;

create or replace function public.arcade_bac_cats()
returns jsonb
language sql
volatile
security definer
set search_path = arcade, public
as $$
  select jsonb_build_object('ok', true, 'error', '', 'categories', arcade.bac_saved_list());
$$;

create or replace function public.arcade_bac_cat_add(p_label text)
returns jsonb
language sql
volatile
security definer
set search_path = arcade, public
as $$
  select arcade.bac_saved_add(p_label);
$$;

revoke all on function arcade.bac_saved_list() from public, anon, authenticated;
revoke all on function arcade.bac_saved_add(text) from public, anon, authenticated;
revoke all on function public.arcade_bac_cats() from public;
revoke all on function public.arcade_bac_cat_add(text) from public;
grant execute on function public.arcade_bac_cats() to anon, authenticated;
grant execute on function public.arcade_bac_cat_add(text) to anon, authenticated;
