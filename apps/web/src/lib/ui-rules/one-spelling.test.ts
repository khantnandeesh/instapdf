/**
 * One spelling (spec U4, docs/design/berrypdf.md "Voice"): what a user reads is in American spelling, as
 * the tools' own names are ("Organize PDF", "Grayscale PDF", which are what people search for).
 *
 * Reads every string and every piece of JSX text in src that could be shown (two words or more, or one
 * capitalised word) and fails on a British form. Names in code (`colour`, `ColourSwatch`), test ids, class
 * names, import paths and one-word search aliases ("greyscale" in the registry) are not text and are left.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const SRC = join(__dirname, "../..");

/** British forms and the spelling to use. A stem covers its endings (colours, coloured, recognised). */
const BRITISH: [RegExp, string][] = [
  [/colour/i, "color"],
  [/grey/i, "gray"],
  [/centre/i, "center"],
  [/cancell(ed|ing)/i, "canceled, canceling"],
  [/labell(ed|ing)/i, "labeled, labeling"],
  [/travell(ed|ing)/i, "traveled, traveling"],
  [/modell(ed|ing)/i, "modeled, modeling"],
  [/(recogn|organ|optim|custom|minim|maxim|summar|normal|capital|final|personal|real|special|standard|synchron|util|visual|priorit|categor|authori|initial|digit|emphas|apolog)is(e|es|ed|ing|er|ers|ation|ations)\b/i, "-ize"],
  [/analys(e|es|ed|ing)\b/i, "analyze"],
  [/licence/i, "license"],
  [/behaviour/i, "behavior"],
  [/favourite/i, "favorite"],
  [/neighbour/i, "neighbor"],
  [/honour/i, "honor"],
  [/catalogue/i, "catalog"],
  [/dialogue/i, "dialog"],
  [/\bmetres?\b/i, "meter"],
  [/programme/i, "program"],
  [/\bfulfil\b/i, "fulfill"],
  [/judgement/i, "judgment"],
];

/** Attributes whose value is a name, not text. */
const NAME_ATTR = /^(className|id|data-.*|key|htmlFor|href|src|type|role|name|variant|look|size)$/;

function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(e.name) && !/\.(test|d)\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

/** The British forms in one file's visible text, as "file:line: word (use …): text". */
export function britishIn(file: string, text: string): string[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) || ts.isJsxText(n)) {
      const s = n.text.trim();
      const p = n.parent;
      const isName =
        ts.isImportDeclaration(p) ||
        ts.isExportDeclaration(p) ||
        ts.isLiteralTypeNode(p) ||
        (ts.isJsxAttribute(p) && NAME_ATTR.test(p.name.getText())) ||
        (ts.isPropertyAssignment(p) && p.name === n) ||
        (ts.isCallExpression(p) && /import|require|getByTestId|querySelector/.test(p.expression.getText()));
      if (!isName && (/\s/.test(s) || /^[A-Z][a-z]+$/.test(s))) {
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

it("AC-2031: the guard sees text and leaves names alone", () => {
  expect(britishIn("x.tsx", 'const a = <p title="Pick a colour">Top centre</p>;')).toHaveLength(2);
  expect(britishIn("x.ts", 'const c = { label: "Cancelled. Nothing was sent." };')).toHaveLength(1);
  expect(britishIn("x.tsx", 'import { ColourSwatch } from "./ColourSwatch"; const colour = <i data-testid="colour-swatch" className="grey" />; const k = ["greyscale"];')).toEqual([]);
});
