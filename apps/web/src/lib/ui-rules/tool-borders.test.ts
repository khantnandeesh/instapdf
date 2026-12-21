/**
 * Where shared code lives (spec U6, docs/design/berrypdf.md "Shared components"): what a second tool needs
 * is in src/components or src/lib, never in the first tool's folder. So a tool's folder imports no other
 * tool's folder, and shared code imports no tool's folder at all; both may read the tool list at the root of
 * src/tools (registry.ts, variants.ts, seo.ts and the like). A builder can then tell what is shared by
 * where it is, and does not copy what looks like one tool's own.
 *
 * A tool's route file hands its tool to the one shared page (`ToolPage`, or `ToolFrame` alone for the editor)
 * and draws no frame of its own.
 *
 * And one look per slot (spec U3): a choice of one is the track (`look="tabs"`), or tiles where a dialog
 * lists them; never the old chips, which are the default look.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const SRC = join(__dirname, "../..");

/**
 * Folders that are one tool in two parts, and may import each other: Fill and sign is a mode of the editor
 * (one shell, one store).
 */
const ONE_TOOL = [["editor", "forms"]];
/** A page for tests only: it shows other tools' parts on purpose. */
const NOT_A_TOOL = new Set(["test-fixture"]);
/** Tiles, where a dialog lists a choice with a picture or a line of help each. */
const TILES = new Set(["tools/merge/MergeOptions.tsx", "tools/test-fixture/SettingsFixture.tsx"]);

function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(e.name) && !/\.d\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}
const files = sources(SRC).map((p) => ({ file: relative(SRC, p).replaceAll("\\", "/"), text: readFileSync(p, "utf8") }));

/** The tool folder a module path is in ("tools/merge/MergeTool" gives "merge"), or null at the root of src/tools and elsewhere. */
const toolOf = (path: string) => /^tools\/([^/]+)\//.exec(path)?.[1] ?? null;

/** Every module a file imports, as a path from src ("tools/merge/copy"), static or lazy. */
export function importsOf(file: string, text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) {
    const spec = m[1];
    if (spec.startsWith("@/")) out.push(spec.slice(2));
    else if (spec.startsWith(".")) out.push(join(file, "..", spec).replaceAll("\\", "/"));
  }
  return out;
}

export function crossings(file: string, text: string): string[] {
  const from = toolOf(file);
  if (from && NOT_A_TOOL.has(from)) return [];
  return importsOf(file, text)
    .filter((path) => {
      const to = toolOf(path);
      if (!to) return false;
      if (!from) return !/\.test\.tsx?$/.test(file); // shared code: no tool's folder (a test may build a tool's data)
      return to !== from && !ONE_TOOL.some((pair) => pair.includes(from) && pair.includes(to));
    })
    .map((path) => `${file} imports ${path}`);
}

it("AC-2041: a tool's folder imports no other tool's folder, and shared code imports none", () => {
  const found = files.filter((f) => f.file.startsWith("tools/") || f.file.startsWith("components/") || f.file.startsWith("lib/") || f.file.startsWith("app/")).flatMap((f) => (f.file.startsWith("app/") ? [] : crossings(f.file, f.text)));
  expect(found, `Move what two tools share to src/components or src/lib:\n${found.join("\n")}`).toEqual([]);
});

it("AC-2041: the guard sees static, lazy and relative imports, and leaves the tool list and one tool's two folders alone", () => {
  expect(crossings("tools/organize/OrganizeTool.tsx", 'import { c } from "@/tools/merge/copy";')).toHaveLength(1);
  expect(crossings("tools/organize/OrganizeTool.tsx", 'const load = () => import("../merge/workspace");')).toHaveLength(1);
  expect(crossings("components/page-edit/dialogs.tsx", 'import { c } from "@/tools/merge/copy-edit";')).toHaveLength(1);
  expect(crossings("lib/server-tools/job-tools.ts", 'import { A } from "@/tools/convert/html-options";')).toHaveLength(1);
  expect(crossings("tools/organize/OrganizeTool.tsx", 'import { flowTool } from "@/tools/registry"; import { x } from "./model"; import { y } from "../refs";')).toEqual([]);
  expect(crossings("tools/forms/FormTool.tsx", 'import { useStore } from "@/tools/editor/store";')).toEqual([]);
  expect(crossings("tools/editor/EditorTool.tsx", 'const load = () => import("../forms/lazy");')).toEqual([]);
  expect(crossings("tools/test-fixture/OfficeFixture.tsx", 'import { OfficeTool } from "@/tools/office/OfficeTool";')).toEqual([]);
  expect(crossings("lib/units/length-text.test.ts", 'import { c } from "@/tools/stamp/copy";')).toEqual([]);
});

