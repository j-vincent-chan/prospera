/**
 * Orbit's three faces (spec §1): Newsreader for headlines, Hanken Grotesk
 * for text, JetBrains Mono for labels. Loaded through `next/font`, so they
 * are served from this app and not from a font host, and imported by the
 * Orbit layout only, so no classic screen downloads them.
 *
 * Each sets a CSS variable. The layout puts the three on Orbit's wrapper and
 * hands the same class names to Orbit's panel and toast, which render into
 * `document.body`, outside that wrapper.
 */
import { Hanken_Grotesk, JetBrains_Mono, Newsreader } from "next/font/google";

// `next/font` has no fallback metrics on file for Newsreader, so it is told not to look for them. The fallback is a serif of similar width.
const serif = Newsreader({ subsets: ["latin"], axes: ["opsz"], variable: "--font-orbit-serif", display: "swap", adjustFontFallback: false });
const sans = Hanken_Grotesk({ subsets: ["latin"], variable: "--font-orbit-sans", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: "500", variable: "--font-orbit-mono", display: "swap" });

/** The class names that define the three font variables. */
export const orbitFontVariables = `${serif.variable} ${sans.variable} ${mono.variable}`;
