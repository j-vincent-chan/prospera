-- Messages between an investigator and their office, and the checklist they
-- share on a pursuit (Investigator view plan, step 9).
--
-- investigator_messages
--   One row for one message about one notice.
--   from_side     who wrote it: the person, or someone at their office.
--   author_id     the office account that wrote it. Null for the person, who
--                 is named by investigator_id.
--   author_name   the writer's name as it stood that day.
--   to_name       the strategist the person was answering, where one had
--                 written to them. The whole office can read it either way.
--   settled_at    the other side said it needs no answer. Nothing records
--                 that a message was opened or read.
--
-- investigator_tasks
--   One row for one thing to do on a pursuit. Either side adds and ticks;
--   the side that added one can take it away.
--
-- Both are shared by that person and that office, and by no one else. No
-- email carries what a message says. One file names the tables,
-- src/lib/orbit/talk/store.ts, and a test keeps it so.
--
-- Server only: row-level security is on with no policy that lets anyone in,
-- and every grant to the public roles is withdrawn.
--
-- The app reads both tolerantly: without them the controls are not shown.
-- So the code can be deployed before this is applied.
--
-- Undo: DROP TABLE public.investigator_messages, public.investigator_tasks;

CREATE TABLE IF NOT EXISTS public.investigator_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  investigator_id UUID NOT NULL REFERENCES public.investigators (id) ON DELETE CASCADE,
  opportunity_id UUID NOT NULL REFERENCES public.funding_opportunities (id) ON DELETE CASCADE,
  from_side TEXT NOT NULL CHECK (from_side IN ('investigator', 'office')),
  author_id UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  author_name TEXT,
  to_name TEXT,
  body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.investigator_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES public.teams (id) ON DELETE CASCADE,
  investigator_id UUID NOT NULL REFERENCES public.investigators (id) ON DELETE CASCADE,
  opportunity_id UUID NOT NULL REFERENCES public.funding_opportunities (id) ON DELETE CASCADE,
  from_side TEXT NOT NULL CHECK (from_side IN ('investigator', 'office')),
  author_name TEXT,
  body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  done_at TIMESTAMPTZ,
  done_by TEXT
);

COMMENT ON TABLE public.investigator_messages IS
  'What an investigator and their office wrote to each other about a notice. Read by that person and that office only. Server only: no grant to anon or authenticated.';
COMMENT ON TABLE public.investigator_tasks IS
  'The checklist an investigator and their office share on a pursuit. Read by that person and that office only. Server only: no grant to anon or authenticated.';

-- One person's pages read by office and person; the office's own read by office, latest first.
CREATE INDEX IF NOT EXISTS investigator_messages_person_idx ON public.investigator_messages (team_id, investigator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS investigator_messages_team_idx ON public.investigator_messages (team_id, created_at DESC);
CREATE INDEX IF NOT EXISTS investigator_messages_notice_idx ON public.investigator_messages (opportunity_id);
CREATE INDEX IF NOT EXISTS investigator_tasks_person_idx ON public.investigator_tasks (team_id, investigator_id);
CREATE INDEX IF NOT EXISTS investigator_tasks_notice_idx ON public.investigator_tasks (opportunity_id);

ALTER TABLE public.investigator_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investigator_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.investigator_messages, public.investigator_tasks FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.investigator_messages, public.investigator_tasks TO service_role;

-- Every new table joins the invite-only gate.
SELECT public.beta_gate_apply();

NOTIFY pgrst, 'reload schema';
