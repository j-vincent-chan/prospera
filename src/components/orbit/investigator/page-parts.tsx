/** One page for every link that does not open: malformed, unknown, expired, withdrawn, or too many tries. */
export function InvalidLink() {
  return (
    <section className="max-w-[640px]">
      <h1 className="m-0 font-orbit-serif text-[clamp(30px,4vw,44px)] font-[520] leading-[1.05] tracking-[-0.03em] text-orbit-ink">This link does not open anything.</h1>
      <p className="mb-0 mt-4 text-[17px] leading-relaxed text-orbit-text">It may have run out, or been withdrawn, or the address may be incomplete. If someone in research development sent it to you, reply to their message and ask for a new one.</p>
    </section>
  );
}

export const pageTitle = "m-0 font-orbit-serif text-[clamp(34px,5vw,60px)] font-[520] leading-[1.02] tracking-[-0.035em] text-orbit-ink";
export const sectionTitle = "m-0 font-orbit-serif text-[clamp(24px,2.8vw,32px)] font-[520] leading-tight tracking-[-0.02em] text-orbit-ink";
