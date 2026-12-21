/**
 * Where shared code lives (spec U6, docs/design/berrypdf.md "Shared components"): what a second tool needs
 * is in src/components or src/lib, never in the first tool's folder. So a tool's folder imports no other
 * tool's folder, and nothing else in src imports a tool's folder at all, but a route's page.tsx, which shows
 * its tool. All may read the tool list at the root of src/tools (registry.ts, variants.ts, seo.ts and the
 * like), and those files are held to the same rule. A builder can then tell what is shared by where it is,
 * and does not copy what looks like one tool's own.
 *
 * A tool's route file hands its tool to the one shared page (`ToolPage`; `ToolFrame` alone only on the routes
 * listed in FRAME_ONLY) and draws no frame of its own.
 *
 * And one look per slot (spec U3): a choice of one is the track (`look="tabs"`), or tiles where a dialog
 * lists them; never the old chips, which are the default look.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { IMPORT_RE } from "../../../scripts/ci/affected.mjs";

const SRC = join(__dirname, "../..");

/**
 * Folders that are one tool in two parts, and may import each other: Fill and sign is a mode of the editor
 * (one shell, one store).
 */
const ONE_TOOL = [["editor", "forms"]];
/** A page for tests only: it shows other tools' parts on purpose. */
const NOT_A_TOOL = new Set(["test-fixture"]);
/** Files that may show tiles: Merge's options, where the dialog lists a choice with a line of help each, and the page for tests. */
const TILES = new Set(["tools/merge/MergeOptions.tsx", "tools/test-fixture/SettingsFixture.tsx"]);
/**
 * Routes that take the frame alone, and must: the editor's two pages (what a page imports is in its first
 * load, and they show no page text) and the pages for tests. The editor's pages record no visit either, as
 * before U6; F2 says a usable tool's page records one (a follow-up in the backlog row, not a rule).
 */
const FRAME_ONLY = (file: string) => file === "app/edit-pdf/page.tsx" || file === "app/sign-pdf/page.tsx" || file.startsWith("app/test-fixtures/");

function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}
const files = sources(SRC).map((p) => ({ file: relative(SRC, p).replaceAll("\\", "/"), text: readFileSync(p, "utf8") }));

const TOOL_FOLDERS = new Set(
  readdirSync(join(SRC, "tools"), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name),
);
/**
 * The tool folder a module path is in ("tools/merge/MergeTool" and the folder itself, "tools/merge", give
 * "merge"), or null for a file at the root of src/tools and elsewhere.
 */
const toolOf = (path: string) => {
  const name = /^tools\/([^/]+)(?:\/|$)/.exec(path)?.[1];
  return name && TOOL_FOLDERS.has(name) ? name : null;
};

