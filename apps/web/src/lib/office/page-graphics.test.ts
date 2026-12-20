import { describe, expect, it } from "vitest";
import { mergeRules, readGraphics, readLinks } from "./page-graphics";
import { h, v } from "./test-model";

/** pdf.js operator numbers, as far as these lists use them. */
const OPS = { save: 10, restore: 11, transform: 12, setLineWidth: 2, constructPath: 91, stroke: 20, closeStroke: 21, fill: 22, eoFill: 23, fillStroke: 24, eoFillStroke: 25, closeFillStroke: 26, closeEOFillStroke: 27, endPath: 28, clip: 29, eoClip: 30, setFillRGBColor: 59, setFillGray: 57, setFillCMYKColor: 61, setFillColor: 54, setFillColorN: 55, setFillTransparent: 93, paintFormXObjectBegin: 74, paintFormXObjectEnd: 75, paintImageXObject: 85, paintInlineImageXObject: 86, shadingFill: 62, rawFillPath: 94, paintImageMaskXObject: 83, paintImageMaskXObjectGroup: 84, paintImageMaskXObjectRepeat: 89, paintSolidColorImageMask: 90, paintInlineImageXObjectGroup: 87, paintImageXObjectRepeat: 88 };
/** A 600 × 800 page: user space (y up) to display space (y down). */
const BASE = [1, 0, 0, -1, 0, 800];
const PAGE = { width: 600, height: 800 };
type Op = [number, ...unknown[]];
const read = (ops: Op[]) => readGraphics({ fnArray: ops.map((o) => o[0]), argsArray: ops.map((o) => o.slice(1)) }, OPS, BASE, PAGE);
const M = 0, L = 1, C = 2, Z = 4;
const path = (paint: number, data: number[], minMax?: number[]): Op => [OPS.constructPath, paint, [new Float32Array(data)], minMax ? new Float32Array(minMax) : undefined];
const rectPath = (x: number, y: number, w: number, hgt: number) => [M, x, y, L, x + w, y, L, x + w, y + hgt, L, x, y + hgt, Z];
const image = (id: string, w: number, hgt: number, x: number, y: number): Op[] => [[OPS.save], [OPS.transform, w, 0, 0, hgt, x, y], [OPS.paintImageXObject, id, 10, 10], [OPS.restore]];

