/** Limits and addresses both the browser and the server use for messages (investigator plan, step 9). Pure. */
import { ORBIT_ROOT } from "@/lib/orbit/paths";

export const MESSAGE_MAX = 2000;
export const TASK_MAX = 200;
/** The most open and ticked items kept on one pursuit. */
export const TASKS_MAX = 40;

export const firstNameOf = (name: string): string => name.trim().split(/\s+/)[0] || name;

/** One person on one notice. */
export const keyOf = (a: { investigatorId: string; opportunityId: string }): string => `${a.investigatorId}:${a.opportunityId}`;

/** The office's conversations, open on one of them where it is named. */
export const MESSAGES_HREF = `${ORBIT_ROOT}/messages`;
export const WITH_PARAM = "with";
export const ABOUT_PARAM = "about";
export const messagesHref = (investigatorId: string, opportunityId: string): string => `${MESSAGES_HREF}?${WITH_PARAM}=${encodeURIComponent(investigatorId)}&${ABOUT_PARAM}=${encodeURIComponent(opportunityId)}`;

/** Who wrote, where it was written from a personal link: anyone who holds the link can write there. Kept with the message, and shown to the office. */
export const fromLink = (name: string): string => `${name} (from a personal link)`;