/** A path that is put together, in `import(`, `require(` or `new URL(`: its fixed start says which folder it reaches into. */
const TEMPLATE_RE = /\b(?:import|require|new URL)\s*\(\s*`([^`$\n]+)\$\{/g;
/** A lazy import with a comment before its path (a chunk name). */
const COMMENTED_RE = /\bimport\s*\(\s*\/\*[^*]*\*\/\s*["'`]([^"'`$\n]+)/g;

/**
 * Every module a file names, as a path from src ("tools/merge/copy"): `from`, a bare `import "x"`, `import(`,
 * `require(` and `new URL(` (the CI script's own pattern), an `import(` with a comment before its path, and
 * the fixed start of a path put together. A path that leaves src and comes back is read from where it lands.
 */
export function importsOf(file: string, text: string): string[] {
  const out: string[] = [];
  for (const m of [...text.matchAll(IMPORT_RE), ...text.matchAll(TEMPLATE_RE), ...text.matchAll(COMMENTED_RE)]) {
    const spec = m[1];
    const path = spec.startsWith("@/") ? posix.normalize(spec.slice(2)) : spec.startsWith(".") ? posix.join(posix.dirname(file), spec) : null;
    if (path) out.push(path.replace(/^(?:\.\.\/)+src\//, ""));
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

it("AC-2041: a tool's folder imports no other tool's folder, and nothing else but a route's page imports one", () => {
  // Every file in src but the routes' own page.tsx (AC-2040 reads those): a tool's folder, shared code, and
  // what stands beside a route or anywhere else, so a tool cannot be reached round the rule.
  const walked = files.filter((f) => !/^app\/(?:.*\/)?page\.tsx$/.test(f.file));
  for (const dir of ["tools/", "components/", "lib/", "app/"]) expect(walked.filter((f) => f.file.startsWith(dir)).length, dir).toBeGreaterThan(20);
  for (const file of ["types/utif.d.ts", "middleware.ts", "tools/registry.ts"]) expect(walked.some((f) => f.file === file), file).toBe(true);
  expect(walked.some((f) => f.file === "app/merge-pdf/page.tsx")).toBe(false);
  const found = walked.flatMap((f) => crossings(f.file, f.text));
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
  // The folder itself (its index), from a tool and from shared code.
  expect(crossings("tools/organize/OrganizeTool.tsx", 'import { c } from "@/tools/merge";')).toHaveLength(1);
  expect(crossings("tools/organize/OrganizeTool.tsx", 'import { c } from "../merge";')).toHaveLength(1);
  expect(crossings("components/workspace/workspace.tsx", 'import { c } from "@/tools/merge";')).toHaveLength(1);
  // Other ways to name a module, and a path that goes round.
  expect(crossings("tools/organize/OrganizeTool.tsx", 'const c = require("../merge/copy");')).toHaveLength(1);
  expect(crossings("tools/organize/OrganizeTool.tsx", 'const w = new Worker(new URL("../merge/worker.ts", import.meta.url));')).toHaveLength(1);
  expect(crossings("tools/organize/OrganizeTool.tsx", "const load = (n: string) => import(`../merge/${n}`);")).toHaveLength(1);
  expect(crossings("tools/organize/OrganizeTool.tsx", 'import "../merge/merge.css";')).toHaveLength(1);
  expect(crossings("tools/organize/OrganizeTool.tsx", 'import { c } from "@/components/../tools/merge/copy";')).toHaveLength(1);
  expect(crossings("tools/organize/OrganizeTool.tsx", 'export { c } from "@/tools/merge/copy"; import type { T } from "@/tools/merge/types";')).toHaveLength(2);
  expect(crossings("tools/organize/OrganizeTool.tsx", 'const load = () => import(/* webpackChunkName: "merge" */ "../merge/workspace");')).toHaveLength(1);
  expect(crossings("tools/organize/OrganizeTool.tsx", "const w = (n: string) => new Worker(new URL(`../merge/${n}.ts`, import.meta.url));")).toHaveLength(1);
  expect(crossings("tools/organize/OrganizeTool.tsx", 'import { c } from "@/../src/tools/merge/copy";')).toHaveLength(1);
  // What stands beside a route, or anywhere else in src, is held to the shared code's rule; a route's page is not (AC-2040).
  expect(crossings("app/flip-pdf/Client.tsx", 'import { FlipTool } from "@/tools/page-shape/FlipTool";')).toHaveLength(1);
  expect(crossings("types/tools.d.ts", 'import type { T } from "@/tools/merge/types";')).toHaveLength(1);
  // A file at the root of src/tools is shared code too: it reaches into no tool's folder (its tests may).
  expect(crossings("tools/registry.ts", 'import { c } from "./merge/copy";')).toHaveLength(1);
  expect(crossings("tools/voice.test.ts", 'import { c } from "./merge/copy";')).toEqual([]);
  // A file at the root of src/tools is the tool list, whatever its name.
  expect(crossings("tools/organize/OrganizeTool.tsx", 'import { variantTool } from "@/tools/variants";')).toEqual([]);
});

/** What is wrong with a route file that shows a tool: it must hand its tool to the shared page and draw no frame of its own. */
const showsTool = (file: string, text: string) => /^app\/(?:.*\/)?page\.tsx$/.test(file) && importsOf(file, text).some((path) => toolOf(path));

export function ownFrame(file: string, text: string): string[] {
  if (!showsTool(file, text)) return [];
  const out: string[] = [];
  const [use, not] = FRAME_ONLY(file) ? ["ToolFrame", "ToolPage"] : ["ToolPage", "ToolFrame"];
  if (!new RegExp(`<${use}[\\s>]`).test(text) || new RegExp(`<${not}[\\s>]`).test(text)) out.push(`${file} does not use ${use} alone`);
  if (/<main[\s>]|mp-toolstage|<RecordVisit|<ToolSeo/.test(text)) out.push(`${file} draws part of the page itself`);
  return out;
}

it("AC-2040: a tool's route file hands its tool to the shared page and draws no frame of its own", () => {
  const routes = files.filter((f) => showsTool(f.file, f.text));
  expect(routes.length).toBeGreaterThanOrEqual(49);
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
  // The frame alone is for the routes listed, and a nested route is a route.
  expect(ownFrame("app/flip-pdf/page.tsx", 'import { FlipTool } from "@/tools/page-shape/FlipTool"; export default () => <ToolFrame><FlipTool /></ToolFrame>;')).toHaveLength(1);
  expect(ownFrame("app/sign-pdf/page.tsx", 'import { EditorTool } from "@/tools/editor/EditorTool"; export default () => <ToolFrame><EditorTool /></ToolFrame>;')).toEqual([]);
  expect(ownFrame("app/(tools)/flip-two/page.tsx", `${tool} export default () => <main id="main"><div className="mp-toolstage"><MergeTool /></div></main>;`)).toHaveLength(2);
  expect(ownFrame("app/test-fixtures/pdf-to-word/page.tsx", 'import { OfficeFixture } from "@/tools/test-fixture/OfficeFixture"; export default () => <ToolFrame><OfficeFixture /></ToolFrame>;')).toEqual([]);
  expect(ownFrame("app/test-fixtures/pdf-to-word/page.tsx", 'import { OfficeFixture } from "@/tools/test-fixture/OfficeFixture"; export default () => <main />;')).toHaveLength(2);
  // A listed route on the whole page fails, and so does any route with both tags.
  expect(ownFrame("app/edit-pdf/page.tsx", 'import { EditorTool } from "@/tools/editor/EditorTool"; export default () => <ToolPage tool={tool}><EditorTool /></ToolPage>;')).toHaveLength(1);
  expect(ownFrame("app/edit-pdf/page.tsx", 'import { EditorTool } from "@/tools/editor/EditorTool"; export default () => <ToolPage tool={tool}><ToolFrame><EditorTool /></ToolFrame></ToolPage>;')).toHaveLength(1);
  expect(ownFrame("app/merge-pdf/page.tsx", `${tool} export default () => <ToolPage tool={tool}><ToolFrame><MergeTool /></ToolFrame></ToolPage>;`)).toHaveLength(1);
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
    .filter((f) => f.file.endsWith(".tsx") && !f.file.startsWith("components/ui/"))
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
