/**
 * One spelling (spec U4, docs/design/berrypdf.md "Voice"): what a user reads is in American spelling, as
 * the tools' own names are ("Organize PDF", "Grayscale PDF", which are what people search for).
 *
 * Reads every string and every piece of JSX text in src, and in the script that writes the licenses
 * page, and fails on a British form. Left alone: what is a name, not text (import paths, class names,
 * ids, test ids, object keys, type literals, compared values, a selector handed to a selector call, one token that is a path or a
 * key); the code values in CODE where they are data (an option's stored value, a search alias); and the
 * quoted names in QUOTED.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const SRC = join(__dirname, "../..");
/** Outside src, the one script whose own words reach a page: the names and notes on /licenses. */
const ALSO = ["../scripts/licenses.mjs"];

/** British forms and the spelling to use. A stem covers its endings (colours, coloured, recognised). */
const BRITISH: [RegExp, string][] = [
  [/colour/i, "color"],
  [/(flav|lab|hum|hon|neighb|harb|rum|vap|fav|behavi|endeav|arm|od|rig)our/i, "-or"],
  [/\bgrey(?!hound)/i, "gray"],
  [/(cent|fib|lit|met|theat|calib)re(s|d)?\b|centring/i, "-er (center, meter, millimeter, centering)"],
  [/(cancel|label|travel|model|level|total|signal|dial|tunnel|marvel)l(ed|ing|ers?)\b/i, "one l (canceled, labeling)"],
  [/\benrol\b|skilful|instalment/i, "enroll, skillful, installment"],
  [/focuss(ed|ing)/i, "focused, focusing"],
  [/(recogn|organ|optim|custom|minim|maxim|summar|normal|capital|final|personal|real|special|standard|synchron|util|visual|priorit|categor|author|initial|digit|emphas|apolog|raster|serial|linear|anonym|sanit|local|vector|random|memor|familiar|modern|italic|character|central|stabil|equal|item)is(e|es|ed|ing|er|ers|ation|ations)\b/i, "-ize"],
  [/analys(e|ed|ing)\b/i, "analyze"],
  [/\bpractis(e|es|ed|ing)\b/i, "practice"],
  [/(lic|def|off|pret)ence/i, "-ense (license)"],
  [/(catal|dial|anal)ogue/i, "-og (catalog, dialog)"],
  [/programmes?\b/i, "program"],
  [/\bfulfil\b/i, "fulfill"],
  [/judgement|acknowledgement/i, "judgment, acknowledgment"],
  [/\bageing\b|\bwhilst\b|\bamongst\b/i, "aging, while, among"],
  [/artefact/i, "artifact"],
  [/anti-?clockwise/i, "counterclockwise"],
];

/**
 * Code values that are British words: a stored option's value, a job's state on the wire, a search alias
 * people type. Left alone where they stand as data; as JSX text or handed to a call they are words.
 */
const CODE = new Set(["colour", "grey", "greyscale", "centre", "cancelled"]);
/** Names quoted as their owners write them. */
const QUOTED = /Ubuntu Font Licence/g;
/** Attributes whose value is a name, not text. */
const NAME_ATTR = /^(className|id|data-.*|key|htmlFor|href|src|testId)$/;
/** Calls whose string argument is a name: a module, a path's part, a selector, a test id. */
const NAME_CALL = /^(import|require|join|resolve)$|(getByTestId|querySelector|querySelectorAll|closest|matches|getElementById)$/;
/** Object keys whose value is not shown: `also` holds the search terms a tool's page text answers (tools/seo.ts). */
const NAME_KEY = /^(also|keywords|testId|id|slug|icon)$/;
/**
 * One token that is a selector's start, a path, a key or an id's start ("#stamp-colour-bar",
 * "berrypdf:editor:recent-colours", "stamp-colour-"). One token only: a sentence that happens to start with
 * a bracket, a "#" or a file type, or to hold a {token}, is still a sentence. Its closing full stops are
 * not part of the token ("Recognising...").
 */
const NOT_WORDS = /^[#.[][\w-]\S*$|^\S*[-:/#[=_.]\S+$|^\S+-$/;
/** A label in one hyphened word ("Auto-centre", "Full-colour") is a word, not a key: keys are lowercase. */
const LABEL = /^[A-Z][A-Za-z]*(-[A-Za-z]+)+$/;
/** Never a name, in one token or not. */
const ALWAYS = /anti-?clockwise/i;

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
      const isData = CODE.has(s) && !ts.isJsxText(n) && !ts.isCallExpression(p);
      const token = s.replace(/[.…!?,:;]+$/, "");
      const isKey = !ts.isJsxText(n) && !LABEL.test(token) && !ALWAYS.test(s) && NOT_WORDS.test(token);
      if (!isName && !isData && !isKey) {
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
  const found = [...sources(SRC).sort(), ...ALSO.map((f) => join(SRC, f))].flatMap((file) => britishIn(relative(SRC, file).replaceAll("\\", "/"), readFileSync(file, "utf8")));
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
  expect(hits('const k = { keywords: ["greyscale"], also: ["greyscale pdf"], value: "grey" }; if (o.fill === "colour" || o["centre"]) el.querySelector("#stamp-colour-bar option");')).toBe(0);
  expect(hits('const key = "berrypdf:editor:recent-colours"; const id = `stamp-colour-${where}`; const path = "fonts/lib/licences/1.txt"; <ColorButton testId="text-colour" />;')).toBe(0);
  // A code value is data only where it stands as data: said aloud or drawn, it is a word.
  expect(hits('ctl.announce("cancelled"); const a = <b>grey</b>;')).toBe(2);
  // A sentence stays a sentence whatever it holds: a {token}, a bracket, a file type, a leading full stop, a hyphen.
  expect(hits('const a = plural(n, "One picture keeps its colour.", "{n} pictures keep their colour.");')).toBe(2);
  expect(hits('const a = "Press ] to turn it clockwise or [ to turn it anticlockwise"; const b = "A grey page, saved with .pdf at the end.";')).toBe(2);
  expect(hits('const a = `${name}. Cancelled moves stay put.`; const b = "open-source licences"; const c = "anti-clockwise";')).toBe(3);
  // Also when it starts like a selector or a file type, and when it is drawn as text.
  expect(hits('const a = "[Esc] closes the colour picker"; const b = "#1 keeps its colour"; const c = `${name}.pdf was saved in colour`;')).toBe(3);
  expect(hits('const a = <p>.pdf files keep their colour</p>; const b = <p>full-colour</p>; const c = { label: "Auto-centre", busy: "Recognising..." };')).toBe(4);
  expect(hits('const a = { busy: "Re-colouring...", ask: "Full-colour?" }; const b = `Auto-centre: ${on}`;')).toBe(3);
});
