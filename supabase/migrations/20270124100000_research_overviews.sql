-- The Research overview at the top of a person's Research page: two or three
-- sentences on what their work as a whole is about, the questions that drive
-- it and how its themes connect (src/lib/orbit/people/research-overview.ts).
--
-- Why a new table. Prospera's copy of Atlas holds no such paragraph, and that
-- copy is replaced whole whenever Atlas publishes, so nothing of Prospera's
-- own can live in it. This is Prospera's writing about one person's work,
-- kept beside the copy and beside theme_writeups, which holds the same kind
-- of writing for one theme. Dropping this table puts every Research page
-- back to the paragraph the record itself holds.
--
--   investigator_id   the person, by Prospera's own record for them. One
--                     overview for each person.
--   protocol          the version of the instructions it was written under.
--   model             what wrote it, as reported.
--   at                when.
--   text              { text, themes: [theme key, ...] }. `themes` are the
--                     named themes it was written from. The page shows the
--                     overview only while those are still exactly the
--                     person's named themes, so a stale one hides itself. No
--                     person's name is stored here.
--
-- Who can read it. Every signed-in user, as with the research record itself.
-- Only the service role can write: an overview is saved by
-- scripts/theme-writeups.ts after it has passed every check.
--
-- The app reads this table tolerantly: on a database without it, and for any
-- person without a row, the page shows what it does without one. So the code
-- can be deployed before this is applied.
--
-- Undo: DROP TABLE public.research_overviews;

create table if not exists public.research_overviews (
  investigator_id uuid primary key references public.investigators on delete cascade,
  protocol text not null check (char_length(protocol) between 1 and 60),
  model text not null check (char_length(model) between 1 and 120),
  at timestamptz not null default now(),
  text jsonb not null check (jsonb_typeof(text) = 'object')
);

comment on table public.research_overviews is
  'Two or three sentences written about one person''s research as a whole, shown at the top of their Research page while the named themes it was written from are still the person''s named themes. Written only by scripts/theme-writeups.ts after every check passes.';

alter table public.research_overviews enable row level security;
revoke all on public.research_overviews from public, anon, authenticated;
grant select on public.research_overviews to authenticated;
grant all on public.research_overviews to service_role;
drop policy if exists research_overviews_read on public.research_overviews;
create policy research_overviews_read on public.research_overviews for select to authenticated using (true);

select public.beta_gate_apply();
