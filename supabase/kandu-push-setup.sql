-- =====================================================================
-- Kandu – push: databasen kalder selv Edge Function "kandu-push"
-- Kør i Supabase SQL Editor, EFTER at kandu.sql er kørt og Edge Function er deployet.
-- Filen kan køres igen (fx for at ændre URL eller tidspunkt).
--
--  1) Når det SIDSTE svar i en afstemning gemmes, kalder en trigger funktionen
--     med det samme -> "Alle har svaret".
--  2) Hver morgen kl. 07.00 UTC (08.00 dansk vintertid, 09.00 sommertid) kalder
--     pg_cron funktionen -> "Svarfristen er overskredet" (og samler evt. glemte op).
--
-- Kaldene sker via pg_net, som sender i baggrunden efter at svaret er gemt,
-- så deltageren mærker intet. Funktionen sender kun det, der er klar, og kun én gang.
-- =====================================================================

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- Adressen på Edge Function. Tjek, at den peger på dit projekt.
create or replace function public.kandu_push_url()
returns text
language sql immutable
as $$ select 'https://qmdqzdatlanyhewjwpzc.supabase.co/functions/v1/kandu-push'::text $$;

-- Kald funktionen (asynkront via pg_net)
create or replace function public.kandu_push_kick()
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  perform net.http_post(
    url     := public.kandu_push_url(),
    body    := '{}'::jsonb,
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
end;
$$;

-- Trigger: kun når et svar gemmes OG nu er det sidste manglende svar.
create or replace function public.kandu_push_on_answer()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if new.answered_at is not null
     and exists (select 1 from public.kandu_polls p
                 where p.id = new.poll_id
                   and p.final_option_id is null
                   and p.notified_all_at is null)
     and not exists (select 1 from public.kandu_participants x
                     where x.poll_id = new.poll_id and x.answered_at is null) then
    perform public.kandu_push_kick();
  end if;
  return null;
end;
$$;

drop trigger if exists kandu_participants_push on public.kandu_participants;
create trigger kandu_participants_push
  after update of answered_at on public.kandu_participants
  for each row execute function public.kandu_push_on_answer();

revoke all on function public.kandu_push_url()       from public, anon, authenticated;
revoke all on function public.kandu_push_kick()      from public, anon, authenticated;
revoke all on function public.kandu_push_on_answer() from public, anon, authenticated;

-- Daglig kørsel. Samme navn erstatter et eksisterende job.
select cron.schedule('kandu-push-dagligt', '0 7 * * *', $$ select public.kandu_push_kick(); $$);

-- Se jobbet:                 select * from cron.job where jobname = 'kandu-push-dagligt';
-- Se seneste kørsler:        select * from cron.job_run_details order by start_time desc limit 5;
-- Se seneste kald til funktionen (status_code 200 = ok):
--                            select id, status_code, content, created from net._http_response order by created desc limit 5;
-- Stop det hele:             select cron.unschedule('kandu-push-dagligt');
--                            drop trigger if exists kandu_participants_push on public.kandu_participants;
