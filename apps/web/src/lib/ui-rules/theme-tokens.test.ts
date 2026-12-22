/**
 * Two themes, one set of names (spec U8). The dark theme is the token values under
 * `:root[data-theme="dark"]` in styles/tokens.css. This test keeps that block honest:
 *
 * - every colour pair in scripts/contrast.mjs meets its WCAG 2.1 AA floor in both themes;
 * - a colour token the app uses has a dark value, or is on the short list of colours that are the
 *   same in both themes (paper and what is drawn on it, white on a fill, the berry fill itself);
 * - a BerryPDF shadow that is still a literal (no screen uses it yet) stays unused until it is themed;
 * - the dark block only re-values names the light theme defines (a typo would style nothing);
 * - the pre-paint ground (lib/theme) is the page ground of each theme.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { colour, measure, readTokens } from "../../../scripts/contrast.mjs";
import { THEME_GROUND, THEME_KEY, themeScript } from "../theme/theme";

const SRC = join(__dirname, "../..");
const tokens = readTokens();

/** One value in both themes, on purpose. */
const SAME_IN_BOTH: Record<string, string> = {
  "--brand": "the one filled action: strawberry red under white words in both themes",
  "--ip-on-primary": "white on the berry fill",
  "--ip-on-fill": "white on a leaf, danger or pill fill",
  "--brand-deep": "the BETA / NEW pill's fill: deep berry under white words in both themes",
  "--ip-sheen": "the light along the top of the berry button",
  "--blossom-heart": "the blossom sticker's yellow heart: a picture",
  "--ip-paper": "a page is white paper in both themes",
  "--ip-on-paper": "text on paper",
  "--ip-on-paper-strong": "text on paper",
  "--ip-on-paper-muted": "text on paper",
  "--ip-paper-mark": "a mark drawn on paper",
  "--ip-paper-on": "a chosen face on paper",
  "--ip-paper-warn": "a warning line on paper",
  "--ip-paper-unset": "a page that is not drawn yet",
};

function files(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (/\.(css|tsx?)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

const LITERAL = /#[0-9a-f]{3,8}\b|\brgba?\(/i;

const TOKENS_CSS = join(SRC, "styles/tokens.css");
/** Everything but tokens.css: what the app draws with. */
const app = files(SRC)
  .filter((f) => f !== TOKENS_CSS)
  .map((f) => readFileSync(f, "utf8"))
  .join("\n");
const own = readFileSync(TOKENS_CSS, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
/** Used by the app: named in its code, drawn by the utility of its `--color-*` or `--shadow-*`, or read by a token that is. */
const UTIL = "(?:bg|text|border|ring|fill|stroke|outline|from|to|via|shadow|decoration|divide|accent|caret)";
function used(name: string, seen = new Set<string>()): boolean {
  if (seen.has(name)) return false;
  seen.add(name);
  if (new RegExp(`${name}(?![\\w-])`).test(app)) return true;
  const colour = name.match(/^--color-(.+)$/)?.[1];
  if (colour && new RegExp(`${UTIL}-${colour}(?![\\w-])`).test(app)) return true;
  const shadow = name.match(/^--shadow-(.+)$/)?.[1];
  if (shadow && new RegExp(`shadow-${shadow}(?![\\w-])`).test(app)) return true;
  const readers = [...own.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].filter((d) => new RegExp(`var\\(${name}[,)]`).test(d[2])).map((d) => d[1]);
  return readers.some((r) => used(r, seen));
}

describe("theme tokens", () => {
  for (const theme of ["dark", "light"] as const) {
    it(`${theme}: every measured pair meets its floor`, () => {
      const low = measure(theme, tokens)
        .filter((m) => !m.ok)
        .map((m) => `${m.fg} on ${m.bg}: ${m.ratio.toFixed(2)} (floor ${m.floor})`);
      expect(low).toEqual([]);
    });
  }

  it("a colour token in use has a dark value or is the same in both themes on purpose", () => {
    const missing = Object.entries(tokens.light)
      .filter(([name, value]) => LITERAL.test(value) && !(name in tokens.darkOnly) && !(name in SAME_IN_BOTH))
      // A shadow or a scrim counts too: its colour is a literal in the light value.
      .filter(([name]) => used(name))
      .map(([name]) => name);
    expect(missing, "give each a value under :root[data-theme=\"dark\"] in styles/tokens.css").toEqual([]);
  });

  it("a shadow utility in use is themed: a literal left in @theme is one no screen uses", () => {
    // Tailwind's shadow values live in `@theme static`, outside :root, so the check above does not see them.
    // One in use reads a --sh-* token (a value per theme); a literal there is light's pink in dark too.
    const theme = [...own.matchAll(/@theme[^{]*\{([^}]*)\}/g)].map((m) => m[1]).join("\n");
    const literal = [...theme.matchAll(/(--shadow-[\w-]+)\s*:\s*([^;]+);/g)].filter((d) => LITERAL.test(d[2]));
    expect(theme, "the @theme block that holds the shadows is read").toContain("--shadow-card:");
    const inUse = literal.map((d) => d[1]).filter((name) => used(name));
    expect(inUse, "move its value to a --sh-* token in :root, with a dark value, and point the --shadow-* at it").toEqual([]);
  });

  it("the list of same-in-both colours holds no stale name", () => {
    const stale = Object.keys(SAME_IN_BOTH).filter((name) => !(name in tokens.light) || name in tokens.darkOnly);
    expect(stale).toEqual([]);
  });

  it("the dark block re-values light names only", () => {
    const unknown = Object.keys(tokens.darkOnly).filter((name) => !(name in tokens.light));
    expect(unknown).toEqual([]);
  });

  it("the pre-paint ground is each theme's page ground", () => {
    const hex = (c: number[] | null) => (c ? "#" + c.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, "0")).join("") : "");
    expect(hex(colour("var(--mp-grid-ground)", tokens.dark))).toBe(THEME_GROUND.dark);
    expect(hex(colour("var(--mp-grid-ground)", tokens.light))).toBe(THEME_GROUND.light);
  });

  it("the dark block sets color-scheme, and the light theme keeps its own", () => {
    const css = readFileSync(join(SRC, "styles/tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).toMatch(/:root\[data-theme="dark"\]\s*\{[^}]*color-scheme:\s*dark/);
    expect(css).not.toMatch(/prefers-color-scheme/);
  });

  it("the pre-paint script reads the stored choice and never the OS", () => {
    expect(themeScript).toContain(JSON.stringify(THEME_KEY));
    expect(themeScript).not.toContain("prefers-color-scheme");
    expect(themeScript).not.toContain("matchMedia");
  });
});
