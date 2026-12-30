# What is a field? A proposal for Insights step 7

Written 29 December 2026. It answers Decisions 14 and 15 of the Insights handoff. Nothing here is built.

It rests on the code, the migrations and the notes in the Prospera and Atlas repositories. No live data was read, so every count below comes from an earlier written report, with its date.

## Changed on 29 December 2026: subjects first, fields second

A fixed list cannot keep up with new communities, so the list is no longer the foundation.

- **Each notice is given exact subjects**, one to five headings from the National Library of Medicine's whole vocabulary. That is the vocabulary Atlas already uses for people. One or two of them lead.
- **People and notices are compared on those subjects**, at whatever level of the vocabulary's tree has enough of both.
- **Fields are shelves for browsing.** The 22 are the starting set. A medical subject none of them holds goes on a shelf the vocabulary names, such as "Eye Diseases". Once three people are on one, the count asks whether to keep, rename or merge it.
- **Changing a shelf never asks for a new reading**, because only the subjects are stored.

Where the text below says a notice is given one or two fields, it is given subjects. The rest stands.

## The recommendation

**Decision 14.** Use a fixed list of about 18 fields that you approve.

- People are placed in it by rule, from the themes Atlas already gives them. No model is needed.
- Notices are placed in it by a reading of each notice, done the way announcement scope was read: outside the app, with a checked quotation. A person checks the first batches.

**Decision 15.** Do not show "rising" yet. Prospera's history before mid-2026 has a hole in it that would make almost every field look as if it were rising. Show "many open notices, few people" now, which needs no history.

## What a field has to do

1. Put a person and a notice under **the same word**, or the two cannot be compared.
2. Stay the same from month to month, or a count cannot be followed.
3. Be the right size. The rules in the spec speak of 5 people or fewer, and 12 or more. A field as wide as "Immunology" holds nearly everyone. A field as narrow as one subject heading holds one or two.
4. Work for every community, not only one.
5. Say what each placing rests on.

## The options

| Option | A person | A notice | Verdict |
|---|---|---|---|
| **A. Atlas's own `field` on each theme** | Stored now, but only useful for one community | Nothing | No |
| **B. Atlas's subjects** (PubMed subject headings) | Stored now, for everyone in Atlas | Some, for some NIH notices | Too fine to be fields. Good raw material |
| **C. The groups on the Connections map** | Worked out now | Nothing | No |
| **D. A notice's institutes and scope** | Only through the awards they hold | Stored now | No |
| **E. A fixed list you approve** | By rule, from B | By a reading of the notice | **Recommended** |
| **F. Free words read from each notice** | Would need its own reading | By a reading | No |

### A. Atlas's own field

This looked like the obvious answer, and it is not.

- Atlas has seven hand-written fields: Immunity and transplantation, Islets and pancreas, Diabetes care and clinical studies, Obesity and metabolism, Cell and developmental biology, Bone and joint, Cancer.
- They were written for the Diabetes Center, the first community, and are used only there.
- For every community added since, Atlas stores **the community's own name** as the field. Everyone in ImmunoX would be in the field "ImmunoX".
- Its purpose is to choose colours. It says nothing about notices.

Atlas's Home page has a second, wider list of eight areas, built from subject headings. It covers every community, but areas like "Cancer" and "Infection" are too wide for these findings, and it is not in the data Atlas shares with Prospera. It does show that the method recommended here works.

### B. Subjects

Each person in Atlas has subjects with paper counts and first and last years. They are a standard vocabulary (MeSH), and Prospera already holds that vocabulary with its tree, so "Autoimmune Diseases" can be recognised as part of a wider branch.

Used directly as fields there would be hundreds, most with one or two people.

On the notice side the record is thin. In September 2026, 1,302 notices were open. 436 of them had stored topics, all NIH, and 283 of those matched a subject heading. That is about one open notice in five. A count built on that would say "one notice is open" when the truth is that four in five were never looked at.

### C. Connections groups

A group is a set of people who publish together, not a branch of science. Two groups can share a science, and one group can span three. Groups are worked out again with each copy of Atlas, so their names can change. No notice has one.

### D. Institutes and scope

An institute says who pays, not what the science is: one institute can fund allergy, HIV and transplantation. Institutes exist only for NIH. Scope says how specific a notice is, not what it is about.

### F. Free words

Each notice would get its own words. "T cell tolerance" and "immune regulation" would be two fields. Someone would then have to merge them, which is making a fixed list the hard way.

## How the recommended option would work

### The list

A file in the repository, with a plain name for each field and the subject branches that belong to it. Changing a name or a boundary is a change you approve, and every placing is then worked out again.

This is a **first draft for you to mark up**, not a finding:

| | | |
|---|---|---|
| Autoimmunity and tolerance | Infection and host defence | Allergy and asthma |
| Transplantation | Cancer and tumour immunity | Cell and gene therapy |
| Type 1 diabetes and islets | Type 2 diabetes and metabolism | Obesity and nutrition |
| Heart, vessels and kidney | Brain and nervous system | Aging and dementia |
| Gut, liver and microbiome | Bone, joint and muscle | Pregnancy and child health |
| Genes, cells and development | Data science and imaging | Population health and health systems |

**The list as it stands: 22 fields.** The draft above changed once people were counted. Immunology without a single disease had no field, so "T and B cells" and "Innate immunity and inflammation" were added. "Population health and health systems" became "Health systems, costs and policy" and "Tobacco, health behavior and social conditions". "Mental health and substance use" was added. The working list is `src/lib/orbit/insights/field-list.ts`.

**The list as built for the screens: 26 fields and two kept shelves.** "Tobacco, health behavior and social conditions" held too much to say anything thin or full, so it became five: "Tobacco and alcohol", "Public health and health behavior", "Environment, work and food safety", "Violence, crime and safety" and "Social conditions and equity". The shelves the subject tree made for lungs and for skin keep their own place, with plain names. No notice was read again: fields are worked out from each notice's exact subjects.

