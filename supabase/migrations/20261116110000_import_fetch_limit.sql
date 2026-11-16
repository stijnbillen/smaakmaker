-- T-041 / R-038: at most 20 fetch attempts per user per 24 hours for importing a recipe from a link.
-- One row per attempt (successful or not); only import_fetch_claim() writes here.
create table public.import_fetches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  fetched_at timestamptz not null default now()
);

create index import_fetches_user_fetched_idx on public.import_fetches (user_id, fetched_at);

alter table public.import_fetches enable row level security;
-- No policies: row-level security then denies everything to the public roles.
revoke all on public.import_fetches from anon, authenticated;
grant all on public.import_fetches to service_role;

-- Counts the attempt for the calling user. false = allowance used up (nothing inserted).
create function public.import_fetch_claim()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;

  -- One claim at a time per user, so parallel calls at 19 cannot both pass the count.
  perform pg_advisory_xact_lock(hashtextextended('import_fetches:' || v_user::text, 0));
  if (select count(*) from public.import_fetches f
       where f.user_id = v_user and f.fetched_at >= now() - interval '24 hours') >= 20 then
    return false;
  end if;

  insert into public.import_fetches (user_id) values (v_user);
  return true;
end;
$$;

revoke all on function public.import_fetch_claim() from public, anon;
grant execute on function public.import_fetch_claim() to authenticated;
