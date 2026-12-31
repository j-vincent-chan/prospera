"use client";

import { useRef, useState } from "react";
import { removeOwnPhotoAction, uploadOwnPhotoAction } from "@/app/actions/orbit-own-photo-actions";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { AtlasGlyph } from "@/components/orbit/person-avatar";
import { PHOTO_MAX_BYTES, PHOTO_TYPES, type PersonPhoto } from "@/lib/orbit/photos";
import { cn } from "@/lib/utils/cn";

const ACCEPT = Object.keys(PHOTO_TYPES).join(",");

/**
 * The round picture beside a person's name on their own pages (owner's
 * request, 2026-12-30): their photo, and, where `edit` is set, the place they
 * change it. Pressing the picture opens the file chooser.
 *
 * What shows, first to last: a photo uploaded here (by them or by their
 * office), their UCSF Profiles photo, the drawing of their themes. Taking an
 * uploaded photo away puts them back to the next of those. A Profiles photo
 * cannot be taken away here, only covered by an upload.
 *
 * The drawing is the same one the office sees for them: their themes as
 * slices of a circle, cut into rings like a fingerprint (owner's request,
 * 2026-12-31).
 *
 * A photo that does not load gives way to the drawing, so a broken address
 * never shows as a broken picture.
 */
export function MePhoto({ token, photo, ring, size, edit = false, className }: { /** Whose pages: what a change is saved under. */ token: string; photo: PersonPhoto | null; /** The drawing of their themes, a CSS background. It stands in where there is no photo. */ ring: string | null; size: number; /** The person may change it here. Not for someone looking at their pages. */ edit?: boolean; className?: string }) {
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
  const [failed, setFailed] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);

  const uploaded = mine ? mine.url != null : photo?.source === "upload";
  const address = mine ? mine.url : (photo?.url ?? null);
  const shown = address && failed !== address ? address : null;

  const picture = shown ? (
    // A photo is on UCSF Profiles or behind a signed address: neither goes through the image optimizer.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={shown} alt="" width={size} height={size} decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(shown)} className="size-full rounded-full object-cover" />
  ) : ring ? (
    <AtlasGlyph glyph={ring} size={size} className="block" />
  ) : (
    <span aria-hidden="true" data-glyph className="block size-full rounded-full" />
  );
  const frame = { width: size, height: size };

  if (!edit)
    return (
      <span aria-hidden="true" data-photo={shown ? "photo" : "ring"} style={frame} className={cn("block flex-none overflow-hidden rounded-full bg-orbit-ground", className)}>
        {picture}
      </span>
    );

  const choose = (file: File | undefined) => {
    setRefused(null);
    if (!file) return;
    if (file.size > PHOTO_MAX_BYTES) return setRefused("A photo must be 5 MB or smaller.");
    if (!(file.type in PHOTO_TYPES)) return setRefused("Choose a JPEG, PNG or WebP picture.");
    const form = new FormData();
    form.set("token", token);
    form.set("file", file);
    write(
      () => uploadOwnPhotoAction(form),
      (r) => {
        setChanged({ url: r.url, over: photo?.url ?? null });
        return { message: "Your photo was saved. Your office sees it too." };
      },
    );
  };

  return (
    <div data-photo={uploaded ? "upload" : shown ? "profiles" : "ring"} className={cn("flex flex-none flex-col items-start gap-0.5", className)}>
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
      <button type="button" disabled={pending} onClick={() => input.current?.click()} aria-label={shown ? "Change your photo" : "Add a photo of yourself"} title={shown ? "Change your photo" : "Add a photo of yourself"} style={frame} className="group relative block rounded-full disabled:cursor-wait disabled:opacity-60">
        <span className="block size-full overflow-hidden rounded-full bg-orbit-ground">{picture}</span>
        {/* Shown on a pointer over it and on the keyboard's focus: what pressing does. */}
        <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center rounded-full bg-[#0b111c]/70 text-[12.5px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          {shown ? "Change" : "Add photo"}
        </span>
        {/* Always there, for a screen with no pointer to hover with. */}
        <span aria-hidden="true" className="absolute bottom-0 right-0 flex size-[26px] items-center justify-center rounded-full border border-orbit-line bg-orbit-raised text-orbit-ink">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 5.5h2.4l1-1.6h5.2l1 1.6H14v7H2z" />
            <circle cx="8" cy="8.9" r="2.3" />
          </svg>
        </span>
      </button>
      {uploaded ? (
        <button
          type="button"
          disabled={pending}
          className="inline-flex min-h-[44px] items-center text-[13px] font-[580] text-orbit-blue hover:underline hover:underline-offset-4 disabled:cursor-not-allowed disabled:opacity-45"
          onClick={() =>
            write(
              () => removeOwnPhotoAction({ token }),
              () => {
                setChanged({ url: null, over: photo?.url ?? null });
                return { message: "Your uploaded photo was removed." };
              },
            )
          }
        >
          Remove photo
        </button>
      ) : null}
      {refused ? (
        <p role="alert" style={{ maxWidth: Math.max(size, 150) }} className="text-[13px] text-orbit-amber">
          {refused}
        </p>
      ) : null}
    </div>
  );
}
