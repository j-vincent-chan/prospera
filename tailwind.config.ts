import type { Config } from "tailwindcss";

/**
 * Prospera v2 theme.
 * Source of truth: design_handoff_prospera_v2/README.md ("Design tokens").
 * Raw values live here (and mirrored as CSS variables in globals.css) so both
 * `bg-navy` and `var(--navy)` resolve to the same colour.
 */
const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "#f7f8fa",
        card: "#ffffff",
        "footer-bar": "#fafbfc",
        navy: {
          DEFAULT: "#0b1d3a",
          hover: "#132a52",
          tint: "#e8edf5",
          nav: "#e9edf3",
        },
        teal: {
          DEFAULT: "#0e6b78",
          tint: "#e3f4f6",
          light: "#7cc4cc",
          "on-navy": "#5fc2cc",
        },
        ink: {
          DEFAULT: "#0b1d3a",
          body: "#475569",
          muted: "#64748b",
          "on-tint": "#334155",
        },
        line: {
          DEFAULT: "#e2e8f0",
          control: "#cbd5e1",
          row: "#f1f5f9",
        },
        skeleton: "#f1f5f9",
        success: { DEFAULT: "#1e6b3a", tint: "#e6f4ea" },
        warning: {
          DEFAULT: "#8a4b0c",
          tint: "#fdf1dc",
          border: "#f0d6a8",
          dark: "#5c3106",
        },
        danger: {
          DEFAULT: "#b42318",
          tint: "#fdecea",
          border: "#f5c2bd",
          dark: "#7a1a10",
        },
        scrim: "rgba(11,29,58,0.24)",
        // Bridge for the pre-v2 call sites still in the tree.
        background: "var(--background)",
        foreground: "var(--foreground)",
        // Orbit (design_handoff_orbit, spec §1). One dark theme, used only under `/orbit`. The values are CSS
        // variables set on `[data-interface="orbit"]` in `app/(orbit)/orbit/orbit.css`, so these classes resolve
        // nowhere else and no classic token changes.
        orbit: {
          ground: "rgb(var(--orbit-ground) / <alpha-value>)",
          panel: "rgb(var(--orbit-panel) / <alpha-value>)",
          raised: "rgb(var(--orbit-raised) / <alpha-value>)",
          ink: "rgb(var(--orbit-ink) / <alpha-value>)",
          text: "rgb(var(--orbit-text) / <alpha-value>)",
          muted: "rgb(var(--orbit-muted) / <alpha-value>)",
          rule: "rgb(var(--orbit-rule) / <alpha-value>)",
          line: "rgb(var(--orbit-line) / <alpha-value>)",
          blue: "rgb(var(--orbit-blue) / <alpha-value>)",
          act: "rgb(var(--orbit-act) / <alpha-value>)",
          "act-ink": "rgb(var(--orbit-act-ink) / <alpha-value>)",
          mint: "rgb(var(--orbit-mint) / <alpha-value>)",
          amber: "rgb(var(--orbit-amber) / <alpha-value>)",
          red: "rgb(var(--orbit-red) / <alpha-value>)",
          violet: "rgb(var(--orbit-violet) / <alpha-value>)",
          gold: "rgb(var(--orbit-gold) / <alpha-value>)",
          // Research themes on the ring only.
          "theme-1": "rgb(var(--orbit-theme-1) / <alpha-value>)",
          "theme-2": "rgb(var(--orbit-theme-2) / <alpha-value>)",
          "theme-3": "rgb(var(--orbit-theme-3) / <alpha-value>)",
          "theme-4": "rgb(var(--orbit-theme-4) / <alpha-value>)",
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-geist-mono)", "ui-monospace", "monospace"],
        // Orbit's three faces, loaded by the Orbit layout only (`app/(orbit)/orbit/fonts.ts`).
        "orbit-serif": ["var(--font-orbit-serif)", "Iowan Old Style", "Georgia", "serif"],
        "orbit-sans": ["var(--font-orbit-sans)", "Helvetica Neue", "Arial", "sans-serif"],
        "orbit-mono": ["var(--font-orbit-mono)", "Menlo", "Consolas", "monospace"],
      },
      fontSize: {
        // [size, { lineHeight, letterSpacing }]
        h1: ["28px", { lineHeight: "1.2", letterSpacing: "-0.02em" }],
        title: ["18px", { lineHeight: "1.3", letterSpacing: "-0.01em" }],
        body: ["14px", { lineHeight: "1.6" }],
        dense: ["13px", { lineHeight: "1.5" }],
        meta: ["12px", { lineHeight: "1.45" }],
        micro: ["11px", { lineHeight: "1.4" }],
        // Uppercase labels: 12/600/0.06em on card headers, 11/600/0.08em in panels.
        section: ["12px", { lineHeight: "1.2", letterSpacing: "0.06em" }],
        label: ["11px", { lineHeight: "1.2", letterSpacing: "0.08em" }],
        stat: ["24px", { lineHeight: "1.15", letterSpacing: "-0.02em" }],
        "stat-lg": ["32px", { lineHeight: "1.1", letterSpacing: "-0.02em" }],
        // Orbit: serif headlines, a serif lead, and the small mono label above them.
        "orbit-h1": ["clamp(34px, 3.9vw, 54px)", { lineHeight: "1.07", letterSpacing: "-0.036em" }],
        "orbit-h2": ["clamp(24px, 2.1vw, 30px)", { lineHeight: "1.18", letterSpacing: "-0.025em" }],
        "orbit-lead": ["clamp(18px, 1.6vw, 22px)", { lineHeight: "1.42" }],
        "orbit-label": ["11.5px", { lineHeight: "1.45", letterSpacing: "0.07em" }],
      },
      borderRadius: {
        control: "6px",
        tile: "8px",
        card: "10px",
        app: "14px",
      },
      spacing: {
        // Review handoff §"Spacing": the sidebar breathes with the viewport — 205px at 1366, 272 from 1813 up. Below
        // the `xl` breakpoint the sidebar is a 56px icon rail instead (`app-shell-sidebar.tsx`), so the clamp never
        // goes below 192.
        sidebar: "clamp(168px, 15vw, 272px)",
        // Page frame: 32px top, 40px sides, 64px bottom.
        page: "40px",
        // Orbit's side padding: 18px on a phone, 72px on a wide screen.
        "orbit-pad": "clamp(18px, 5vw, 72px)",
      },
      boxShadow: {
        dialog: "0 12px 32px rgba(11,29,58,0.16)",
        menu: "0 12px 32px rgba(11,29,58,0.14)",
        slideover: "-12px 0 32px rgba(11,29,58,0.08)",
        toast: "0 8px 24px rgba(11,29,58,0.24)",
        focus: "0 0 0 2px #0e6b78",
      },
      keyframes: {
        "skeleton-shimmer": {
          "0%": { backgroundPosition: "200% 0" },
          "100%": { backgroundPosition: "-200% 0" },
        },
        "progress-slide": {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(400%)" },
        },
        // Orbit's own: something opening in place, and a row that was just saved. Both are off under reduced motion (`orbit.css`).
        "orbit-in": { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
        // A chapter that takes the place of another: it fades in and rises a little.
        "orbit-rise": { "0%": { opacity: "0", transform: "translateY(12px)" }, "100%": { opacity: "1", transform: "none" } },
        "orbit-saved": { "0%": { backgroundColor: "rgb(var(--orbit-raised))" } },
      },
      animation: {
        skeleton: "skeleton-shimmer 1.4s linear infinite",
        progress: "progress-slide 1.2s ease-in-out infinite",
        "orbit-in": "orbit-in 180ms ease-out",
        "orbit-rise": "orbit-rise 420ms cubic-bezier(0.2, 0.7, 0.2, 1)",
        "orbit-saved": "orbit-saved 1.6s ease-out",
      },
    },
  },
  plugins: [],
};
export default config;
