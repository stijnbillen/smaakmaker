-- T-039 (R-040): English (name_en) as third language of ingredients, units, tags and equipment.
-- Older migrations stay as they are (they may have run already); every function that changes is dropped or
-- replaced here. Sorting on the shown name: the reader's language first, then nl, fr, en in that order of
-- preference (en -> nl -> fr, nl -> fr -> en, fr -> nl -> en).

-- 1. Columns ----------------------------------------------------------------------------------------------
alter table public.ingredients add column name_en text;
alter table public.units add column name_en text;

alter table public.tags
  add column name_en text check (name_en is null or char_length(name_en) between 1 and 30),
  add column name_en_key text;
alter table public.equipment
  add column name_en text check (name_en is null or char_length(name_en) between 1 and 30),
  add column name_en_key text;

create unique index tags_kind_name_en_key_idx on public.tags (kind, name_en_key);
create unique index equipment_name_en_key_idx on public.equipment (name_en_key);

-- 2. Validation and keys of ingredients and units ---------------------------------------------------------
-- The same maximum for the English name as for the other names of the table (80 / 20): a longer unit name
-- would break the limit of the recipe text.
drop function public.catalog_names_valid(text, text, text[], int);
create function public.catalog_names_valid(p_nl text, p_fr text, p_en text, p_syn text[], p_max int)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_s text;
begin
  if p_nl is null and p_fr is null and p_en is null then return false; end if;
  if p_nl is not null and char_length(p_nl) not between 1 and p_max then return false; end if;
  if p_fr is not null and char_length(p_fr) not between 1 and p_max then return false; end if;
  if p_en is not null and char_length(p_en) not between 1 and p_max then return false; end if;
  if p_syn is null or coalesce(array_length(p_syn, 1), 0) > 20 then return false; end if;
  foreach v_s in array p_syn loop
    if v_s is null or char_length(v_s) not between 1 and p_max then return false; end if;
  end loop;
  return true;
end;
$$;

create or replace function public.catalog_normalize()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_max int := tg_argv[0]::int;
  v_s text;
  v_t text;
  v_seen text[] := '{}';
  v_out text[] := '{}';
begin
  new.name_nl := nullif(public.recipe_trim(new.name_nl), '');
  new.name_fr := nullif(public.recipe_trim(new.name_fr), '');
  new.name_en := nullif(public.recipe_trim(new.name_en), '');
  foreach v_s in array coalesce(new.synonyms, '{}') loop
    v_t := public.recipe_trim(v_s);
    if v_t is not null and public.item_key(v_t) = any(v_seen) then
      continue;
    end if;
    v_seen := v_seen || public.item_key(v_t);
    v_out := v_out || v_t;
  end loop;
  new.synonyms := v_out;
  if not public.catalog_names_valid(new.name_nl, new.name_fr, new.name_en, new.synonyms, v_max) then
    raise exception 'invalid catalogue item' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function public.catalog_sync_keys()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_keys text[];
begin
  select coalesce(array_agg(distinct k), '{}') into v_keys
  from unnest(array[new.name_nl, new.name_fr, new.name_en] || new.synonyms) as t(n),
       lateral (select public.item_key(t.n) as k) s
  where t.n is not null and s.k <> '';
  if tg_table_name = 'ingredients' then
    delete from public.ingredient_keys where ingredient_id = new.id;
    insert into public.ingredient_keys (key, ingredient_id) select k, new.id from unnest(v_keys) k;
  else
    delete from public.unit_keys where unit_id = new.id;
    insert into public.unit_keys (key, unit_id) select k, new.id from unnest(v_keys) k;
  end if;
  return null;
end;
$$;

-- Users may add an item with a name in any of the three languages; tags and equipment get no such right.
grant insert (name_en) on public.ingredients to authenticated;
grant insert (name_en) on public.units to authenticated;

-- 3. Keys of tags and equipment ---------------------------------------------------------------------------
-- No key of this item may be a key of another item in the same group (three keys now).
create or replace function public.tags_check_keys()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_keys text[];
begin
  new.name_fr := nullif(public.recipe_trim(new.name_fr), '');
  new.name_fr_key := case when new.name_fr is null then null else public.fold_key(new.name_fr) end;
  new.name_en := nullif(public.recipe_trim(new.name_en), '');
  new.name_en_key := case when new.name_en is null then null else public.fold_key(new.name_en) end;
  v_keys := array_remove(array[new.name_key, new.name_fr_key, new.name_en_key], null);
  if exists (
    select 1 from public.tags t
    -- Another row with the same Dutch key is no cross conflict (a re-run of the start list insert).
    where t.id <> new.id and t.kind = new.kind and t.name_key <> new.name_key
      and (t.name_key = any(v_keys) or t.name_fr_key = any(v_keys) or t.name_en_key = any(v_keys))
  ) then
    raise exception 'tag name is already used as a name in another language' using errcode = '23505';
  end if;
  return new;
end;
$$;

create or replace function public.equipment_check_keys()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_keys text[];
begin
  new.name_fr := nullif(public.recipe_trim(new.name_fr), '');
  new.name_fr_key := case when new.name_fr is null then null else public.fold_key(new.name_fr) end;
  new.name_en := nullif(public.recipe_trim(new.name_en), '');
  new.name_en_key := case when new.name_en is null then null else public.fold_key(new.name_en) end;
  v_keys := array_remove(array[new.name_key, new.name_fr_key, new.name_en_key], null);
  if exists (
    select 1 from public.equipment e
    where e.id <> new.id and e.name_key <> new.name_key
      and (e.name_key = any(v_keys) or e.name_fr_key = any(v_keys) or e.name_en_key = any(v_keys))
  ) then
    raise exception 'equipment name is already used as a name in another language' using errcode = '23505';
  end if;
  return new;
