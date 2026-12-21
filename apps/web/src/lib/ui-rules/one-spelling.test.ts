/**
 * One spelling (spec U4, docs/design/berrypdf.md "Voice"): what a user reads is in American spelling, as
 * the tools' own names are ("Organize PDF", "Grayscale PDF", which are what people search for).
 *
 * Reads every string and every piece of JSX text in src and fails on a British form. Left alone: what
 * is a name, not text (import paths, class names, ids, test ids, object keys, type literals, selectors);
 * the code values in CODE (an option's stored value, a search alias); and the quoted names in QUOTED.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const SRC = join(__dirname, "../..");

/** British forms and the spelling to use. A stem covers its endings (colours, coloured, recognised). */
const BRITISH: [RegExp, string][] = [
  [/colour/i, "color"],
  [/(flav|lab|hum|hon|neighb|harb|rum|vap|fav|behavi|endeav)our/i, "-or"],
  [/grey/i, "gray"],
  [/(cent|fib|lit|met|theat|calib)re(s|d)?\b/i, "-er (center, meter, millimeter)"],
  [/(cancel|label|travel|model|level|total|signal|dial|tunnel|marvel)l(ed|ing)/i, "one l (canceled, labeling)"],
  [/focuss(ed|ing)/i, "focused, focusing"],
  [/(recogn|organ|optim|custom|minim|maxim|summar|normal|capital|final|personal|real|special|standard|synchron|util|visual|priorit|categor|author|initial|digit|emphas|apolog|raster|serial|linear|anonym|sanit|local|vector|random|memor|familiar|modern)is(e|es|ed|ing|er|ers|ation|ations)\b/i, "-ize"],
  [/analys(e|es|ed|ing)\b/i, "analyze"],
  [/(lic|def|off|pret)ence/i, "-ense (license)"],
  [/(catal|dial|anal)ogue/i, "-og (catalog, dialog)"],
  [/programmes?\b/i, "program"],
  [/\bfulfil\b/i, "fulfill"],
  [/judgement/i, "judgment"],
  [/artefact/i, "artifact"],
  [/anticlockwise/i, "counterclockwise"],
];

/** Code values that are British words: a stored option's value, a job's state on the wire, a search alias people type. Never shown. */
const CODE = new Set(["colour", "grey", "greyscale", "centre", "cancelled"]);
/** Names quoted as their owners write them. */
const QUOTED = /Ubuntu Font Licence/g;
/** Attributes whose value is a name, not text. */
const NAME_ATTR = /^(className|id|data-.*|key|htmlFor|href|src)$/;
/** Calls whose string argument is a name: a module, a selector, a test id. */
const NAME_CALL = /^(import|require)$|(getByTestId|querySelector|querySelectorAll|closest|matches|getElementById)$/;
/** Object keys whose value is not shown: `also` holds the search terms a tool's page text answers (tools/seo.ts). */
const NAME_KEY = /^(also|keywords|testId|id|slug|icon)$/;
/** A string that is a selector, a path or a class list, not words. */
const NOT_WORDS = /^[#.\[]|[\[\]=>{}]|\.(ts|tsx|css|pdf|png|txt|json)\b|^[\w./-]*\/[\w./-]*$|^[a-z0-9]+(-[a-z0-9:[\]]*)+( [\w:[\]./-]+)*$|^[\w-]+(:[\w-]+)+$/;

function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(e.name) && !/\.(test|d)\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

/** The British forms in one file's text, as "file:line: word (use …): text". */
export function britishIn(file: string, text: string): string[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) || ts.isJsxText(n)) {
      const s = n.text.trim().replace(QUOTED, "");
      const p = n.parent;
      const isName =
        ts.isImportDeclaration(p) ||
        ts.isExportDeclaration(p) ||
        ts.isLiteralTypeNode(p) ||
        ts.isElementAccessExpression(p) ||
        (ts.isBinaryExpression(p) && /^[=!]==?$/.test(p.operatorToken.getText())) ||
        ts.isCaseClause(p) ||
        (ts.isJsxAttribute(p) && NAME_ATTR.test(p.name.getText())) ||
        (ts.isPropertyAssignment(p) && (p.name === n || NAME_KEY.test(p.name.getText()))) ||
        (ts.isArrayLiteralExpression(p) && ts.isPropertyAssignment(p.parent) && NAME_KEY.test(p.parent.name.getText())) ||
        (ts.isCallExpression(p) && NAME_CALL.test(p.expression.getText().split(".").pop()!));
      if (!isName && !CODE.has(s) && !NOT_WORDS.test(s)) {
        for (const [form, use] of BRITISH) {
          const m = form.exec(s);
          if (m) found.push(`${file}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}: "${m[0]}" (use ${use}): ${s.replace(/\s+/g, " ").slice(0, 80)}`);
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

it("AC-2031: what a user reads has one spelling, the American one of the tools' names", () => {
  const found = sources(SRC).sort().flatMap((file) => britishIn(relative(SRC, file).replaceAll("\\", "/"), readFileSync(file, "utf8")));
  expect(found, `British spelling in text a user reads:\n${found.join("\n")}`).toEqual([]);
});

it("AC-2031: the guard sees text, in one word or many, and leaves names alone", () => {
  const hits = (code: string) => britishIn("x.tsx", code).length;
  expect(hits('const a = <p title="Pick a colour">Top centre</p>;')).toBe(2);
  expect(hits('const c = { label: "Cancelled. Nothing was sent." };')).toBe(1);
  // Inside a longer word, in one lowercase word, in a template's parts, in a prop that is text.
  expect(hits('const a = { field: "Margin in millimetres", name: "Millimetres" };')).toBe(2);
  expect(hits('const a = `${v}° ${v > 0 ? "clockwise" : "anticlockwise"}`;')).toBe(1);
  expect(hits('const a = `${n} colours`; const b = plural(n, "licence"); const c = <span>coloured</span>;')).toBe(3);
  expect(hits('const a = <Field name="Text colour" />; important("Pick a colour");')).toBe(2);
  // American words that hold a British stem, and names quoted as their owners write them.
  expect(hits('const a = "A programmer programmed the meter and the center, by the Ubuntu Font Licence 1.0";')).toBe(0);
  // Names in code: components, ids, class names, keys, stored values, comparisons, search terms.
  expect(hits('import { ColourSwatch } from "./ColourSwatch"; const colour = <i data-testid="colour-swatch" className="grey" id="hf-colour-more" />;')).toBe(0);
  expect(hits('const k = { keywords: ["greyscale"], also: ["greyscale pdf"], value: "grey" }; if (o.fill === "colour" || o["centre"]) run("#stamp-colour-bar option");')).toBe(0);
});
