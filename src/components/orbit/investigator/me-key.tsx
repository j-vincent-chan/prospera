"use client";

import { createContext, useContext, type ReactNode } from "react";
import { OWN_ACCOUNT } from "@/lib/orbit/links/paths";

/**
 * Whose pages the redesigned view is showing: `OWN_ACCOUNT` for someone
 * signed in, or the token of the personal link that opened them. The frame
 * gives it once, and every address and every press under it uses it. It is
 * the token already in the page's address. The server checks it each time.
 */
const Key = createContext<string>(OWN_ACCOUNT);

export const MeKey = ({ value, children }: { value: string; children: ReactNode }) => <Key.Provider value={value}>{children}</Key.Provider>;
export const useMeKey = (): string => useContext(Key);
