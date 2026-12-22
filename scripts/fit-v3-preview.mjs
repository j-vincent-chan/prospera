// Build an offline, portable rendering of the same React review screen.
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
const [, , file, label, out] = process.argv;
if (!out) throw Error("Expected a saved review, display name and output HTML path");
const review = JSON.parse(readFileSync(file, "utf8"));
const { outputFiles } = await build({
  stdin: {
    contents: `
 import {createRoot} from "react-dom/client";
 import {FitV3} from "./src/components/fit/fit-v3";
 import {openReview} from "./src/lib/fit/v3/review";
 const {review,label}=JSON.parse(document.getElementById("snapshot").textContent);
 openReview(review).then(initial=>createRoot(document.getElementById("app")).render(<FitV3 initial={initial} name={label} browser/>)).catch(()=>{document.getElementById("app").textContent="Unable to verify the review. Open the local file in a modern browser.";});
 `,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  jsx: "automatic",
  bundle: true,
  minify: true,
  write: false,
  outdir: "out",
  define: { "process.env.NODE_ENV": '"production"' },
});
const css = outputFiles.find((f) => f.path.endsWith(".css")).text;
const js = outputFiles.find((f) => f.path.endsWith(".js")).text;
const data = JSON.stringify({ review, label }).replace(/</g, "\\u003c");
writeFileSync(
  out,
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>Prospera · Fit-v3 pilot</title><style>body{background:#f6f8f7;margin:0;padding:2vw 4vw}${css}</style><main id="app"></main>
<script type="application/json" id="snapshot">${data}</script><script>${js.replace(/<\/script/gi, "<\\/script")}</script></html>`,
  { mode: 0o600 },
);
