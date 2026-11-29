"use client";
import { useRemembered } from "@/components/page-select/hooks";
import { MoreOptions } from "@/components/page-select/MoreOptions";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";
import { PAGE_IMAGE_DPI, type PageImageDpi, type PageImageFormat, type PageImageOptions } from "@/lib/pdf/page-images";
import { flowTool, type FlowTool } from "@/tools/registry";
import { toImageCopy as c } from "./copy";
import { PickPagesFlow } from "./PickPagesFlow";

const parent = flowTool("pdf-to-jpg");

type Remembered = PageImageOptions;
const defaults: Remembered = { format: "jpg", dpi: 150, grey: false, singleTiff: false };
const FORMATS: { value: PageImageFormat; label: string }[] = [
  { value: "jpg", label: "JPG" },
  { value: "png", label: "PNG" },
  { value: "tiff", label: "TIFF" },
];
const SIZES = PAGE_IMAGE_DPI.map((dpi) => ({ value: String(dpi), label: c.sizes[dpi].label, title: c.sizes[dpi].title }));
const SIZE_LIST = PAGE_IMAGE_DPI.map((dpi) => ({ value: String(dpi), label: c.sizes[dpi].full }));
const check = (s: Record<string, unknown>): Partial<Remembered> => ({
  ...(FORMATS.some((f) => f.value === s.format) ? { format: s.format as PageImageFormat } : {}),
  ...(PAGE_IMAGE_DPI.includes(s.dpi as PageImageDpi) ? { dpi: s.dpi as PageImageDpi } : {}),
  ...(typeof s.grey === "boolean" ? { grey: s.grey } : {}),
  ...(typeof s.singleTiff === "boolean" ? { singleTiff: s.singleTiff } : {}),
});

/** A variant page remembers everything but the format, so it always opens on its own format. */
const checkVariant = (s: Record<string, unknown>): Partial<Remembered> => {
  const kept = check(s);
  delete kept.format;
  return kept;
};

/**
 * PDF to image (spec F12 §2): the picked pages, or all of them, as JPG, PNG or TIFF. A variant page
 * (src/tools/variants.ts: PDF to PNG, PDF to TIFF) passes its own tool and starting format.
 */
export function PdfToImageTool({ tool = parent, format = "jpg" }: { tool?: FlowTool; format?: PageImageFormat } = {}) {
  const [opts, setOpts, optsLive] = useRemembered(tool.slug, { ...defaults, format }, tool === parent ? check : checkVariant);
  const changed = (opts.grey ? 1 : 0) + (opts.format === "tiff" && opts.singleTiff ? 1 : 0);
  return (
    <PickPagesFlow
      tool={tool}
      verb="converted"
      gridHint={c.gridHint}
      primaryLabel={c.primary}
      warm={() => void import("@/lib/pdf/page-images")}
      run={async (sources, signal, onProgress) => (await import("@/lib/pdf/page-images")).pagesToImages(sources, optsLive.current, signal, onProgress)}
      renderMore={(ctx) => (
        <MoreOptions
          changed={changed}
          disabled={ctx.disabled}
          content={{
            toggles: [
              { id: "grey", label: c.grey, value: opts.grey, onChange: (grey) => setOpts({ grey }) },
              ...(opts.format === "tiff" ? [{ id: "single-tiff", label: c.singleTiff, value: opts.singleTiff, onChange: (singleTiff: boolean) => setOpts({ singleTiff }) }] : []),
            ],
          }}
        />
      )}
      renderOptions={() => (
        <div className="flex min-w-0 items-center gap-3 max-[800px]:flex-1 max-[800px]:flex-wrap">
          <SegmentedControl look="tabs" label={c.format} value={opts.format} options={FORMATS} onChange={(format) => setOpts({ format })} className="shrink-0" />
          {/* Four tabs need a row of their own, which the bar gives below 800 px. Beside the other controls
              (the bar from 800 px, the top row) the same choice is a list, so nothing is ever drawn over it
              (key checks F12 G-3, G-7). */}
          <SegmentedControl look="tabs" label={c.size} value={String(opts.dpi)} options={SIZES} onChange={(v) => setOpts({ dpi: Number(v) as PageImageDpi })} className="shrink-0 min-[800px]:hidden" />
          <div className="w-[176px] shrink-0 max-[800px]:hidden">
            <Select id="p2i-size" label={c.size} hideLabel value={String(opts.dpi)} options={SIZE_LIST} onChange={(v) => setOpts({ dpi: Number(v) as PageImageDpi })} />
          </div>
        </div>
      )}
    />
  );
}
