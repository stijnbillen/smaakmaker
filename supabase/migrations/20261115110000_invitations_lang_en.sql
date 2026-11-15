-- R-035 (T-038): English as third language of an invitation. Only the accepted language values change; rights,
-- daily limit and the administrator check of send_invitation stay as in 20261108100000_email_invitations.sql.
alter table public.invitations drop constraint invitations_lang_check;
alter table public.invitations add constraint invitations_lang_check check (lang in ('nl', 'fr', 'en'));

create or replace function public.send_invitation(p_email text, p_lang text, p_must_be_open boolean)
returns public.invitation_result
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := public.normalize_email(p_email);
  v_lang text := case when p_lang in ('nl', 'fr', 'en') then p_lang end;
  v_admin uuid := auth.uid();
  v_sent timestamptz;
begin
  if not public.is_admin() then
    raise exception 'administrators only' using errcode = '42501';
  end if;
  if not public.is_valid_email_shape(v_email) then
    raise exception 'invalid e-mail address' using errcode = 'IV001';
  end if;
  if exists (select 1 from auth.users u where public.normalize_email(u.email) = v_email and u.email_confirmed_at is not null) then
    raise exception 'address already has an account' using errcode = 'IV002';
  end if;
  if p_must_be_open and not exists (select 1 from public.invitations i where i.email = v_email and i.accepted_at is null) then
    raise exception 'no open invitation' using errcode = 'IV004';
  end if;

  -- One send at a time per administrator, so two parallel calls at 19 cannot both pass the count.
  perform pg_advisory_xact_lock(hashtextextended('invitation_sends:' || v_admin::text, 0));
  if (select count(*) from public.invitation_sends s
       where s.admin_id = v_admin and s.sent_at >= now() - interval '24 hours') >= 20 then
    raise exception 'invitation limit reached' using errcode = 'IV003';
  end if;

  insert into public.invitations as i (email, invited_by, lang, sent_at)
  values (v_email, v_admin, v_lang, now())
  on conflict (email) do update
    set sent_at = now(), lang = excluded.lang, invited_by = excluded.invited_by,
        accepted_at = null, accepted_by = null
  returning i.sent_at into v_sent;

  insert into public.invitation_sends (admin_id, email) values (v_admin, v_email);

  -- An unconfirmed user for this address already exists: the next mail must follow the new language,
  -- and GoTrue does not rewrite the metadata on a repeated request.
  if v_lang is not null then
    update auth.users u
       set raw_user_meta_data = coalesce(u.raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('lang', v_lang)
     where public.normalize_email(u.email) = v_email and u.email_confirmed_at is null;
  end if;

  return row(v_email, v_sent, v_sent + interval '7 days')::public.invitation_result;
end;
$$;

revoke all on function public.send_invitation(text, text, boolean) from public, anon, authenticated;
