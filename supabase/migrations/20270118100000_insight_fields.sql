-- Orbit, Insights (step 7b): which fields of science a notice is about.
--
-- One answer per notice, kept on the notice. The list of fields is in the
-- code (src/lib/orbit/insights/field-list.ts), so a key is not checked here.
--
--   insight_fields            one or two field keys when kind is 'fields',
--                             otherwise empty.
--   insight_fields_kind       'fields'; 'any' (the science is open, or spans
--                             many fields); 'outside' (none of the fields);
--                             'unsettled' (too little text, or an unsure
--                             reading). Null = not read yet.
--   insight_fields_basis      'reading' (with a quotation checked against
--                             the notice), or 'reviewer' (a person decided).
--                             A reading never replaces a person's decision.
--   insight_fields_evidence   the quotations, the reason, whether it pays
--                             for research, who read it, and the edition of
--                             the list it was read against.
--   insight_fields_text_hash  a fingerprint of the text that was read. When
--                             it no longer matches, the notice is read again.
--
-- Matching reads none of these. The app and the script work without them
-- until this is applied; nothing can be stored before then.
--
-- Undo: ALTER TABLE public.funding_opportunities DROP COLUMN insight_fields,
--   DROP COLUMN insight_fields_kind, DROP COLUMN insight_fields_basis,
--   DROP COLUMN insight_fields_evidence, DROP COLUMN insight_fields_text_hash,
--   DROP COLUMN insight_fields_at;

ALTER TABLE public.funding_opportunities
  ADD COLUMN IF NOT EXISTS insight_fields TEXT[],
  ADD COLUMN IF NOT EXISTS insight_fields_kind TEXT,
  ADD COLUMN IF NOT EXISTS insight_fields_basis TEXT,
  ADD COLUMN IF NOT EXISTS insight_fields_evidence JSONB,
  ADD COLUMN IF NOT EXISTS insight_fields_text_hash TEXT,
  ADD COLUMN IF NOT EXISTS insight_fields_at TIMESTAMPTZ;

ALTER TABLE public.funding_opportunities
  DROP CONSTRAINT IF EXISTS funding_opportunities_insight_fields_check,
  ADD CONSTRAINT funding_opportunities_insight_fields_check CHECK (
    (insight_fields_kind IS NULL AND insight_fields IS NULL AND insight_fields_basis IS NULL)
    OR (
      insight_fields_kind IS NOT NULL AND insight_fields IS NOT NULL AND insight_fields_basis IS NOT NULL
      AND insight_fields_basis IN ('reading', 'reviewer')
      AND (
        (insight_fields_kind = 'fields' AND cardinality(insight_fields) BETWEEN 1 AND 2)
        OR (insight_fields_kind IN ('any', 'outside', 'unsettled') AND cardinality(insight_fields) = 0)
      )
    )
  );

COMMENT ON COLUMN public.funding_opportunities.insight_fields IS
  'Insights only: the one or two fields of science the notice is about, by key. Matching never reads it.';
COMMENT ON COLUMN public.funding_opportunities.insight_fields_kind IS
  'fields, any (open or many fields), outside (none of the fields), unsettled. Null = not read yet, which is not the same as outside.';

NOTIFY pgrst, 'reload schema';