end;
$$;

-- Resolvers: also look up the English key. The canonical (Dutch) name is returned as before.
create or replace function public.resolve_tags(p_kind text, p text[])
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_key text;
  v_canon text;
  v_keys text[] := '{}';
  v_out text[] := '{}';
begin
  foreach v_name in array coalesce(p, '{}') loop
    v_name := public.recipe_trim(v_name);
    if v_name is null or char_length(v_name) not between 1 and 30 then
      raise exception 'a tag must have 1 to 30 characters' using errcode = '23514';
    end if;
    v_key := public.fold_key(v_name);
    select t.name into v_canon from public.tags t
      where t.kind = p_kind and (t.name_key = v_key or t.name_fr_key = v_key or t.name_en_key = v_key)
      order by (t.name_key = v_key) desc, (t.name_fr_key = v_key) desc limit 1;
    if not found then
      insert into public.tags (kind, name, name_key) values (p_kind, v_name, v_key)
        on conflict (kind, name_key) do nothing;
      select t.name into v_canon from public.tags t
        where t.kind = p_kind and (t.name_key = v_key or t.name_fr_key = v_key or t.name_en_key = v_key)
        order by (t.name_key = v_key) desc, (t.name_fr_key = v_key) desc limit 1;
    end if;
    if public.fold_key(v_canon) = any(v_keys) then
      continue;
    end if;
    v_keys := v_keys || public.fold_key(v_canon);
    v_out := v_out || v_canon;
  end loop;
  if coalesce(array_length(v_out, 1), 0) > 20 then
    raise exception 'a recipe has at most 20 tags per group' using errcode = '23514';
  end if;
  return v_out;
end;
$$;
revoke execute on function public.resolve_tags(text, text[]) from public, anon, authenticated;

create or replace function public.recipe_equipment_resolve(p text[])
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_key text;
  v_canon text;
  v_keys text[] := '{}';
  v_out text[] := '{}';
begin
  foreach v_name in array coalesce(p, '{}') loop
    v_name := public.recipe_trim(v_name);
    if v_name is null or char_length(v_name) not between 1 and 30 then
      raise exception 'equipment name must have 1 to 30 characters' using errcode = '23514';
    end if;
    v_key := public.fold_key(v_name);
    select e.name into v_canon from public.equipment e
      where e.name_key = v_key or e.name_fr_key = v_key or e.name_en_key = v_key
      order by (e.name_key = v_key) desc, (e.name_fr_key = v_key) desc limit 1;
    if not found then
      insert into public.equipment (name, name_key) values (v_name, v_key) on conflict (name_key) do nothing;
      select e.name into v_canon from public.equipment e
        where e.name_key = v_key or e.name_fr_key = v_key or e.name_en_key = v_key
        order by (e.name_key = v_key) desc, (e.name_fr_key = v_key) desc limit 1;
    end if;
    if public.fold_key(v_canon) = any(v_keys) then
      continue;
    end if;
    v_keys := v_keys || public.fold_key(v_canon);
    v_out := v_out || v_canon;
  end loop;
  if coalesce(array_length(v_out, 1), 0) > 20 then
    raise exception 'a recipe has at most 20 equipment items' using errcode = '23514';
  end if;
  return v_out;
end;
$$;
revoke execute on function public.recipe_equipment_resolve(text[]) from public, anon, authenticated;

-- Start lists of tags and equipment, now with the English name. Same order as before: clear the other
-- names first, rewrite the recipes, drop stale rows, then set the names (the key trigger would refuse an
-- English name while a stale user item still holds that key). Repeatable.
create or replace function public.merge_seeded_names()
returns void
language plpgsql
set search_path = ''
as $$
declare
  r record;
  v_keys text[];
  v_column text;
