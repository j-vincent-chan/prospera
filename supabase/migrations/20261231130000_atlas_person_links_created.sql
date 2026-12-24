-- A fifth way an Atlas person comes to be tied to a Prospera investigator:
-- "created". When no Prospera investigator matches an Atlas person, the sync
-- makes a bare record for them (name, ORCID iD, UCSF Profiles page, community)
-- and ties the two. Atlas decides who the investigators are; Prospera's
-- record is where email, do-not-contact, consent and their own stated
-- interests are kept.
--
-- Only the list of allowed values changes. No row is touched.

alter table public.atlas_person_links drop constraint if exists atlas_person_links_method_check;
alter table public.atlas_person_links
  add constraint atlas_person_links_method_check check (method in ('orcid', 'profile_url', 'name', 'manual', 'created'));

comment on table public.atlas_person_links is
  'Ties an Atlas person_id (stable, from atlas_investigators) to Prospera''s own investigators row, which keeps email, do-not-contact, consent and self-declared interests. One Atlas person to one Prospera investigator. method says how the tie was made: the same ORCID iD, the same UCSF Profiles page, the same name with nobody else sharing it, a person''s decision (manual), or a record made for an Atlas person nobody matched (created). A link is never changed by the sync once made.';
