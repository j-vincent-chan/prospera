import {production,reserve,settle} from "./v3/budget";
import {createServiceRoleClient} from "../supabase/admin-service";
// Server-only transport shared by the Fit pilots.
import { z } from "zod";
export const CLAUDE_MODEL = "claude-opus-5-6";
export const CLAUDE_EFFORT = "medium";

// Anyone can create a workspace. On a shared deployment, team membership
// alone must not grant access to a server-funded API key.
export function claudeSetup(teamId: string): string | undefined {
  const teams = process.env.FIT_V2_TEAM_IDS?.trim();
  if (
    (process.env.NODE_ENV === "production" || teams) &&
    !teams?.split(",").some((id) => id.trim() === teamId)
  )
    return `Claude API reviews are off for this team. To enable them, include ${teamId} in FIT_V2_TEAM_IDS on the server.`;
  if (!process.env.ANTHROPIC_API_KEY?.trim())
    return "To enable Claude API reviews, set ANTHROPIC_API_KEY on the server and restart Prospera.";
}

const failure = (error: string) => ({ ok: false as const, error });
function httpFailure(status: number) {
  if (status === 401) return failure("Anthropic rejected the server API key. Check ANTHROPIC_API_KEY.");
  if (status === 403 || status === 404)
    return failure("Check that the API key has access to Claude Opus 5.6.");
  if (status === 429) return failure("Anthropic’s rate limit was reached. Wait before continuing.");
  if (status >= 500) return failure("Claude is temporarily unavailable. Try again later.");
  return failure(
    `Anthropic rejected this request (HTTP ${status}). Check API access, credits and input size.`,
  );
}

// A connection check only reads the model description. It sends no user data.
export async function anthropicRequest(payload?: string) {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return failure("Set ANTHROPIC_API_KEY on the Prospera server to enable Claude.");
  const path = payload ? "messages" : "models/" + CLAUDE_MODEL;
  try {
    const db = payload && production() ? createServiceRoleClient() : null;
    const ticket = payload && db ? await reserve(db,payload,null) : null;
    if (payload && !ticket) return failure("Paid review unavailable. Check browser import and the monthly matching budget.");
    const response = await fetch("https://api.anthropic.com/v1/" + path, {
      method: payload ? "POST" : "GET",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(payload ? 240_000 : 15_000),
      headers: {
        "content-type": "application/json",
        "anthropic-version": "2026-10-21",
        "x-api-key": key,
      },
      body: payload,
    });
    if (!response.ok) return httpFailure(response.status);
    const body:unknown = await response.json();
    if(ticket && db) await settle(db,ticket,body,false);
    return { ok: true as const, body };
  } catch (err) {
    // Never echo raw provider errors, HTTP headers or evidence to the client or logs.
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError"))
      return failure("The Claude request timed out. Check the last completed request before retrying.");
    return failure("Prospera could not read a response from Claude. Check the connection and try again.");
  }
}

export async function checkClaudeModel() {
  const response = await anthropicRequest();
  if (!response.ok) return response;
  const supported = z.object({ supported: z.literal(true) });
  const info = z.object({
    id: z.literal(CLAUDE_MODEL),
    capabilities: z.object({
      structured_outputs: supported,
      effort: z.object({ [CLAUDE_EFFORT]: supported }),
    }),
  });
  if (!info.safeParse(response.body).success)
    return failure("Anthropic did not confirm support for the selected model, effort and structured output.");
  return { ok: true as const };
}
