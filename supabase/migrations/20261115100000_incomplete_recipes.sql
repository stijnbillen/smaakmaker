-- T-035 (R-039): incomplete recipes. Steps and both times become optional.

-- Only checks are dropped or loosened; no row is read or rewritten. A check on null passes, so the range
-- and the order (total >= prep) apply only to the times that are filled in.
alter table public.recipes
  drop constraint recipes_prep_required,
  drop constraint recipes_total_required;

-- Zero steps are allowed now; a present step is still 1-1000 characters, at most 40 steps.
create or replace function public.recipe_steps_valid(p jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_item jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'array' then return false; end if;
  if jsonb_array_length(p) not between 0 and 40 then return false; end if;
  for v_item in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(v_item) <> 'string' then return false; end if;
    if char_length(v_item #>> '{}') not between 1 and 1000 then return false; end if;
  end loop;
  return true;
end;
$$;
