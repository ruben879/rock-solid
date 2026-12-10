-- 0025: Several follow-ups per person (Dec 7, 2026).
-- Each follow-up is its own row: a due date (a calendar date, never a time), an optional note, and open or done.
-- Logging a touch never changes a follow-up. Only tapping that follow-up's own Done does (sets done_at).
-- Done rows stay in the data; the app never shows them.
--
-- Moving the old single follow-up over: every contact with a follow_up_on gets one open follow-up with that date and
-- that note. The copy runs only in the same run that creates the table, so running this file again never duplicates
-- or brings back a follow-up. The old contacts.follow_up_on / follow_up_note columns are left as they are (the app
-- stops reading and writing them); nothing is deleted.
-- Run after 0014 through 0024.
--
-- Checks to run right after (read-only):
--   1. Every contact that had a follow-up has exactly one open follow-up with the same date and note. Expect 0 rows:
--        select c.id, c.first_name, c.last_name from public.contacts c
--        where c.follow_up_on is not null
--          and (select count(*) from public.follow_ups f where f.contact_id = c.id and f.done_at is null
--                 and f.due_on = c.follow_up_on and f.note is not distinct from c.follow_up_note) <> 1;
--   2. Lead Jerry Cowen comes through with one open follow-up dated 2026-12-17 (his date was moved from Dec 7 to
--      Dec 17 before this ran). Expect exactly one row, 2026-12-17:
--        select f.due_on, f.note from public.follow_ups f join public.contacts c on c.id = f.contact_id
--        where c.first_name = 'Jerry' and c.last_name = 'Cowen' and f.done_at is null;

do $$
begin
  if to_regclass('public.follow_ups') is null then
    create table public.follow_ups (
      id uuid primary key default gen_random_uuid(),
      brokerage_id uuid not null references public.brokerages(id) on delete cascade,
      agent_id uuid not null references public.profiles(id) on delete cascade,
      contact_id uuid not null references public.contacts(id) on delete cascade,
      due_on date not null,
      note text,
      done_at timestamptz,
      created_at timestamptz not null default now()
    );

    insert into public.follow_ups (brokerage_id, agent_id, contact_id, due_on, note)
    select c.brokerage_id, c.agent_id, c.id, c.follow_up_on, c.follow_up_note
    from public.contacts c
    where c.follow_up_on is not null;
  end if;
end $$;

create index if not exists follow_ups_agent_open_idx on public.follow_ups (agent_id, due_on) where done_at is null;
create index if not exists follow_ups_contact_idx on public.follow_ups (contact_id);

-- Same pattern as touches: the agent owns them; their coach and broker can read them.
alter table public.follow_ups enable row level security;
drop policy if exists "read follow ups" on public.follow_ups;
create policy "read follow ups" on public.follow_ups for select using (public.can_view_agent(agent_id));
drop policy if exists "write own follow ups" on public.follow_ups;
create policy "write own follow ups" on public.follow_ups for all
  using (agent_id = auth.uid())
  with check (
    agent_id = auth.uid() and brokerage_id = public.current_brokerage()
    -- only on your own people
    and exists (select 1 from public.contacts c where c.id = contact_id and c.agent_id = auth.uid())
  );
grant select, insert, update, delete on public.follow_ups to authenticated;
