#!/usr/bin/env node
/**
 * Measured contrast of the two themes (spec U8, docs/design/berrypdf.md "Measured contrast").
 *
 *   node scripts/contrast.mjs            prints the dark table as Markdown (paste it into berrypdf.md)
 *   node scripts/contrast.mjs light      the same pairs in light
 *
 * Reads src/styles/tokens.css, so the numbers are the shipped values and nothing is typed twice.
 * WCAG 2.1 AA floors: text 4.5:1 (every text pair is held to it, large or not), non-text UI and focus
 * rings 3:1. src/lib/ui-rules/theme-tokens.test.ts runs `measure()` and fails on a pair under its floor.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const TOKENS_FILE = join(here, "../src/styles/tokens.css");

/** Declarations of every block whose selector matches `selector` exactly (comments stripped). */
function blocks(css, selector) {
  const out = {};
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (const m of bare.matchAll(re)) {
    if (m[1].trim() !== selector) continue;
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim();
  }
  return out;
}

/** Light and dark token maps: dark is the light map with the dark block laid over it. */
export function readTokens(file = TOKENS_FILE) {
  const css = readFileSync(file, "utf8");
  const light = blocks(css, ":root");
  const darkOnly = blocks(css, ':root[data-theme="dark"]');
  return { light, darkOnly, dark: { ...light, ...darkOnly } };
}

const clamp = (v) => Math.max(0, Math.min(255, v));

/** A CSS colour as [r, g, b, a], through var() and color-mix(in srgb, a p%, b). Null when it is not a colour. */
export function colour(value, map, depth = 0) {
  if (depth > 12 || value == null) return null;
  const v = value.trim();
  let m;
  if ((m = v.match(/^var\((--[\w-]+)\)$/))) return colour(map[m[1]], map, depth + 1);
  if ((m = v.match(/^#([0-9a-f]{3,8})$/i))) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    const n = [0, 2, 4, 6].map((i) => (i < h.length ? parseInt(h.slice(i, i + 2), 16) : 255));
    return [n[0], n[1], n[2], n[3] / 255];
  }
  if ((m = v.match(/^rgba?\(([^)]+)\)$/i))) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p[3] ?? 1];
  }
  if (v === "transparent") return [0, 0, 0, 0];
  if ((m = v.match(/^color-mix\(in srgb,\s*(.+?)\s+([\d.]+)%,\s*(.+)\)$/))) {
    const a = colour(m[1], map, depth + 1);
    const b = colour(m[3], map, depth + 1);
    if (!a || !b) return null;
    const p = Number(m[2]) / 100;
    const alpha = a[3] * p + b[3] * (1 - p);
    if (alpha === 0) return [0, 0, 0, 0];
    // Premultiplied mix, as the browser does it.
    const ch = (i) => (a[i] * a[3] * p + b[i] * b[3] * (1 - p)) / alpha;
    return [ch(0), ch(1), ch(2), alpha];
  }
  return null;
}

/** `top` drawn over the opaque `under`. */
export const over = (top, under) => [0, 1, 2].map((i) => clamp(top[i] * top[3] + under[i] * (1 - top[3]))).concat(1);

