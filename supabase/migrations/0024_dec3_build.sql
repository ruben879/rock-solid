-- Dec 3, 2026 build: Leads, spouse History entries, and the Brokerage Hub (announcements + office calendar). Run after 0023.

-- ---------- Leads: a third sphere, kept out of Today, rocks, counts and the drawing ----------
alter table public.contacts drop constraint if exists contacts_sphere_check;
alter table public.contacts add constraint contacts_sphere_check check (sphere in ('client', 'recruit', 'lead'));

-- ---------- Spouse History entries ("Text to spouse") ----------
-- A record on the spouse's History only. It is not a touch: it never changes last_touch_on, timing, Today or counts.
create table if not exists public.spouse_echoes (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.profiles(id) on delete cascade,
  brokerage_id uuid not null references public.brokerages(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,   -- the spouse whose History shows it
  touch_id uuid not null references public.touches(id) on delete cascade,      -- the touch logged to their partner
  kind text not null,
  occurred_on date not null,
  created_at timestamptz not null default now(),
  unique (touch_id, contact_id)
);
create index if not exists spouse_echoes_by_contact on public.spouse_echoes (contact_id, occurred_on desc);
alter table public.spouse_echoes enable row level security;
drop policy if exists "read spouse echoes" on public.spouse_echoes;
create policy "read spouse echoes" on public.spouse_echoes for select using (public.can_view_agent(agent_id));
revoke insert, update, delete on public.spouse_echoes from anon, authenticated;
grant select on public.spouse_echoes to authenticated;

-- Written by the database whenever one-on-one touches are saved, however they were logged. When the same touch kind
-- reaches both spouses in the same save (a card "spouse as well"), each has a real touch, so no echo is written.
create or replace function public.echo_spouse_touches() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.spouse_echoes (agent_id, brokerage_id, contact_id, touch_id, kind, occurred_on)
  select n.agent_id, n.brokerage_id, c.partner_id, n.id, n.kind, n.occurred_on
  from new_touches n
  join public.contacts c on c.id = n.contact_id
  join public.contacts s on s.id = c.partner_id and s.agent_id = n.agent_id
  where not n.is_group and n.kind <> 'stage' and c.partner_id is not null
    and not exists (select 1 from new_touches m where m.contact_id = c.partner_id and m.kind = n.kind and m.occurred_on = n.occurred_on)
  on conflict (touch_id, contact_id) do nothing;
  return null;
end $$;
drop trigger if exists touches_echo_spouse on public.touches;
create trigger touches_echo_spouse after insert on public.touches
  referencing new table as new_touches for each statement execute function public.echo_spouse_touches();

-- ---------- Brokerage Hub: announcements ----------
-- Posters: the broker, coaches, and anyone the broker adds in Team (brokerages.settings.office_posters, a list of profile ids).
create or replace function public.can_post_office() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p join public.brokerages b on b.id = p.brokerage_id
    where p.id = auth.uid()
      and (p.role in ('broker', 'coach') or coalesce(b.settings->'office_posters', '[]'::jsonb) ? p.id::text)
  )
$$;
revoke all on function public.can_post_office() from public, anon;
grant execute on function public.can_post_office() to authenticated;

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  brokerage_id uuid not null references public.brokerages(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  pushed_at timestamptz                                   -- set by the server once the push went out (never twice)
);
create index if not exists announcements_by_brokerage on public.announcements (brokerage_id, created_at desc);
alter table public.announcements enable row level security;
-- Everyone in the brokerage reads them. Only posters write, and only as themselves. One-way: no replies.
drop policy if exists "read announcements" on public.announcements;
create policy "read announcements" on public.announcements for select using (brokerage_id = public.current_brokerage());
drop policy if exists "post announcements" on public.announcements;
create policy "post announcements" on public.announcements for insert
  with check (author_id = auth.uid() and brokerage_id = public.current_brokerage() and public.can_post_office());
-- The author or the broker can take one down. No edits, so nothing posted is ever silently changed.
drop policy if exists "remove announcements" on public.announcements;
create policy "remove announcements" on public.announcements for delete
  using (brokerage_id = public.current_brokerage() and (author_id = auth.uid() or public.is_broker()));
revoke all on public.announcements from anon;
grant select, insert, delete on public.announcements to authenticated;

-- ---------- Brokerage Hub: office calendar cache (server only) ----------
create table if not exists public.office_cache (
  brokerage_id uuid primary key references public.brokerages(id) on delete cascade,
  fetched_at timestamptz not null,
  payload jsonb not null
);
alter table public.office_cache enable row level security;
revoke all on public.office_cache from anon, authenticated;
grant all on public.office_cache to service_role;

-- Clear Rock's office calendar and the two schedule sheets. Another brokerage gets its own ids here later.
update public.brokerages
   set settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('office', jsonb_build_object(
     'calendar_id', 'admin@clearrockrealty.com',
     'event_sheet_id', '1NVZafLV9jRSVX2W2RYhANVzP2GToJvhyMfHoXkiytAc',
     'lunch_sheet_id', '1rTQ1Pg9uIebJRieZwbYdwafypcYa9keTDT4EmPX21R0'))
 where name = 'Clear Rock Realty';
