-- The written part of a research theme's chapter on a person's Research
-- page: a few research questions and a few findings
-- (src/lib/orbit/people/theme-writeups.ts).
--
-- Why a new table. Prospera's copy of Atlas holds no questions and no
-- findings, and that copy is replaced whole whenever Atlas publishes, so
-- nothing of Prospera's own can live in it. A write-up is Prospera's writing
-- about one theme of one person, kept here, beside the copy and not in it.
-- Dropping this table puts every chapter back exactly as it was.
--
--   investigator_id   the person, by Prospera's own record for them.
--   theme             the theme's name, lower case with single spaces
--                     (writeupKey). One write-up for each theme of a person.
--                     When Atlas renames a theme its old write-up is simply
--                     no longer found.
--   protocol          the version of the instructions it was written under.
--   model             what wrote it, as reported.
--   at                when.
--   text              { questions: [{ text, pmids }],
--                       findings: [{ text, matters, pmid }] }.
--                     Every sentence names the papers it rests on. The page
--                     shows a sentence only while those are still counted
--                     papers of the theme, so a stale one hides itself. No
--                     person's name is stored here.
--
-- Who can read it. Every signed-in user, as with the research record itself.
-- Only the service role can write: a write-up is saved by
-- scripts/theme-writeups.ts after it has passed every check.
--
-- The app reads this table tolerantly: on a database without it, and for any
-- theme without a row, the chapter shows what it does today. So the code can
-- be deployed before this is applied.
--
-- Undo: DROP TABLE public.theme_writeups;

create table if not exists public.theme_writeups (
  investigator_id uuid not null references public.investigators on delete cascade,
  theme text not null check (char_length(theme) between 1 and 200 and theme = lower(theme)),
  protocol text not null check (char_length(protocol) between 1 and 60),
  model text not null check (char_length(model) between 1 and 120),
  at timestamptz not null default now(),
  text jsonb not null check (jsonb_typeof(text) = 'object'),
  primary key (investigator_id, theme)
);

comment on table public.theme_writeups is
  'Research questions and findings written for one theme of one person''s research, shown in the theme''s chapter on their Research page while the papers each sentence names are still counted papers of that theme. Written only by scripts/theme-writeups.ts after every check passes.';

alter table public.theme_writeups enable row level security;
revoke all on public.theme_writeups from public, anon, authenticated;
grant select on public.theme_writeups to authenticated;
grant all on public.theme_writeups to service_role;
drop policy if exists theme_writeups_read on public.theme_writeups;
create policy theme_writeups_read on public.theme_writeups for select to authenticated using (true);

select public.beta_gate_apply();
