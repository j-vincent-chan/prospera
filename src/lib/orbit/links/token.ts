/**
 * The token behind an investigator's personal link (plan PR 8, live map
 * "Security for investigator links").
 *
 *   - 32 random bytes from the system's generator, written in URL-safe
 *     base64: 43 characters, 256 bits. It cannot be guessed.
 *   - Only its SHA-256 is stored. The token is shown once, to the
 *     strategist who made the link, and is never written to a log, an
 *     activity row, an error message or a notification.
 *   - A link lasts sixty days. Nothing extends it.
 *
 * Server only: it uses Node's crypto.
 */
import { createHash, randomBytes } from "node:crypto";

export const TOKEN_BYTES = 32;
export const LINK_DAYS = 60;

/** The only shape a token has. Anything else is refused before the database is asked. */
export const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export const mintToken = (): string => randomBytes(TOKEN_BYTES).toString("base64url");

export const hashToken = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");

/** Pure. The address a token opens. */
export const linkPath = (token: string): string => `/i/${token}`;

/** Pure. The moment a link made at `from` stops working. */
export const expiryFrom = (from: Date): Date => new Date(from.getTime() + LINK_DAYS * 86_400_000);
