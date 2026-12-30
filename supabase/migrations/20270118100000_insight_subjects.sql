-- Orbit, Insights (step 7b): what a notice is about, as exact subjects.
--
-- One answer per notice, kept on the notice. A subject is a heading of the
-- National Library of Medicine's vocabulary (MeSH), held by its id, which
-- is the same vocabulary Atlas uses for people. The broad fields on screen
-- are worked out from these in the code, so a field can be added, split or
-- renamed without reading any notice again.
--
--   insight_subjects            one to five heading ids when kind is
--                               'subjects', leading ones first; otherwise empty.
--   insight_subjects_kind       'subjects'; 'any' (the science is left open);
--                               'outside' (the vocabulary has no heading for
--                               it); 'unsettled' (too little text, or an
--                               unsure reading). Null = not read yet.
--   insight_subjects_basis      'reading' (with quotations checked against
--                               the notice), or 'reviewer' (a person decided).
--                               A reading never replaces a person's decision.
--   insight_subjects_evidence   each heading's name, whether it leads, and its
--                               quotation; the reason; whether the notice pays
--                               for research; who read it, by which rules.
--   insight_subjects_text_hash  a fingerprint of the text that was read. When
--                               it no longer matches, the notice is read again.
--
-- Matching reads none of these. The app and the script work without them
-- until this is applied; nothing can be stored before then.
--
-- Undo: ALTER TABLE public.funding_opportunities DROP COLUMN insight_subjects,
--   DROP COLUMN insight_subjects_kind, DROP COLUMN insight_subjects_basis,
--   DROP COLUMN insight_subjects_evidence, DROP COLUMN insight_subjects_text_hash,
--   DROP COLUMN insight_subjects_at;

ALTER TABLE public.funding_opportunities
  ADD COLUMN IF NOT EXISTS insight_subjects TEXT[],
  ADD COLUMN IF NOT EXISTS insight_subjects_kind TEXT,
  ADD COLUMN IF NOT EXISTS insight_subjects_basis TEXT,
  ADD COLUMN IF NOT EXISTS insight_subjects_evidence JSONB,
  ADD COLUMN IF NOT EXISTS insight_subjects_text_hash TEXT,
  ADD COLUMN IF NOT EXISTS insight_subjects_at TIMESTAMPTZ;

ALTER TABLE public.funding_opportunities
  DROP CONSTRAINT IF EXISTS funding_opportunities_insight_subjects_check,
  ADD CONSTRAINT funding_opportunities_insight_subjects_check CHECK (
    (insight_subjects_kind IS NULL AND insight_subjects IS NULL AND insight_subjects_basis IS NULL)
    OR (
      insight_subjects_kind IS NOT NULL AND insight_subjects IS NOT NULL AND insight_subjects_basis IS NOT NULL
      AND insight_subjects_basis IN ('reading', 'reviewer')
      AND (
        (insight_subjects_kind = 'subjects' AND cardinality(insight_subjects) BETWEEN 1 AND 5)
        OR (insight_subjects_kind IN ('any', 'outside', 'unsettled') AND cardinality(insight_subjects) = 0)
      )
    )
  );

COMMENT ON COLUMN public.funding_opportunities.insight_subjects IS
  'Insights only: the MeSH headings the notice is about, by descriptor id, leading ones first. Matching never reads it.';
COMMENT ON COLUMN public.funding_opportunities.insight_subjects_kind IS
  'subjects, any (the science is open), outside (no heading for it), unsettled. Null = not read yet, which is not the same as outside.';

NOTIFY pgrst, 'reload schema';
