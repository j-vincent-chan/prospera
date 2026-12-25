# Announcement scope: what counts as a Parent announcement

A Parent announcement is NIH's general notice for an award type. It describes
the award and leaves the science to the applicant, so its text says nothing
that separates one investigator from another. Prospera keeps Parent
announcements searchable and on the calendar, and leaves them out of routine
matching.

This note records how a notice comes to be called a Parent, where that answer
is stored, and how to change or undo it.

## What went wrong before

Until 2026-12-25 three separate tests existed, and they disagreed.

| Where | Test | Effect |
|---|---|---|
| `rd_announcement_class` (classic detail page, the `ann` filter, saved searches) | Any number beginning `PA-` or `PAR-` | 508 notices labelled "Parent announcement (PA/PAR)". 54 of them carry NIH's own Parent designation. |
| Fit-v3 results view and Orbit | "(Parent …)" in the title | Correct for NIH, but a second copy of the rule. |
| Orbit "Targeted" tag | Number begins `RFA-` | A targeted PAR was never shown as targeted. |

A PA or PAR number says how NIH issued a notice. It says nothing about how
specific the notice is. Most PAR notices name a disease, a method, a technology
or a kind of team.

## The stored answer

Each notice has one stored answer, `funding_opportunities.announcement_scope`.
Every screen and the Fit-v3 results view read that column.

| Value | Meaning | Routine matching |
|---|---|---|
| `parent` | General award notice. The science is the applicant's to choose. | Left out. Searchable, on the calendar, and open on request. |
| `broad_targeted` | Open across fields, but requires a method, technology, study design, stage or kind of team. | Matched |
| `scientific` | Names the disease, mechanism, question or population it wants. | Matched |
| `eligibility` | The science is open. Who may apply sets it apart. | Matched, with eligibility applied |
| `uncertain` | The text on file does not settle it, or a reading needs a person's eye. | Matched |
| empty | Not read yet. | Matched |

Only `parent` keeps a notice out of matching. Every doubtful case is matched.

Alongside the scope are the basis, a one-sentence reason, the evidence, the
hash of the text that was read, and the time.

## How the answer is reached

In order of authority:

1. **A person's decision** (`reviewer`). Nothing automatic overwrites it.
2. **The sponsor's designation** (`sponsor_designation`). NIH titles its Parent
   announcements "(Parent R01 …)", "(Type 7 Parent …)" and so on. These are the
   notices on NIH's page *Parent and Other Broad Announcements for
   Investigator-Initiated Grant Applications*. The nightly catalog sync applies
   this to every notice, so a new Parent announcement is a Parent on the night
   it arrives, and a notice whose title loses the designation returns to
   matching.

   One exception, decided 2026-12-25: a designated career development (K)
   award is stored as `eligibility`, not `parent`. The science is open, but
   the award is defined by who may hold it, so it is matched and the
   eligibility rules decide who is shown. The rule reads the designation
   itself ("Parent K08", "Parent K99/R00"), so a reissue under a new number is
   treated the same way.

   Fellowships ("Parent F31", "Parent F32", "Parent F99/K00") and training
   grants ("Parent T32", "Parent T35") stay Parents. They were included in the
   exception for a few hours on 2026-12-25 and taken out the same day: they
   are for trainees, not an investigator's own research.
3. **A reading of the announcement** (`assessment`). A reader is given the
   purpose, objectives, priorities, non-responsive criteria, team requirements
   and eligibility text, and answers one question: does this notice set
   scientific, methodological, technological, clinical, population,
   collaborative or programme requirements that separate one investigator's
   suitability from another's? The answer must include a sentence quoted from
   the announcement. The application checks that the sentence is really there
   before storing anything.

The number, the activity code, standard due dates, the count of participating
institutes and the absence of a named disease are not used at any step.

Two safeguards protect against a wrong reading:

* A reading alone never removes a notice from matching. If a reader calls an
  undesignated notice a Parent, it is stored as `uncertain`, stays matched, and
  is marked for a person.
* A reading never overturns the sponsor's designation. If the reader finds a
  designated Parent sets requirements of its own, it stays a Parent and the
  disagreement is recorded in `announcement_scope_evidence.review`.

Low-confidence readings are stored as `uncertain` with the reader's proposal
kept in the evidence.

## Commands

```
npm run scope -- status                         counts by scope and basis
npm run scope -- sweep [--apply]                apply the sponsor-designation rule to every notice
npm run scope -- prepare <folder> [--all]       write the texts that still need a reading
npm run scope -- validate <folder>              check answers against the frozen texts (no database)
npm run scope -- import <folder> [--apply]      store the answers that pass
npm run scope -- decide <number> <scope> "<reason>" [--apply]    record a person's decision
npm run scope -- report <folder>                write report.csv and report.json
```

`prepare` writes prompt files and calls no model. Answers are saved as JSON
beside them. `import` skips a notice whose text has changed since `prepare`,
and never touches a person's decision. Both `sweep` and `import` are safe to
run again: a second run writes nothing.

## New notices

The nightly sync sets the series from the number (`program_announcement`,
`targeted_rfa`, `nos`, `other`) and applies the sponsor-designation rule. A new
notice without that designation is matched from its first night. Its
descriptive class (broad, scientific, eligibility) stays empty until the next
reading round: run `prepare` without `--all`, which picks up only notices that
are unread or whose text has changed.

## Audit and undo

Every change to a notice's scope is written to
`funding_announcement_scope_log` by a database trigger, with the values before
and after. The migration also wrote one `baseline 2026-12-25` row for every
notice the old rule labelled, holding the old label.

To see the history of one notice:

```sql
select changed_at, source, prior, next
from funding_announcement_scope_log l
join funding_opportunities f on f.id = l.opportunity_id
where f.opportunity_number = 'PAR-25-338'
order by changed_at;
```

To return every notice to the stored state of 2026-12-25 before any reading
(sponsor-designated Parents only):

```sql
update funding_opportunities f
set announcement_scope = null, announcement_scope_basis = null,
    announcement_scope_reason = null, announcement_scope_evidence = null,
    announcement_scope_text_hash = null, announcement_scope_at = null
where announcement_scope_basis = 'assessment';
```

Then run `npm run scope -- sweep --apply`, which restores the sponsor's
designation on any Parent that statement cleared.

The old number-based label can be restored from the baseline rows
(`prior->>'rd_announcement_class'`), though nothing reads it as "Parent" any
longer.

## Known limits

* A long announcement is read up to 14,000 characters of its purpose and
  requirement sections. The cut is stated to the reader.
* Some notices have only the sponsor's synopsis on file. Their readings say so
  in `announcement_scope_evidence.read`.
* Sponsor-designated Parents that require a small business, an existing award
  or a multi-project structure (Parent SBIR, STTR, supplements, P01, PF5, R25)
  remain Parents. A person can change any of them with `decide`.
* `decide` is a command. There is no screen for it yet.