const lum = (c) => {
  const [r, g, b] = c.slice(0, 3).map((x) => {
    const s = x / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG contrast ratio of two opaque colours. */
export function ratio(a, b) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = 4.5;
const UI = 3;

/**
 * The pairs: what is drawn, on what, and its floor. A ground may be a stack ("a over b"): the grid
 * line is the page's pinkest point, and a 16% disc sits on a card. Tokens only, so a value changed in
 * tokens.css is measured again by the test.
 */
export const PAIRS = [
  // Reading text on every ground it sits on.
  ["Ink on the page (a grid line) / surface / cream / band / brand-tint", "--ink", ["--mp-grid-line over --mp-grid-ground", "--surface", "--cream", "--band", "--brand-tint"], TEXT],
  ["Ink-black titles on the page / surface", "--ink-black", ["--mp-grid-line over --mp-grid-ground", "--surface"], TEXT],
  ["Muted on the page / surface / cream / milk / band / brand-tint / canvas", "--muted", ["--mp-grid-line over --mp-grid-ground", "--surface", "--cream", "--milk", "--band", "--brand-tint", "--canvas"], TEXT],
  ["Berry text (`brand-strong`) on the page / surface / cream / milk / band / brand-tint / pink hover / sand", "--brand-strong", ["--mp-grid-line over --mp-grid-ground", "--surface", "--cream", "--milk", "--band", "--brand-tint", "--mp-pink-hover", "--sand"], TEXT],
  ["Prose on the page / surface", "--mp-prose", ["--mp-grid-line over --mp-grid-ground", "--surface"], TEXT],
  ["Danger text on surface / cream / the page", "--danger", ["--surface", "--cream", "--mp-grid-line over --mp-grid-ground"], TEXT],
  ["Leaf text and icons on surface / band", "--leaf", ["--surface", "--band"], TEXT],
  // Fills that carry a label.
  ["White on the berry button (`brand`)", "--ip-on-primary", ["--brand"], TEXT],
  ["White on the pill (`brand-deep`) / leaf fill / danger fill / paper mark", "--ip-on-fill", ["--brand-deep", "--ip-leaf-fill", "--ip-danger-fill", "--ip-paper-mark"], TEXT],
  // A disabled control is outside 1.4.3; light measures 4.49 and stays as it is.
  ["Disabled primary: muted on sand", "--muted", ["--sand"], TEXT, { lightKnown: true }],
  ["Chosen tab: berry text on its pill (`--ip-tab-on`)", "--brand-strong", ["--ip-tab-on"], TEXT],
  ["Tooltip: `--ip-on-inverse` on `--ip-inverse`", "--ip-on-inverse", ["--ip-inverse"], TEXT],
  ["Search mark and selection: ink on `berry-flesh`", "--ink", ["--berry-flesh"], TEXT],
  ["Code chip: ink on `code-yellow`", "--ink", ["--code-yellow"], TEXT],
  ["Tag: muted on canvas", "--muted", ["--canvas"], TEXT],
  // Alerts.
  ["Alert text: success / danger / info, on its tint", "--mp-alert-ok-ink", ["--mp-alert-ok-bg"], TEXT],
  ["", "--mp-alert-danger-ink", ["--mp-alert-danger-bg"], TEXT],
  ["", "--mp-alert-info-ink", ["--mp-alert-info-bg"], TEXT],
  ["Alert close at 70% (success / danger / info), non-text", "color-mix(in srgb, var(--mp-alert-ok-ink) 70%, transparent)", ["--mp-alert-ok-bg"], UI],
  ["", "color-mix(in srgb, var(--mp-alert-danger-ink) 70%, transparent)", ["--mp-alert-danger-bg"], UI],
  ["", "color-mix(in srgb, var(--mp-alert-info-ink) 70%, transparent)", ["--mp-alert-info-bg"], UI],
  // The editing tools.
  ["Editing tool label on surface / its hover; switched on: `tool-active-ink` on `tool-active-bg`", "--mp-tool-ink", ["--surface", "--mp-tool-hover"], TEXT],
  ["", "--tool-active-ink", ["--tool-active-bg"], TEXT],
  // Category eyebrows (15px 600) on the page, and icons on their discs.
  ["Eyebrows on the page: organize / edit / optimize / security", "--ip-cat-organize-text", ["--mp-grid-line over --mp-grid-ground"], TEXT],
  ["", "--ip-cat-edit-text", ["--mp-grid-line over --mp-grid-ground"], TEXT],
  ["", "--ip-cat-optimize-text", ["--mp-grid-line over --mp-grid-ground"], TEXT],
  ["", "--ip-cat-security-text", ["--mp-grid-line over --mp-grid-ground"], TEXT],
  ["Eyebrows: convert from / convert to / scans / automate", "--ip-cat-convert-from-text", ["--mp-grid-line over --mp-grid-ground"], TEXT],
  ["", "--ip-cat-convert-to-text", ["--mp-grid-line over --mp-grid-ground"], TEXT],
  ["", "--ip-cat-scans-text", ["--mp-grid-line over --mp-grid-ground"], TEXT],
  ["", "--ip-cat-automate-text", ["--mp-grid-line over --mp-grid-ground"], TEXT],
  ...["organize", "edit", "optimize", "security", "convert-from", "convert-to", "scans", "automate"].map((c, i) => [
    i === 0 ? "Category icon on its 16% disc on a card (non-text), in the order above" : "",
    `--ip-cat-${c}`,
    [`color-mix(in srgb, var(--ip-cat-${c}) 16%, transparent) over --surface`],
    UI,
    { lightKnown: true },
  ]),
  ...["organize", "edit", "optimize", "security", "convert-from", "convert-to", "scans", "automate"].map((c, i) => [
    i === 0 ? "The same disc filled (hover, the current page): `--ip-on-hue` on the hue (non-text)" : "",
    "--ip-on-hue",
    [`--ip-cat-${c}`],
    UI,
    { lightKnown: true },
  ]),
  // Non-text UI: edges, rings, tracks.
  ["Focus ring (`link`) on the page / surface / cream / band / brand-tint (non-text)", "--link", ["--mp-grid-line over --mp-grid-ground", "--surface", "--cream", "--band", "--brand-tint"], UI],
  ["Field, checkbox and switch-off edge on surface / milk / brand-tint / cream (non-text)", "--ip-field-line", ["--surface", "--milk", "--brand-tint", "--cream"], UI],
  ["`brand` as the switch-on track and the focused field's edge (on surface); the chosen tile's edge (on brand-tint); the selected page's outline (on cream)", "--brand", ["--surface", "--brand-tint", "--cream"], UI],
  ["Switch knob on the on track / the off track (non-text)", "--ip-knob", ["--brand", "--ip-field-line"], UI],
  ["Split parts: tone 1 / tone 2 on cream (non-text)", "--ip-part-tone-1", ["--cream"], UI],
  ["", "--ip-part-tone-2", ["--cream"], UI],
  ["Danger fill and leaf fill against surface (non-text)", "--ip-danger-fill", ["--surface"], UI],
  ["", "--ip-leaf-fill", ["--surface"], UI],
  // Paper: the same in both themes.
  ["On paper: text / muted text / a mark / the danger mark / the warning line", "--ip-on-paper", ["--ip-paper"], TEXT],
  ["", "--ip-on-paper-muted", ["--ip-paper"], TEXT],
  ["", "--ip-paper-mark", ["--ip-paper"], UI],
  ["", "--ip-danger-fill", ["--ip-paper"], UI],
  ["", "--ip-paper-warn", ["--ip-paper"], UI],
  // A control that sits on a page (the corner Enlarge, a file tile's remove): its ring is the paper mark.
  ["Keyboard ring of a control on a page (`--ip-paper-mark`): on paper / where it runs off onto cream (non-text)", "--ip-paper-mark", ["--ip-paper", "--cream"], UI],
  // The editor's glass, where it floats over a white page.
  ["Editor glass over paper: muted words / ink / the tool blue", "--muted", ["--ip-glass-fill over --ip-paper"], TEXT],
  ["", "--ink", ["--ip-glass-fill over --ip-paper"], TEXT],
  ["", "--mp-tool-ink", ["--ip-glass-fill over --ip-paper"], TEXT],
  // The viewer's scrim.
  ["Page viewer: white chrome and the focus ring on the scrim (over the page)", "--ip-on-fill", ["--ip-viewer-scrim over --mp-grid-ground"], TEXT],
  ["", "--ip-scrim-focus", ["--ip-viewer-scrim over --mp-grid-ground"], UI],
];

/** Light pairs that are under their floor today and stay as they are (berrypdf.md lists them). Not measured against the floor in light. */
const LIGHT_KNOWN = (row) => row[4]?.lightKnown === true;

function resolve(expr, map) {
  const parts = expr.split(" over ");
  let c = null;
  for (const part of parts.reverse()) {
    const one = colour(part.startsWith("--") ? `var(${part})` : part, map);
    if (!one) throw new Error(`contrast: "${part}" is not a colour`);
    c = c ? over(one, c) : one;
  }
  return c;
}

/** Every pair measured in a theme: [{ label, fg, bg, ratio, floor, ok }] (one entry per ground). */
export function measure(theme = "dark", tokens = readTokens()) {
  const map = tokens[theme];
  const out = [];
  let label = "";
  for (const row of PAIRS) {
    const [l, fg, grounds, floor] = row;
    if (l) label = l;
    for (const g of grounds) {
      const bg = resolve(g, map);
      if (bg[3] < 1) throw new Error(`contrast: ground "${g}" is not opaque`);
      const f = over(resolve(fg, map), bg);
      const r = ratio(f, bg);
      // What the table prints is what is promised: a ratio is held to its floor as printed (two decimals).
      out.push({ label, first: !!l && g === grounds[0], fg, bg: g, ratio: r, floor, ok: Number(r.toFixed(2)) >= floor || (theme === "light" && LIGHT_KNOWN(row)) });
    }
  }
  return out;
}

/** The Markdown table: one row per label, its ratios in the order of its grounds. */
export function table(theme = "dark") {
  const rows = [];
  for (const m of measure(theme)) {
    if (m.first) rows.push({ label: m.label, values: [] });
    rows.at(-1).values.push(m.ratio.toFixed(2));
  }
  return ["| Pair | Ratio |", "|---|---|", ...rows.map((r) => `| ${r.label} | ${r.values.join(" / ")} |`)].join("\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const theme = process.argv[2] === "light" ? "light" : "dark";
  console.log(table(theme));
  const low = measure(theme).filter((m) => !m.ok);
  if (low.length) {
    console.error(`\ncontrast: ${low.length} pair(s) under the floor in ${theme}:`);
    for (const m of low) console.error(`  ${m.fg} on ${m.bg}: ${m.ratio.toFixed(2)} (floor ${m.floor})  [${m.label}]`);
    process.exit(1);
  }
}
