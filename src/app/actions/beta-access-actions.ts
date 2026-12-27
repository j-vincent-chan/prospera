"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireBetaAdmin, invitationMailer, loadHistory, supabaseBetaStore, type HistoryLine } from "@/lib/beta/admin";
import { approve, inviteEmails, reject, resend, revoke, type Summary } from "@/lib/beta/admin-service";

/**
 * What a beta administrator can do from `/admin/waitlist`. Every action
 * starts with `requireBetaAdmin`, which reads who is asking from the session:
 * nothing the browser sends says who the actor is or what they may do.
 * Each change is written to the audit log by the service it calls
 * (`lib/beta/admin-service.ts`).
 */
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const PATH = "/admin/waitlist";
const ids = z.array(z.string().uuid()).min(1, "Choose at least one address.").max(200, "Choose 200 addresses or fewer at a time.");
const FAILED = "The list could not be read. Try again.";
const first = (error: z.ZodError) => error.issues[0]?.message ?? "Invalid input.";

export async function approveAccessAction(input: { ids: string[]; sendEmail: boolean }): Promise<Result<Summary>> {
  const parsed = z.object({ ids, sendEmail: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: first(parsed.error) };
  const admin = await requireBetaAdmin();
  if (!admin.ok) return admin;
  const summary = await approve(supabaseBetaStore(admin.db), invitationMailer, admin.actor, parsed.data.ids, { sendEmail: parsed.data.sendEmail }, Date.now());
  revalidatePath(PATH);
  return summary ? { ok: true, ...summary } : { ok: false, error: FAILED };
}

/** Invite people who did not join the waitlist: a pasted list of addresses. */
export async function inviteEmailsAction(input: { emails: string; sendEmail: boolean }): Promise<Result<Summary>> {
  const parsed = z.object({ emails: z.string().trim().min(1, "Add at least one email address.").max(20_000, "That list is too long. Add it in parts."), sendEmail: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: first(parsed.error) };
  const admin = await requireBetaAdmin();
  if (!admin.ok) return admin;
  const summary = await inviteEmails(supabaseBetaStore(admin.db), invitationMailer, admin.actor, parsed.data.emails, { sendEmail: parsed.data.sendEmail }, Date.now());
  revalidatePath(PATH);
  return { ok: true, ...summary };
}

export async function resendInvitationAction(input: { ids: string[] }): Promise<Result<Summary>> {
  const parsed = z.object({ ids }).safeParse(input);
  if (!parsed.success) return { ok: false, error: first(parsed.error) };
  const admin = await requireBetaAdmin();
  if (!admin.ok) return admin;
  const summary = await resend(supabaseBetaStore(admin.db), invitationMailer, admin.actor, parsed.data.ids, Date.now());
  revalidatePath(PATH);
  return summary ? { ok: true, ...summary } : { ok: false, error: FAILED };
}

export async function rejectAccessAction(input: { ids: string[] }): Promise<Result<Summary>> {
  const parsed = z.object({ ids }).safeParse(input);
  if (!parsed.success) return { ok: false, error: first(parsed.error) };
  const admin = await requireBetaAdmin();
  if (!admin.ok) return admin;
  const summary = await reject(supabaseBetaStore(admin.db), admin.actor, parsed.data.ids, Date.now());
  revalidatePath(PATH);
  return summary ? { ok: true, ...summary } : { ok: false, error: FAILED };
}

export async function revokeAccessAction(input: { ids: string[] }): Promise<Result<Summary>> {
  const parsed = z.object({ ids }).safeParse(input);
  if (!parsed.success) return { ok: false, error: first(parsed.error) };
  const admin = await requireBetaAdmin();
  if (!admin.ok) return admin;
  const summary = await revoke(supabaseBetaStore(admin.db), admin.actor, parsed.data.ids, Date.now());
  revalidatePath(PATH);
  return summary ? { ok: true, ...summary } : { ok: false, error: FAILED };
}

/** What has happened to one address, newest first. */
export async function loadAccessHistoryAction(input: { id: string }): Promise<Result<{ lines: HistoryLine[] }>> {
  const parsed = z.object({ id: z.string().uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "That address is not on the list." };
  const admin = await requireBetaAdmin();
  if (!admin.ok) return admin;
  const lines = await loadHistory(admin.db, parsed.data.id);
  return lines ? { ok: true, lines } : { ok: false, error: "The history could not be read. Try again." };
}

/**
 * Turns the database's side of the gate on or off (`beta_settings.invite_only`).
 * The app's side is `INVITE_ONLY_MODE`, which only a deployment can change;
 * this is the button that brings the database in line with it.
 */
export async function setDatabaseGateAction(input: { inviteOnly: boolean }): Promise<Result> {
  const parsed = z.object({ inviteOnly: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input." };
  const admin = await requireBetaAdmin();
  if (!admin.ok) return admin;
  const { data, error } = await admin.db.from("beta_settings").update({ invite_only: parsed.data.inviteOnly, updated_at: new Date().toISOString(), updated_by: admin.actor.userId }).eq("id", true).select("invite_only").maybeSingle();
  if (error || !data) return { ok: false, error: "The setting could not be changed. Is the private-beta migration applied?" };
  await supabaseBetaStore(admin.db).record({ accessId: null, action: parsed.data.inviteOnly ? "database_gate_on" : "database_gate_off", actor: admin.actor });
  revalidatePath(PATH);
  return { ok: true };
}