/** What is wrong with a route file that shows a tool: it must hand its tool to the shared page and draw no frame of its own. */
export function ownFrame(file: string, text: string): string[] {
  if (!/^app\/[^/]+\/page\.tsx$/.test(file) || !importsOf(file, text).some((path) => toolOf(path))) return [];
  const out: string[] = [];
  if (!/<Tool(Page|Frame)[\s>]/.test(text)) out.push(`${file} does not use ToolPage`);
  if (/<main[\s>]|mp-toolstage|<RecordVisit|<ToolSeo/.test(text)) out.push(`${file} draws part of the page itself`);
  return out;
}

it("AC-2040: a tool's route file hands its tool to the shared page and draws no frame of its own", () => {
  const routes = files.filter((f) => /^app\/[^/]+\/page\.tsx$/.test(f.file) && importsOf(f.file, f.text).some((path) => toolOf(path)));
  expect(routes.length).toBeGreaterThanOrEqual(45);
  const found = routes.flatMap((f) => ownFrame(f.file, f.text));
  expect(found, `Use ToolPage (components/site/ToolPage.tsx):\n${found.join("\n")}`).toEqual([]);
});

it("AC-2040: the guard sees a route with its own frame, and leaves pages that show no tool alone", () => {
  const tool = 'import { MergeTool } from "@/tools/merge/MergeTool";';
  expect(ownFrame("app/merge-pdf/page.tsx", `${tool} export default () => <ToolPage tool={tool}><MergeTool /></ToolPage>;`)).toEqual([]);
  expect(ownFrame("app/edit-pdf/page.tsx", 'import { EditorTool } from "@/tools/editor/EditorTool"; export default () => <ToolFrame><EditorTool /></ToolFrame>;')).toEqual([]);
  expect(ownFrame("app/merge-pdf/page.tsx", `${tool} export default () => <main id="main"><MergeTool /></main>;`)).toHaveLength(2);
  expect(ownFrame("app/merge-pdf/page.tsx", `${tool} export default () => <ToolPage tool={tool}><RecordVisit slug="x" /><MergeTool /></ToolPage>;`)).toHaveLength(1);
  expect(ownFrame("app/merge-pdf/page.tsx", `${tool} export default () => <ToolPageLike><MergeTool /></ToolPageLike>;`)).toHaveLength(1);
  expect(ownFrame("app/privacy/page.tsx", 'import { tools } from "@/tools/registry"; export default () => <main id="main" />;')).toEqual([]);
  expect(ownFrame("app/test-fixtures/pdf-to-word/page.tsx", `${tool} export default () => <main />;`)).toEqual([]);
});

/** Each `SegmentedControl` in a file, as its `look` ("toolbar" when it has none: the default). */
export function looksIn(file: string, text: string): string[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && n.tagName.getText() === "SegmentedControl") {
      const look = n.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === "look");
      const init = look && ts.isJsxAttribute(look) ? look.initializer : undefined;
      out.push(!look ? "toolbar" : init && ts.isStringLiteral(init) ? init.text : "computed");
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

it("AC-2042: a choice of one has one look, the track; tiles only where a dialog lists them", () => {
  const found = files
    .filter((f) => f.file.endsWith(".tsx") && !f.file.startsWith("components/ui/") && !/\.test\.tsx$/.test(f.file))
    .flatMap((f) => looksIn(f.file, f.text).map((look) => ({ file: f.file, look })))
    .filter(({ file, look }) => look !== "tabs" && !(look === "tiles" && TILES.has(file)))
    .map(({ file, look }) => `${file}: look "${look}"`);
  expect(found, `Use look="tabs" (docs/design/berrypdf.md, spec U3):\n${found.join("\n")}`).toEqual([]);
});

it("AC-2042: the guard reads the look, also when it is missing or worked out", () => {
  expect(looksIn("x.tsx", 'const a = <SegmentedControl look="tabs" label="A" value={v} options={o} onChange={(x) => set(x)} />;')).toEqual(["tabs"]);
  expect(looksIn("x.tsx", "const a = <SegmentedControl label=\"A\" value={v} options={o} onChange={set} />;")).toEqual(["toolbar"]);
  expect(looksIn("x.tsx", 'const a = <><SegmentedControl look={wide ? "tabs" : "toolbar"} label="A" /><SegmentedControl look="tiles" label="B" /></>;')).toEqual(["computed", "tiles"]);
});