begin
  for r in
    select * from (values
      ('dish', 'dessert', 'dessert', 'dessert'), ('dish', 'soep', 'soupe', 'soup'),
      ('dish', 'bijgerecht', 'accompagnement', 'side dish'), ('dish', 'tapas', 'tapas', 'tapas'),
      ('dish', 'hoofdgerecht', 'plat principal', 'main course'), ('dish', 'ontbijt', 'petit-déjeuner', 'breakfast'),
      ('dish', 'snack', 'en-cas', 'snack'), ('dish', 'saus', 'sauce', 'sauce'),
      ('trait', 'winter', 'hiver', 'winter'), ('trait', 'zomer', 'été', 'summer'),
      ('trait', 'lente', 'printemps', 'spring'), ('trait', 'herfst', 'automne', 'autumn'),
      ('trait', 'licht', 'léger', 'light'), ('trait', 'vegetarisch', 'végétarien', 'vegetarian'),
      ('trait', 'veganistisch', 'végan', 'vegan'), ('trait', 'glutenvrij', 'sans gluten', 'gluten-free'),
      ('trait', 'snel', 'rapide', 'quick')
    ) as v(kind, nl, fr, en)
  loop
    v_keys := array[public.fold_key(r.nl), public.fold_key(r.fr), public.fold_key(r.en)];
    v_column := case r.kind when 'dish' then 'dish_tags' else 'trait_tags' end;
    update public.tags set name = r.nl, name_fr = null, name_en = null where kind = r.kind and name_key = v_keys[1];
    execute format(
      'update public.recipes set %1$I = public.merge_names_in_array(%1$I, $1, $2)
       where exists (select 1 from unnest(%1$I) e where public.fold_key(e) = any($1) and e <> $2)', v_column)
      using v_keys, r.nl;
    delete from public.tags where kind = r.kind and name_key = any(v_keys) and name_key <> v_keys[1];
    insert into public.tags (kind, name, name_key) select r.kind, r.nl, v_keys[1]
      where not exists (select 1 from public.tags t where t.kind = r.kind and t.name_key = v_keys[1]);
    update public.tags set name_fr = r.fr, name_en = r.en where kind = r.kind and name_key = v_keys[1];
  end loop;

  for r in
    select * from (values
      ('oven', 'four', 'oven'), ('kookplaat', 'plaque de cuisson', 'hob'), ('microgolfoven', 'micro-ondes', 'microwave'),
      ('airfryer', 'friteuse à air chaud', 'air fryer'), ('Thermomix', 'Thermomix', 'Thermomix'),
      ('staafmixer', 'mixeur plongeant', 'stick blender'), ('blender', 'blender', 'blender'),
      ('keukenrobot', 'robot de cuisine', 'food processor'), ('slowcooker', 'mijoteuse', 'slow cooker'),
      ('barbecue', 'barbecue', 'barbecue')
    ) as v(nl, fr, en)
  loop
    v_keys := array[public.fold_key(r.nl), public.fold_key(r.fr), public.fold_key(r.en)];
    update public.equipment set name = r.nl, name_fr = null, name_en = null where name_key = v_keys[1];
    update public.recipes set equipment = public.merge_names_in_array(equipment, v_keys, r.nl)
      where exists (select 1 from unnest(equipment) e where public.fold_key(e) = any(v_keys) and e <> r.nl);
    delete from public.equipment where name_key = any(v_keys) and name_key <> v_keys[1];
    insert into public.equipment (name, name_key) select r.nl, v_keys[1]
      where not exists (select 1 from public.equipment e where e.name_key = v_keys[1]);
    update public.equipment set name_fr = r.fr, name_en = r.en, seeded = true where name_key = v_keys[1];
  end loop;
end;
$$;
revoke execute on function public.merge_seeded_names() from public, anon, authenticated;

select public.merge_seeded_names();

drop function public.equipment_choices();
create function public.equipment_choices()
returns table (name text, name_fr text, name_en text)
language sql
stable
security invoker
set search_path = ''
as $$
  select e.name, e.name_fr, e.name_en
  from public.equipment e
  where e.seeded or exists (select 1 from public.recipes r where r.equipment @> array[e.name])
  order by e.name_key;
$$;
revoke execute on function public.equipment_choices() from public, anon;
grant execute on function public.equipment_choices() to authenticated;

-- 4. English names of the start lists ---------------------------------------------------------------------
-- An English name whose key already belongs to another item (a user added "potato" as its own item) is
-- skipped, not an error; the administrator merges the duplicate afterwards (R-022). British English.
-- Extra synonyms ("tablespoon", "teaspoon", "potatoes") are language neutral.
update public.ingredients i
set name_en = v.en
from (values
  ('ui', 'onion'), ('rode ui', 'red onion'), ('sjalot', 'shallot'), ('knoflook', 'garlic'), ('prei', 'leek'),
  ('lente-ui', 'spring onion'), ('wortel', 'carrot'), ('aardappel', 'potato'), ('zoete aardappel', 'sweet potato'),
  ('tomaat', 'tomato'), ('kerstomaat', 'cherry tomato'), ('komkommer', 'cucumber'), ('courgette', 'courgette'),
  ('aubergine', 'aubergine'), ('paprika', 'bell pepper'), ('rode paprika', 'red pepper'),
  ('chilipeper', 'chilli pepper'), ('broccoli', 'broccoli'), ('bloemkool', 'cauliflower'),
  ('spruitjes', 'Brussels sprouts'), ('spinazie', 'spinach'), ('sla', 'lettuce'), ('rucola', 'rocket'),
  ('witte kool', 'white cabbage'), ('rode kool', 'red cabbage'), ('spitskool', 'pointed cabbage'),
  ('boerenkool', 'kale'), ('witloof', 'chicory'), ('venkel', 'fennel'), ('selderij', 'celery'),
  ('pompoen', 'pumpkin'), ('champignons', 'mushrooms'), ('erwten', 'peas'), ('sperziebonen', 'green beans'),
  ('mais', 'sweetcorn'), ('radijs', 'radish'), ('rode biet', 'beetroot'), ('pastinaak', 'parsnip'),
  ('asperges', 'asparagus'), ('artisjok', 'artichoke'), ('avocado', 'avocado'), ('olijven', 'olives'),
  ('appel', 'apple'), ('peer', 'pear'), ('banaan', 'banana'), ('citroen', 'lemon'), ('limoen', 'lime'),
  ('sinaasappel', 'orange'), ('aardbei', 'strawberry'), ('framboos', 'raspberry'), ('bosbes', 'blueberry'),
  ('druiven', 'grapes'), ('mango', 'mango'), ('ananas', 'pineapple'), ('perzik', 'peach'), ('kers', 'cherry'),
  ('watermeloen', 'watermelon'), ('kiwi', 'kiwi'), ('rozijnen', 'sultanas'), ('abrikoos', 'apricot'),
  ('dadels', 'dates'), ('vijgen', 'figs'), ('kokosnoot', 'coconut'),
  ('peterselie', 'parsley'), ('basilicum', 'basil'), ('koriander', 'coriander'), ('munt', 'mint'),
  ('tijm', 'thyme'), ('rozemarijn', 'rosemary'), ('salie', 'sage'), ('dille', 'dill'), ('bieslook', 'chives'),
  ('laurier', 'bay leaf'), ('oregano', 'oregano'), ('kaneel', 'cinnamon'), ('kurkuma', 'turmeric'),
  ('komijn', 'cumin'), ('gember', 'ginger'), ('nootmuskaat', 'nutmeg'), ('kruidnagel', 'cloves'),
  ('paprikapoeder', 'paprika powder'), ('currypoeder', 'curry powder'), ('cayennepeper', 'cayenne pepper'),
  ('peper', 'pepper'), ('zout', 'salt'), ('saffraan', 'saffron'), ('vanille', 'vanilla'),
  ('garam masala', 'garam masala'),
  ('melk', 'milk'), ('boter', 'butter'), ('room', 'cream'), ('slagroom', 'whipping cream'),
  ('yoghurt', 'yoghurt'), ('kwark', 'quark'), ('crème fraîche', 'crème fraîche'), ('roomkaas', 'cream cheese'),
  ('mascarpone', 'mascarpone'), ('ricotta', 'ricotta'), ('mozzarella', 'mozzarella'), ('parmezaan', 'parmesan'),
  ('kaas', 'cheese'), ('geraspte kaas', 'grated cheese'), ('feta', 'feta'), ('geitenkaas', 'goat''s cheese'),
  ('ei', 'egg'), ('eidooier', 'egg yolk'), ('eiwit', 'egg white'),
  ('kip', 'chicken'), ('kipfilet', 'chicken breast'), ('gehakt', 'mince'), ('rundvlees', 'beef'),
  ('varkensvlees', 'pork'), ('lamsvlees', 'lamb'), ('spekjes', 'diced bacon'), ('ham', 'ham'),
  ('worst', 'sausage'), ('zalm', 'salmon'), ('tonijn', 'tuna'), ('garnalen', 'prawns'), ('kabeljauw', 'cod'),
  ('bloem', 'flour'), ('suiker', 'sugar'), ('bruine suiker', 'brown sugar'), ('poedersuiker', 'icing sugar'),
  ('honing', 'honey'), ('rijst', 'rice'), ('pasta', 'pasta'), ('spaghetti', 'spaghetti'),
  ('macaroni', 'macaroni'), ('noedels', 'noodles'), ('couscous', 'couscous'), ('quinoa', 'quinoa'),
  ('havermout', 'porridge oats'), ('brood', 'bread'), ('paneermeel', 'breadcrumbs'),
  ('bakpoeder', 'baking powder'), ('zuiveringszout', 'bicarbonate of soda'), ('gist', 'yeast'),
  ('maizena', 'cornflour'), ('kikkererwten', 'chickpeas'), ('linzen', 'lentils'), ('witte bonen', 'white beans'),
  ('kidneybonen', 'kidney beans'), ('tofu', 'tofu'), ('amandelen', 'almonds'), ('walnoten', 'walnuts'),
  ('hazelnoten', 'hazelnuts'), ('cashewnoten', 'cashew nuts'), ('pinda''s', 'peanuts'),
  ('pijnboompitten', 'pine nuts'), ('zonnebloempitten', 'sunflower seeds'), ('sesamzaad', 'sesame seeds'),
  ('chocolade', 'chocolate'), ('cacaopoeder', 'cocoa powder'), ('pindakaas', 'peanut butter'),
  ('water', 'water'), ('olijfolie', 'olive oil'), ('zonnebloemolie', 'sunflower oil'), ('azijn', 'vinegar'),
  ('balsamicoazijn', 'balsamic vinegar'), ('sojasaus', 'soy sauce'), ('tomatenpuree', 'tomato puree'),
  ('tomatensaus', 'tomato sauce'), ('passata', 'passata'), ('ketchup', 'ketchup'), ('mayonaise', 'mayonnaise'),
  ('mosterd', 'mustard'), ('kokosmelk', 'coconut milk'), ('bouillon', 'stock'),
  ('groentebouillon', 'vegetable stock'), ('kippenbouillon', 'chicken stock'), ('witte wijn', 'white wine'),
  ('rode wijn', 'red wine'), ('bier', 'beer'), ('worcestersaus', 'Worcestershire sauce'),
  ('sriracha', 'sriracha'), ('pesto', 'pesto'), ('hummus', 'hummus'), ('tahin', 'tahini'), ('sambal', 'sambal')
) as v(nl, en)
where i.name_nl = v.nl and i.name_en is null
  and not exists (select 1 from public.ingredient_keys k
                  where k.key = public.item_key(v.en) and k.ingredient_id <> i.id);

update public.ingredients i
set synonyms = i.synonyms || array['potatoes']
where i.name_nl = 'aardappel' and i.name_en = 'potato'
  and not exists (select 1 from public.ingredient_keys k where k.key = 'potatoes' and k.ingredient_id <> i.id);

update public.units u
set name_en = v.en
from (values
  ('g', 'g'), ('kg', 'kg'), ('mg', 'mg'), ('ml', 'ml'), ('cl', 'cl'), ('dl', 'dl'), ('l', 'l'),
  ('el', 'tbsp'), ('tl', 'tsp'), ('koffielepel', 'coffee spoon'), ('stuk', 'piece'), ('snuf', 'pinch'),
  ('teentje', 'clove'), ('takje', 'sprig'), ('blik', 'tin'), ('bosje', 'bunch'), ('pot', 'jar'),
  ('pak', 'pack'), ('zakje', 'sachet'), ('plak', 'slice'), ('blaadje', 'leaf'), ('kop', 'cup'),
  ('scheut', 'splash'), ('mespunt', 'knife point'), ('stengel', 'stalk'), ('doos', 'box'),
  ('fles', 'bottle'), ('bakje', 'tub'), ('rol', 'roll'), ('bol', 'ball')
) as v(nl, en)
where u.name_nl = v.nl and u.name_en is null
  and not exists (select 1 from public.unit_keys k where k.key = public.item_key(v.en) and k.unit_id <> u.id);

update public.units u
set synonyms = u.synonyms || array[v.syn]
from (values ('el', 'tbsp', 'tablespoon'), ('tl', 'tsp', 'teaspoon')) as v(nl, en, syn)
where u.name_nl = v.nl and u.name_en = v.en
  and not exists (select 1 from public.unit_keys k where k.key = public.item_key(v.syn) and k.unit_id <> u.id);

do $$
begin
  if (select count(*) from public.ingredients where name_en is not null) < 150 then
    raise exception 'too few English ingredient names in the start list';
  end if;
  if (select count(*) from public.units where name_en is not null) < 25 then
    raise exception 'too few English unit names in the start list';
  end if;
end;
$$;

-- 5. add_ingredient and add_unit accept 'en' --------------------------------------------------------------
create or replace function public.add_ingredient(p_name text, p_lang text)
returns table (id uuid, created boolean)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_lang is null or p_lang not in ('nl', 'fr', 'en') then
    raise exception 'language must be nl, fr or en' using errcode = '22023';
  end if;
  select k.ingredient_id into v_id from public.ingredient_keys k where k.key = public.item_key(p_name);
  if v_id is not null then
    return query select v_id, false;
    return;
  end if;
  begin
    if p_lang = 'nl' then
      insert into public.ingredients (name_nl) values (p_name) returning ingredients.id into v_id;
    elsif p_lang = 'fr' then
      insert into public.ingredients (name_fr) values (p_name) returning ingredients.id into v_id;
    else
      insert into public.ingredients (name_en) values (p_name) returning ingredients.id into v_id;
    end if;
    return query select v_id, true;
  exception when unique_violation then
    select k.ingredient_id into v_id from public.ingredient_keys k where k.key = public.item_key(p_name);
    if v_id is null then raise; end if;
    return query select v_id, false;
  end;
end;
$$;

create or replace function public.add_unit(p_name text, p_lang text)
returns table (id uuid, created boolean)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_lang is null or p_lang not in ('nl', 'fr', 'en') then
    raise exception 'language must be nl, fr or en' using errcode = '22023';
  end if;
  select k.unit_id into v_id from public.unit_keys k where k.key = public.item_key(p_name);
  if v_id is not null then
    return query select v_id, false;
    return;
  end if;
  begin
    if p_lang = 'nl' then
      insert into public.units (name_nl) values (p_name) returning units.id into v_id;
    elsif p_lang = 'fr' then
      insert into public.units (name_fr) values (p_name) returning units.id into v_id;
    else
      insert into public.units (name_en) values (p_name) returning units.id into v_id;
    end if;
    return query select v_id, true;
  exception when unique_violation then
    select k.unit_id into v_id from public.unit_keys k where k.key = public.item_key(p_name);
    if v_id is null then raise; end if;
    return query select v_id, false;
  end;
end;
$$;

create or replace function public.add_unit(p_name text, p_lang text, p_measure text, p_factor numeric)
returns table (id uuid, created boolean)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_lang is null or p_lang not in ('nl', 'fr', 'en') then
    raise exception 'language must be nl, fr or en' using errcode = '22023';
  end if;
  select k.unit_id into v_id from public.unit_keys k where k.key = public.item_key(p_name);
  if v_id is not null then
    return query select v_id, false;
    return;
  end if;
  begin
    if p_lang = 'nl' then
      insert into public.units (name_nl, measure, factor) values (p_name, p_measure, p_factor) returning units.id into v_id;
    elsif p_lang = 'fr' then
      insert into public.units (name_fr, measure, factor) values (p_name, p_measure, p_factor) returning units.id into v_id;
    else
      insert into public.units (name_en, measure, factor) values (p_name, p_measure, p_factor) returning units.id into v_id;
    end if;
    return query select v_id, true;
  exception when unique_violation then
    select k.unit_id into v_id from public.unit_keys k where k.key = public.item_key(p_name);
    if v_id is null then raise; end if;
    return query select v_id, false;
  end;
end;
$$;

-- 6. Matching and suggestions over three names ------------------------------------------------------------
drop function public.catalog_suggest(text, text, boolean, text);
drop function public.catalog_match(text, text, boolean, text, int);
drop function public.suggest_ingredients(text, boolean, text);
drop function public.suggest_units(text, boolean, text);

create function public.catalog_match(p_kind text, p_term text, p_autocomplete boolean, p_lang text, p_limit int)
returns table (id uuid, name_nl text, name_fr text, name_en text, synonyms text[], matched text, match_kind text,
               distance int, similarity real)
language plpgsql
security definer
stable
set search_path = ''
as $$
declare
  v_term text := public.item_key(p_term);
  v_len int;
  v_max int;
  v_items text;
  v_keys text;
  v_fk text;
begin
  if p_lang is null or p_lang not in ('nl', 'fr', 'en') then
    raise exception 'language must be nl, fr or en' using errcode = '22023';
  end if;
  if p_kind not in ('ingredient', 'unit') then
    raise exception 'unknown kind' using errcode = '22023';
  end if;
  if v_term is null or v_term = '' then return; end if;
  v_len := char_length(v_term);
  v_max := public.dl_max_distance(v_len);
  v_items := case p_kind when 'ingredient' then 'ingredients' else 'units' end;
  v_keys := case p_kind when 'ingredient' then 'ingredient_keys' else 'unit_keys' end;
  v_fk := case p_kind when 'ingredient' then 'ingredient_id' else 'unit_id' end;

  return query execute format($q$
    with scored as (
      select k.%3$I as item_id, k.key,
             case when k.key = $1 then 0
                  when $5 is not null and abs(char_length(k.key) - $4) <= $5 then public.dl_distance(k.key, $1)
             end as dist,
             case when k.key = $1 then 1::real else extensions.similarity(k.key, $1) end as sim
      from public.%2$I k
    ), ranked as (
      select s.item_id, s.key, s.dist, s.sim,
             case when s.key = $1 then 0
                  when $2 and $4 >= 2 and left(s.key, $4) = $1 then 1
                  when $4 >= 4 and ((s.dist is not null and s.dist <= $5) or s.sim >= 0.35::real) then 2
             end as rank
      from scored s
    ), best as (
      select distinct on (r.item_id) r.item_id, r.key, r.dist, r.sim, r.rank
      from ranked r
      where r.rank is not null
      order by r.item_id, r.rank, r.dist nulls last, r.sim desc, r.key
    )
    select i.id, i.name_nl, i.name_fr, i.name_en, i.synonyms,
           (select n from unnest(array[i.name_nl, i.name_fr, i.name_en] || i.synonyms) as t(n)
             where n is not null and public.item_key(n) = b.key limit 1) as matched,
           case b.rank when 0 then 'exact' when 1 then 'prefix' else 'similar' end as match_kind,
           b.dist, b.sim
    from best b
    join public.%1$I i on i.id = b.item_id
    order by b.rank, b.dist nulls last, b.sim desc,
             public.item_key(case $3 when 'en' then coalesce(i.name_en, i.name_nl, i.name_fr)
                                     when 'fr' then coalesce(i.name_fr, i.name_nl, i.name_en)
                                     else coalesce(i.name_nl, i.name_fr, i.name_en) end),
             i.id
    limit $6
  $q$, v_items, v_keys, v_fk)
  using v_term, p_autocomplete, p_lang, v_len, v_max, p_limit;
end;
$$;

create function public.catalog_suggest(p_kind text, p_term text, p_autocomplete boolean, p_lang text)
returns table (id uuid, name_nl text, name_fr text, name_en text, matched text, match_kind text, distance int,
               similarity real)
language plpgsql
security definer
stable
set search_path = ''
as $$
begin
  return query
    select m.id, m.name_nl, m.name_fr, m.name_en, m.matched, m.match_kind, m.distance, m.similarity
    from public.catalog_match(p_kind, p_term, p_autocomplete, p_lang, 5) m;
end;
$$;

create function public.suggest_ingredients(p_term text, p_autocomplete boolean, p_lang text)
returns table (id uuid, name_nl text, name_fr text, name_en text, matched text, match_kind text, distance int,
               similarity real)
language plpgsql
security definer
stable
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return query select * from public.catalog_suggest('ingredient', p_term, p_autocomplete, p_lang);
end;
$$;

create function public.suggest_units(p_term text, p_autocomplete boolean, p_lang text)
returns table (id uuid, name_nl text, name_fr text, name_en text, matched text, match_kind text, distance int,
               similarity real)
language plpgsql
security definer
stable
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return query select * from public.catalog_suggest('unit', p_term, p_autocomplete, p_lang);
end;
$$;

revoke execute on function
  public.catalog_match(text, text, boolean, text, int),
  public.catalog_suggest(text, text, boolean, text),
  public.suggest_ingredients(text, boolean, text), public.suggest_units(text, boolean, text)
  from public, anon, authenticated;
grant execute on function public.suggest_ingredients(text, boolean, text), public.suggest_units(text, boolean, text)
  to authenticated;

-- 7. Search over three names ------------------------------------------------------------------------------
create or replace function public.search_recipes(
  p_terms text[],
  p_without text[] default '{}',
  p_min integer default null
)
returns table (
  id uuid,
  title text,
  created_at timestamptz,
  prep_minutes integer,
  total_minutes integer,
  equipment text[],
  dish_tags text[],
  trait_tags text[],
  photos jsonb,
  family_id uuid,
  rating_avg numeric,
  rating_count integer,
  author_name text,
  match_count integer,
  term_count integer,
  is_favorite boolean
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_tk text[];
  v_ti uuid[];
  v_tg text[];
  v_wk text[];
  v_wi uuid[];
  v_unique integer;
  v_n integer;
  v_k integer;
begin
  select coalesce(array_agg(q.fk order by q.fk), '{}'), coalesce(array_agg(q.item order by q.fk), '{}'),
         coalesce(array_agg(coalesce(q.item::text, q.fk) order by q.fk), '{}')
    into v_tk, v_ti, v_tg
    from (
      select distinct on (public.fold_key(x)) public.fold_key(x) as fk,
             (select ik.ingredient_id from public.ingredient_keys ik where ik.key = public.item_key(x)) as item
        from unnest(coalesce(p_terms, '{}')) as x
       where public.fold_key(x) is not null and public.fold_key(x) <> ''
       order by public.fold_key(x)
    ) q;
  select coalesce(array_agg(q.fk order by q.fk), '{}'), coalesce(array_agg(q.item order by q.fk), '{}')
    into v_wk, v_wi
    from (
      select distinct on (public.fold_key(x)) public.fold_key(x) as fk,
             (select ik.ingredient_id from public.ingredient_keys ik where ik.key = public.item_key(x)) as item
        from unnest(coalesce(p_without, '{}')) as x
       where public.fold_key(x) is not null and public.fold_key(x) <> ''
       order by public.fold_key(x)
    ) q;

  v_unique := cardinality(v_tk);
  if v_unique > 10 then
    raise exception 'at most 10 search terms' using errcode = '22023';
  end if;
  if cardinality(v_wk) > 10 then
    raise exception 'at most 10 without terms' using errcode = '22023';
  end if;
  select count(distinct g) into v_n from unnest(v_tg) as g;

  if v_unique > 0 and p_min is not null and (p_min < 1 or p_min > v_unique) then
    raise exception 'minimum must be between 1 and %', v_unique using errcode = '22023';
  end if;
  v_k := least(coalesce(p_min, v_n), v_n);

  return query
  select r.id, r.title, r.created_at, r.prep_minutes, r.total_minutes, r.equipment, r.dish_tags, r.trait_tags,
         r.photos, r.family_id, public.rating_avg(r), public.rating_count(r), p.display_name,
         m.cnt, v_n, public.is_favorite(r)
    from public.recipes r
    left join public.profiles p on p.id = r.author_id
    cross join lateral (
      with ln as (
        select public.fold_key(i ->> 'name') as fk,
               b.iid,
               (select ik.ingredient_id from public.ingredient_keys ik where ik.key = public.item_key(i ->> 'name')) as nameitem,
               public.fold_key(ing.name_nl) as nl,
               public.fold_key(ing.name_fr) as fr,
               public.fold_key(ing.name_en) as en
          from jsonb_array_elements(case when jsonb_typeof(r.ingredients) = 'array' then r.ingredients else '[]'::jsonb end) as i
          cross join lateral (
            select case when jsonb_typeof(i -> 'ingredient_id') = 'string' then (i ->> 'ingredient_id')::uuid end as iid
          ) b
          left join public.ingredients ing on ing.id = b.iid
      )
      select (
               select count(distinct t.g)::integer
                 from unnest(v_tk, v_ti, v_tg) as t(k, item, g)
                where exists (
                  select 1 from ln
                   where (t.item is not null and (ln.iid = t.item or ln.nameitem = t.item))
                      or strpos(ln.fk, t.k) > 0
                      or strpos(ln.nl, t.k) > 0
                      or strpos(ln.fr, t.k) > 0
                      or strpos(ln.en, t.k) > 0
                )
             ) as cnt,
             exists (
               select 1
                 from unnest(v_wk, v_wi) as w(k, item)
                where exists (
                  select 1 from ln
                   where (w.item is not null and (ln.iid = w.item or ln.nameitem = w.item))
                      or strpos(ln.fk, w.k) > 0
                      or strpos(ln.nl, w.k) > 0
                      or strpos(ln.fr, w.k) > 0
                      or strpos(ln.en, w.k) > 0
                )
             ) as excluded
    ) m
   where (v_n = 0 or m.cnt >= v_k)
     and not m.excluded
   order by m.cnt desc, r.created_at desc;
end;
$$;

create or replace function public.search_term_info(p_terms text[], p_lang text)
returns table (term text, item_id uuid, suggestion_id uuid, suggestion_name text)
language plpgsql
security definer
stable
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if p_lang is null or p_lang not in ('nl', 'fr', 'en') then
    raise exception 'language must be nl, fr or en' using errcode = '22023';
  end if;
  if cardinality(coalesce(p_terms, '{}')) > 20 then
    raise exception 'at most 20 terms' using errcode = '22023';
  end if;

  return query
  select x.t,
         (select ik.ingredient_id from public.ingredient_keys ik where ik.key = public.item_key(x.t)),
         s.id,
         case when s.id is null then null
              when p_lang = 'en' then coalesce(s.name_en, s.name_nl, s.name_fr)
              when p_lang = 'fr' then coalesce(s.name_fr, s.name_nl, s.name_en)
              else coalesce(s.name_nl, s.name_fr, s.name_en) end
    from unnest(coalesce(p_terms, '{}')) as x(t)
    left join lateral (
      select c.id, c.name_nl, c.name_fr, c.name_en
        from public.catalog_suggest('ingredient', x.t, false, p_lang) c
       where c.match_kind = 'similar'
         and not exists (select 1 from public.ingredient_keys ik where ik.key = public.item_key(x.t))
       limit 1
    ) s on true;
end;
$$;

-- 8. Administration ---------------------------------------------------------------------------------------
drop function public.admin_list_catalog(text, text, text);
create function public.admin_list_catalog(p_kind text, p_term text, p_lang text)
returns table (id uuid, name_nl text, name_fr text, name_en text, synonyms text[], use_count int, matched text,
               match_kind text, measure text, factor numeric)
language plpgsql
security definer
stable
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'administrators only' using errcode = '42501';
  end if;
  if p_lang is null or p_lang not in ('nl', 'fr', 'en') then
    raise exception 'language must be nl, fr or en' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('ingredient', 'unit') then
    raise exception 'unknown kind' using errcode = '22023';
  end if;
  if public.item_key(p_term) is null or public.item_key(p_term) = '' then
    return query execute format($q$
      select i.id, i.name_nl, i.name_fr, i.name_en, i.synonyms, public.catalog_use_count($1, i.id),
             null::text, null::text, %s, %s
      from public.%I i
      order by public.item_key(case $2 when 'en' then coalesce(i.name_en, i.name_nl, i.name_fr)
                                       when 'fr' then coalesce(i.name_fr, i.name_nl, i.name_en)
                                       else coalesce(i.name_nl, i.name_fr, i.name_en) end) collate "C", i.id
    $q$,
      case p_kind when 'unit' then 'i.measure' else 'null::text' end,
      case p_kind when 'unit' then 'i.factor' else 'null::numeric' end,
      case p_kind when 'ingredient' then 'ingredients' else 'units' end)
    using p_kind, p_lang;
  else
    return query
      select m.id, m.name_nl, m.name_fr, m.name_en, m.synonyms, public.catalog_use_count(p_kind, m.id), m.matched,
             m.match_kind,
             case when p_kind = 'unit' then u.measure end, case when p_kind = 'unit' then u.factor end
      from public.catalog_match(p_kind, p_term, true, p_lang, null) m
      left join public.units u on p_kind = 'unit' and u.id = m.id;
  end if;
end;
$$;

drop function public.admin_update_catalog(text, uuid, text, text, text[], text, numeric);
create function public.admin_update_catalog(
  p_kind text, p_id uuid, p_name_nl text, p_name_fr text, p_name_en text, p_synonyms text[],
  p_measure text default null, p_factor numeric default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n text;
  v_key text;
  v_other uuid;
begin
  if not public.is_admin() then
    raise exception 'administrators only' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('ingredient', 'unit') then
    raise exception 'unknown kind' using errcode = '22023';
  end if;
  if p_kind = 'ingredient' and p_measure is not null then
    raise exception 'an ingredient has no kind' using errcode = '22023';
  end if;
  foreach v_n in array array[p_name_nl, p_name_fr, p_name_en] || coalesce(p_synonyms, '{}') loop
    v_key := public.item_key(v_n);
    if v_key is null or v_key = '' then continue; end if;
    if p_kind = 'ingredient' then
      select k.ingredient_id into v_other from public.ingredient_keys k where k.key = v_key and k.ingredient_id <> p_id;
    else
      select k.unit_id into v_other from public.unit_keys k where k.key = v_key and k.unit_id <> p_id;
    end if;
    if v_other is not null then
      raise exception 'key already used by another item' using errcode = '23505', detail = v_other::text;
    end if;
  end loop;
  begin
    if p_kind = 'ingredient' then
      update public.ingredients
      set name_nl = p_name_nl, name_fr = p_name_fr, name_en = p_name_en, synonyms = coalesce(p_synonyms, '{}')
      where id = p_id;
    else
      update public.units
      set name_nl = p_name_nl, name_fr = p_name_fr, name_en = p_name_en, synonyms = coalesce(p_synonyms, '{}'),
          measure = coalesce(p_measure, measure),
          factor = case when p_measure is null then factor else p_factor end
      where id = p_id;
    end if;
  exception when unique_violation then
    foreach v_n in array array[p_name_nl, p_name_fr, p_name_en] || coalesce(p_synonyms, '{}') loop
      v_key := public.item_key(v_n);
      if v_key is null or v_key = '' then continue; end if;
      if p_kind = 'ingredient' then
        select k.ingredient_id into v_other from public.ingredient_keys k where k.key = v_key and k.ingredient_id <> p_id;
      else
        select k.unit_id into v_other from public.unit_keys k where k.key = v_key and k.unit_id <> p_id;
      end if;
      if v_other is not null then
        raise exception 'key already used by another item' using errcode = '23505', detail = v_other::text;
      end if;
    end loop;
    raise;
  end;
  if not found then
    raise exception 'item not found' using errcode = 'P0002';
  end if;
end;
$$;

-- Merge: the names of A (nl, fr and en) and its synonyms become synonyms of B.
create or replace function public.admin_merge_catalog(p_kind text, p_from uuid, p_into uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_field text;
  v_names text[];
  v_locked int;
begin
  if not public.is_admin() then
    raise exception 'administrators only' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('ingredient', 'unit') then
    raise exception 'unknown kind' using errcode = '22023';
  end if;
  if p_from is null or p_into is null or p_from = p_into then
    raise exception 'cannot merge an item into itself' using errcode = '22023';
  end if;
  v_field := case p_kind when 'ingredient' then 'ingredient_id' else 'unit_id' end;

  if p_kind = 'ingredient' then
    select count(*) into v_locked from (
      select 1 from public.ingredients where id in (p_from, p_into) order by id for update) l;
  else
    select count(*) into v_locked from (
      select 1 from public.units where id in (p_from, p_into) order by id for update) l;
  end if;
  if v_locked <> 2 then
    raise exception 'item not found' using errcode = 'P0002';
  end if;

  update public.recipes r
  set ingredients = (
    select jsonb_agg(
             case when e.value ->> v_field = p_from::text
                  then jsonb_set(e.value, array[v_field], to_jsonb(p_into::text))
                  else e.value end
             order by e.ord)
    from jsonb_array_elements(r.ingredients) with ordinality e(value, ord))
  where r.ingredients @> jsonb_build_array(jsonb_build_object(v_field, p_from::text));

  if p_kind = 'ingredient' then
    select array[a.name_nl, a.name_fr, a.name_en] || a.synonyms into v_names from public.ingredients a where a.id = p_from;
    delete from public.ingredients where id = p_from;
    begin
      update public.ingredients b
      set synonyms = b.synonyms || array(select n from unnest(v_names) n where n is not null)
      where b.id = p_into;
    exception when check_violation then
      raise exception 'too many synonyms after merge' using errcode = '23514', detail = 'too_many_synonyms';
    end;
  else
    select array[a.name_nl, a.name_fr, a.name_en] || a.synonyms into v_names from public.units a where a.id = p_from;
    delete from public.units where id = p_from;
    begin
      update public.units b
      set synonyms = b.synonyms || array(select n from unnest(v_names) n where n is not null)
      where b.id = p_into;
    exception when check_violation then
      raise exception 'too many synonyms after merge' using errcode = '23514', detail = 'too_many_synonyms';
    end;
  end if;
end;
$$;

revoke execute on function
  public.admin_list_catalog(text, text, text),
  public.admin_update_catalog(text, uuid, text, text, text, text[], text, numeric)
  from public, anon;
grant execute on function
  public.admin_list_catalog(text, text, text),
  public.admin_update_catalog(text, uuid, text, text, text, text[], text, numeric)
  to authenticated;

notify pgrst, 'reload schema';