describe("page graphics from the operator list (spec f14-pdf-to-office.md §3 step 1)", () => {
  it("places an upright picture by the matrix in force, in display space (AC-1908)", () => {
    const got = read([[OPS.save], [OPS.transform, 0.5, 0, 0, 0.5, 0, 0], ...image("img_p0_1", 200, 100, 144, 1000), [OPS.restore]]);
    expect(got.placements).toEqual([{ box: { x0: 72, x1: 172, y0: 250, y1: 300 }, id: "img_p0_1", inline: undefined }]);
    expect(got.drawn).toBe(false);
    expect(got.unplaced.size).toBe(0);
  });

  it("places a picture inside a form by the form's matrix (AC-1908)", () => {
    const got = read([[OPS.paintFormXObjectBegin, [1, 0, 0, 1, 100, 0], [0, 0, 600, 800]], ...image("a", 50, 50, 0, 700), [OPS.paintFormXObjectEnd], ...image("b", 50, 50, 0, 700)]);
    expect(got.placements.map((p) => [p.id, p.box.x0])).toEqual([["a", 100], ["b", 0]]);
  });

  it("leaves a turned, mirrored, clipped or tiny picture to the backdrop (AC-1908)", () => {
    const turned = read([[OPS.save], [OPS.transform, 0, 100, -100, 0, 300, 300], [OPS.paintImageXObject, "t", 1, 1], [OPS.restore]]);
    expect([turned.placements.length, turned.drawn, [...turned.unplaced]]).toEqual([0, true, ["t"]]);
    const mirrored = read([[OPS.save], [OPS.transform, -100, 0, 0, 100, 300, 300], [OPS.paintImageXObject, "m", 1, 1], [OPS.restore]]);
    expect([mirrored.placements.length, [...mirrored.unplaced]]).toEqual([0, ["m"]]);
    const clipped = read([[OPS.save], [OPS.clip], path(OPS.endPath, rectPath(100, 100, 50, 50), [100, 100, 150, 150]), ...image("c", 200, 200, 50, 50), [OPS.restore], ...image("free", 200, 200, 50, 50)]);
    // One painting of "c" is cut by a clip: it stays in the backdrop; the picture painted after the clip ended is placed.
    expect(clipped.placements.map((p) => p.id)).toEqual(["free"]);
    expect([...clipped.unplaced]).toEqual(["c"]);
    expect(read(image("dot", 2, 2, 10, 10)).placements).toHaveLength(0);
    // A picture painted whole in one place and cut in another is placed nowhere.
    const both = read([...image("x", 100, 100, 0, 0), [OPS.save], [OPS.transform, 0, 100, -100, 0, 300, 300], [OPS.paintImageXObject, "x", 1, 1], [OPS.restore]]);
    expect(both.placements).toHaveLength(0);
  });

  it("counts the shapes of a figure, and not the rules, boxes and pictures of a page of text (AC-1920)", () => {
    // A form: rules, a stroked box, a filled panel, a picture. Nothing a flowing page would lose but lines.
    const plain = read([[OPS.setLineWidth, 0.5], path(OPS.stroke, [M, 72, 700, L, 272, 700]), path(OPS.closeStroke, [M, 300, 700, L, 400, 700, L, 400, 640, L, 300, 640]), path(OPS.fill, rectPath(72, 500, 200, 40)), ...image("p", 100, 100, 72, 300)]);
    expect(plain.shapes).toBe(0);
    expect(plain.drawn).toBe(true);
    // A chart: a slanted line, a curve, a filled triangle.
    const chart = read([path(OPS.stroke, [M, 100, 100, L, 180, 160]), path(OPS.stroke, [M, 100, 100, C, 120, 180, 160, 180, 200, 100]), path(OPS.fill, [M, 300, 300, L, 340, 300, L, 320, 340, Z])]);
    expect(chart.shapes).toBe(3);
    expect(chart.rules).toHaveLength(0);
  });

  it("reads stroked lines and hairline fills as rules, and joins a border drawn piece by piece (AC-1907)", () => {
    const got = read([
      [OPS.setLineWidth, 0.5],
      path(OPS.stroke, [M, 72, 700, L, 172, 700]),
      path(OPS.stroke, [M, 172, 700, L, 272, 700]),
      path(OPS.stroke, [M, 72, 700, L, 72, 640]),
      // A filled rectangle 0.6 pt thick: a rule, as many writers draw them.
      path(OPS.fill, rectPath(72, 640, 200, 0.6)),
      // A stroked rectangle: four rules.
      path(OPS.closeStroke, [M, 300, 700, L, 400, 700, L, 400, 640, L, 300, 640]),
    ]);
    const horizontal = got.rules.filter((r) => r.y0 === r.y1).map((r) => [r.x0, r.x1, Math.round(r.y0 * 10) / 10]);
    const vertical = got.rules.filter((r) => r.x0 === r.x1).map((r) => [r.x0, r.y0, r.y1]);
    expect(horizontal).toEqual([[72, 272, 100], [300, 400, 100], [72, 272, 159.7], [300, 400, 160]]);
    expect(vertical).toEqual([[72, 100, 160], [300, 100, 160], [400, 100, 160]]);
    expect(got.drawn).toBe(true);
  });

  it("does not call curves, thick strokes, slanted or short lines rules", () => {
    const got = read([
      [OPS.setLineWidth, 0.5],
      path(OPS.stroke, [M, 72, 700, C, 80, 720, 100, 720, 172, 700]),
      path(OPS.stroke, [M, 72, 600, L, 172, 500]),
      path(OPS.stroke, [M, 72, 400, L, 75, 400]),
      [OPS.setLineWidth, 8],
      path(OPS.stroke, [M, 72, 300, L, 272, 300]),
    ]);
    expect(got.rules).toEqual([]);
    expect(got.drawn).toBe(true);
  });

  it("does not count white paper as a drawing, but counts anything else painted (AC-1905)", () => {
    const paper: Op[] = [[OPS.setFillRGBColor, "#ffffff"], path(OPS.fill, rectPath(0, 0, 600, 800))];
    expect(read(paper).drawn).toBe(false);
    expect(read([[OPS.setFillRGBColor, "#ffeecc"], path(OPS.fill, rectPath(0, 0, 600, 800))]).drawn).toBe(true);
    expect(read([...paper, [OPS.setFillRGBColor, "#ffffff"], path(OPS.fill, rectPath(100, 100, 50, 50))]).drawn).toBe(true);
    expect(read([[OPS.shadingFill, "sh1"]]).drawn).toBe(true);
    expect(read([[OPS.paintImageMaskXObject, { data: "m" }]]).drawn).toBe(true);
    // A path that only clips paints nothing.
    expect(read([[OPS.clip], path(OPS.endPath, rectPath(10, 10, 50, 50), [10, 10, 60, 60])]).drawn).toBe(false);
  });

  it("joins rules on one line that touch, and keeps apart those that do not (AC-1907)", () => {
    expect(mergeRules([h(100, 72, 150), h(100.4, 150, 300), h(100, 320, 400), h(130, 72, 150), v(72, 100, 130), v(72.3, 130, 160)])).toEqual([
      { x0: 72, x1: 300, y0: 100.2, y1: 100.2 },
      h(100, 320, 400),
      h(130, 72, 150),
      { x0: 72.15, x1: 72.15, y0: 100, y1: 160 },
    ]);
  });

  it("reads web, mail and phone links in display space and nothing else (AC-1936)", () => {
    const got = readLinks(
      [
        { subtype: "Link", url: "https://example.org/a", rect: [72, 690, 172, 702] },
        { subtype: "Link", url: "mailto:hello@example.org", unsafeUrl: "mailto:hello@example.org", rect: [72, 600, 172, 612] },
        // What the file wrote and pdf.js did not accept as an address (`unsafeUrl` alone) is no link, whatever it looks like.
        { subtype: "Link", unsafeUrl: "https://example.org/unchecked", rect: [72, 560, 172, 572] },
        { subtype: "Link", url: "https://", unsafeUrl: "https://", rect: [72, 540, 172, 552] },
        { subtype: "Link", url: "javascript:alert(1)", rect: [72, 500, 172, 512] },
        { subtype: "Link", url: "file:///etc/passwd", rect: [72, 500, 172, 512] },
        { subtype: "Link", rect: [72, 400, 172, 412] },
        { subtype: "Widget", url: "https://example.org/b", rect: [72, 300, 172, 312] },
      ],
      BASE,
    );
    expect(got).toEqual([
      { url: "https://example.org/a", box: { x0: 72, x1: 172, y0: 98, y1: 110 } },
      { url: "mailto:hello@example.org", box: { x0: 72, x1: 172, y0: 188, y1: 200 } },
    ]);
  });
});