Two answers sit beside the list: **"Any field"**, for a notice that leaves the science open, and **"Outside these fields"**. The catalog holds every federal notice, so many will be outside.

### People

- A person is in a field when a named Atlas theme of theirs belongs to it, with at least three papers in the last ten years. Three and ten are starting values.
- A person can be in several fields. No order is given among people, and no count is shown as a strength.
- The basis is the theme and its papers: "Placed by the theme Autoimmune Diseases, 14 papers."
- Someone who is not in Atlas, or whose themes match no field, is "not placed". They are counted and named as such, never left out in silence.
- It is worked out from the Atlas copy when needed, so it is never out of step with the person's page.

### Notices

- Each notice gets one or two fields, "Any field" or "Outside these fields", with a quotation from its text. The quotation is checked character by character.
- A notice with too little text is "not settled".
- Where stored topics exist, they are compared with the reading. A disagreement goes to a person.
- The answer is stored on the notice, with its basis (a reading, or a person's decision), evidence, date and a fingerprint of the text. A person's decision is never overwritten.
- This adds columns to the notices table and no new table, so your rule about new tables holds.
- Each answer also says whether the notice pays for research. Many federal notices pay for services, and a count of openings for investigators should be able to leave those out. (Added when 7b was built.)
- Matching never reads it. A field cannot change a fit, a tier or who is in range.

### The cost

| | |
|---|---|
| **First reading** | About 1,350 notices: 803 open and 549 forecast on 23 December 2026. Through Claude sessions, as scope was read, with nothing charged to the API key |
| **Keeping it up** | New and changed notices need a reading round. Between rounds they are "not read yet" |
| **Your time** | Marking up the list, checking about 50 notices from the first batches, then the disagreements |
| **If you prefer automatic** | A nightly paid reading can come later. I would bring you a price first |

The plan asks for a script with a named model run by you. The files-and-answers route is that same script with the paid call left out. If you do want the paid call, `CLAUDE.md` allows only the endpoint already in use.

### What could go wrong

- **An unread notice looks like an absent one.** So a quiet field is not shown while more than 5 in 100 of the open notices are unread, and the page always says how many are.
- **The list decides the findings.** Split a field in two and each half looks thin. That is why the list is yours, and why the page would link to how each field is defined.
- **Atlas's themes lean toward older work.** The ten-year rule is there for that.
- **Wrong papers place a person wrongly.** A correction in Atlas corrects the field too.

## Rising demand, and why not yet

The spec's rule compares notices opened in the last twelve months with the twelve before. Prospera cannot make that comparison fairly.

- The nightly sync, which began in late May 2026, asks the source only for notices that are **open or forecast**.
- So a notice that opened and closed before then was never stored. From the earlier period Prospera holds only the ones that were still open.
- The earlier year is therefore undercounted, and nearly every field would seem to rise.

Prospera's own record gives its first fair two-year comparison in about **June 2028**.

| Choice | What you get |
|---|---|
| **1. Leave it out for now (recommended)** | A finding that needs no history: "Five federal notices on [field] are open. Three people here work on it." It answers the same question, where the bench is thin |
| 2. Fetch the missing history | A one-time read of closed and archived notices from the public source, run by you. I have not checked how far back it goes or whether it is complete. The older notices would also need a reading |
| 3. Follow the spec as written | Not advised. It would show a trend that is not there |

Even with full history, a notice reissued under a new number would have to be left out of the count, since it is not new demand.

## Quiet strengths

This can be built as the spec says: 12 or more people, at most one open federal notice, always last, always with its caveat that this may be a gap in the catalog and not in the funding. "Any field" notices are not counted, like Parent announcements, and the page says so.

## What would be built, in order

Each part stops for your word.

1. **7a. The list and the people.** The list in a file, the rule for people, and a script you run that prints how many people fall in each field. It prints counts only and writes nothing. This shows whether 18 is the right number before any notice is read.
2. **7b. The notices.** One migration, the reading script, the first batches for you to check, then the rest.
3. **7c. The screens.** The two findings, the Field view with its list, and "Field" as a way to group Ahead. Tested on invented data, behind the same setting.

## What I need from you

1. **The method:** a fixed list, people by rule, notices by a reading. *Default: yes.*
2. **The list:** mark up the draft above. *Default: use it for 7a, and settle it once the counts are in.*
3. **Rising:** *Default: choice 1, leave it out and show "many notices, few people".*

7a needs the first two. The third can wait until 7c.

## As built (7c)

- The screens are `field.ts` (counting and the picture), `field-view.ts` (the Field), `buildPositioning` in `briefing.ts` (the findings) and `field-load.ts` (what a live page reads). They call no model and write nothing.
- "Rising demand" is left out. It compares two years of notices, and the catalog does not hold two full ones. The finding that needs no history, many notices and few people, stands in its place.
- A field is called quiet only while no more than one open notice in twenty is unread. New notices are not read by themselves, so the reading script has to be run now and then.
- The numbers for "many notices", "quiet" and "bridges" are in `rules.ts`. They are defaults and have not been tried on the live record.

## After a check on the live record (7c, 2026-12-30)

- A notice counts as open only when someone could apply to it now. The sponsor's word alone is not enough. The page says how many more are only listed as open.
- A bridge needs a scientific subject in common, and at least three people in each field. A heading that only names a population, a study method or a place does not count (`labelsOf`). Every bridge found is listed.
- "Many notices, few people" is looked for across all communities, and not inside one, where it would name every field but the community's own.
- On a cold start, what only Insights reads in bulk waits for the reads every page shares.
