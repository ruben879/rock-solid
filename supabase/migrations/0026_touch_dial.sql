-- 0026: per-person frequency dial (Dec 30, 2026 brief). Additive only.
-- One small number on each contact: -2 Much less, -1 Less, 0 Standard, 1 More, 2 Much more.
-- Every existing contact gets 0 (Standard), so nobody's cadence changes until their dial is moved.
-- No new policy: the existing "write own contacts" policy already lets agents update their own people,
-- and "read contacts" lets coaches and brokers read it.
--
-- Check after running:
--   select touch_dial, count(*) from public.contacts group by touch_dial;   -- expect one row: 0, <all contacts>

alter table public.contacts
  add column if not exists touch_dial smallint not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'contacts_touch_dial_check') then
    alter table public.contacts
      add constraint contacts_touch_dial_check check (touch_dial between -2 and 2);
  end if;
end $$;
