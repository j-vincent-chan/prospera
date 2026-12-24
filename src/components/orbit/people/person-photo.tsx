"use client";

import { useRef, useState } from "react";
import { removePersonPhotoAction, uploadPersonPhotoAction } from "@/app/actions/orbit-photo-actions";
import { quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { PersonAvatar } from "@/components/orbit/person-avatar";
import { PHOTO_MAX_BYTES, PHOTO_TYPES, type PersonPhoto } from "@/lib/orbit/photos";
import type { MiniRing } from "@/lib/orbit/ring";

const ACCEPT = Object.keys(PHOTO_TYPES).join(",");

/**
 * The round picture on a person's page, and where a photo is put up, changed
 * or taken away.
 *
 * What shows, first to last: an uploaded photo, the person's UCSF Profiles
 * photo, their ring. Taking an uploaded photo away puts them back to the
 * next of those. A Profiles photo cannot be taken away here, only covered by
 * an upload.
 */
export function PersonPhotoControl({ id, name, photo, mini, glyph }: { id: string; name: string; photo: PersonPhoto | null; mini: MiniRing | null; /** The person's Atlas ring, which stands in when there is no photo. */ glyph?: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const { pending, write } = useOrbitWrite();
  /**
   * What this visit just changed, shown at once: a new upload's address, or
   * null once the upload was removed. It stands only until the page has been
   * read again (`over` is the photo it was set over): after that the record
   * speaks, and a Profiles photo behind a removed upload comes back.
   */
  const [changed, setChanged] = useState<{ url: string | null; over: string | null } | null>(null);
  const mine = changed && changed.over === (photo?.url ?? null) ? changed : null;
  const [refused, setRefused] = useState<string | null>(null);

  const uploaded = mine ? mine.url != null : photo?.source === "upload";
  const shown = mine ? mine.url : (photo?.url ?? null);
  const source = uploaded ? "Uploaded here" : shown ? "From UCSF Profiles" : "No photo on file, so the ring stands in";

  const choose = (file: File | undefined) => {
    setRefused(null);
    if (!file) return;
    if (file.size > PHOTO_MAX_BYTES) return setRefused("A photo must be 5 MB or smaller.");
    if (!(file.type in PHOTO_TYPES)) return setRefused("Choose a JPEG, PNG or WebP picture.");
    const form = new FormData();
    form.set("investigatorId", id);
    form.set("file", file);
    write(
      () => uploadPersonPhotoAction(form),
      (r) => {
        setChanged({ url: r.url, over: photo?.url ?? null });
        return { message: `Photo saved for ${name}.` };
      },
    );
  };

  return (
    <div data-photo={uploaded ? "upload" : shown ? "profiles" : "ring"} className="flex items-center gap-4">
      <PersonAvatar name={name} photo={shown} size={72} mini={mini} glyph={glyph} />
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-[13px] text-orbit-muted">{source}</p>
        <p className="flex flex-wrap gap-x-4">
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              choose(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button type="button" className={quiet} disabled={pending} onClick={() => input.current?.click()}>
            {uploaded ? "Replace photo" : "Upload a photo"}
          </button>
          {uploaded ? (
            <button
              type="button"
              className={quiet}
              disabled={pending}
              onClick={() =>
                write(
                  () => removePersonPhotoAction({ investigatorId: id }),
                  () => {
                    setChanged({ url: null, over: photo?.url ?? null });
                    return { message: `Uploaded photo removed for ${name}.` };
                  },
                )
              }
            >
              Remove photo
            </button>
          ) : null}
        </p>
        {refused ? (
          <p role="alert" className="text-[13px] text-orbit-amber">
            {refused}
          </p>
        ) : null}
      </div>
    </div>
  );
}
