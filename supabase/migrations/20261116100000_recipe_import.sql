-- T-040 (R-037): recipe import from pasted text.
-- original_text keeps the pasted text as it was (no trim trigger). Nobody updates it afterwards: the existing
-- column grants for update list their columns and this one is not among them. The insert grant is table-wide.
alter table public.recipes
  add column original_text text null
    constraint recipes_original_text_length check (original_text is null or char_length(original_text) between 1 and 10000);

-- A variant is a recipe of its own and does not copy the original text of its source.
alter table public.recipes
  add constraint recipes_variant_no_original_text check (variant_of is null or original_text is null);

-- Same function as in recipe_ingredient_size, plus the bytes of the original text (counted as stored, untrimmed).
create or replace function public.recipe_text_bytes(r public.recipes)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select
    coalesce(octet_length(r.title), 0)
    + coalesce(octet_length(r.source), 0)
    + coalesce(octet_length(r.note), 0)
    + coalesce(octet_length(r.original_text), 0)
    + case when jsonb_typeof(r.ingredients) = 'array' then coalesce((
        select sum(
          coalesce(octet_length(e ->> 'name'), 0)
          + coalesce(octet_length(e ->> 'unit'), 0)
          + coalesce(octet_length(e ->> 'size'), 0))
        from jsonb_array_elements(r.ingredients) e
        where jsonb_typeof(e) = 'object'
      ), 0) else 0 end
    + case when jsonb_typeof(r.steps) = 'array' then coalesce((
        select sum(octet_length(s #>> '{}'))
        from jsonb_array_elements(r.steps) s
        where jsonb_typeof(s) = 'string'
      ), 0) else 0 end
    + coalesce((select sum(octet_length(n)) from unnest(r.dish_tags) n), 0)
    + coalesce((select sum(octet_length(n)) from unnest(r.trait_tags) n), 0)
    + coalesce((select sum(octet_length(n)) from unnest(r.equipment) n), 0);
$$;

-- Read-only matching of words from a pasted text with the catalogues, in one call. A term matches on its key
-- (case, accents and whitespace do not count) in any language or synonym; without a hit the key without a
-- trailing "s" is tried, then the key plus "s". Exact hits win. Security invoker: the caller's own select rights
-- apply, and nothing is ever written to the catalogues.
create function public.import_match(p_ingredients text[], p_units text[])
returns table (kind text, term text, id uuid, name_nl text, name_fr text, name_en text)
language sql
stable
set search_path = ''
as $$
  select 'ingredient'::text, t.term, i.id, i.name_nl, i.name_fr, i.name_en
  from (select distinct x as term from unnest(coalesce(p_ingredients, '{}'::text[])) x where x is not null) t
  cross join lateral (
    select k.ingredient_id
    from public.ingredient_keys k
    where k.key = any (array[public.item_key(t.term), regexp_replace(public.item_key(t.term), 's$', ''), public.item_key(t.term) || 's'])
    order by array_position(array[public.item_key(t.term), regexp_replace(public.item_key(t.term), 's$', ''), public.item_key(t.term) || 's'], k.key)
    limit 1
  ) m
  join public.ingredients i on i.id = m.ingredient_id
  union all
  select 'unit'::text, t.term, u.id, u.name_nl, u.name_fr, u.name_en
  from (select distinct x as term from unnest(coalesce(p_units, '{}'::text[])) x where x is not null) t
  cross join lateral (
    select k.unit_id
    from public.unit_keys k
    where k.key = any (array[public.item_key(t.term), regexp_replace(public.item_key(t.term), 's$', ''), public.item_key(t.term) || 's'])
    order by array_position(array[public.item_key(t.term), regexp_replace(public.item_key(t.term), 's$', ''), public.item_key(t.term) || 's'], k.key)
    limit 1
  ) m
  join public.units u on u.id = m.unit_id;
$$;
revoke execute on function public.import_match(text[], text[]) from public, anon;
grant execute on function public.import_match(text[], text[]) to authenticated;

notify pgrst, 'reload schema';
