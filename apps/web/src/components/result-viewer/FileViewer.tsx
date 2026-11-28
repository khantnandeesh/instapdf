"use client";
import "./file-viewer.css";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { openPdf, readPageSizes, type PageSize } from "@/lib/pdf/pdfjs";
import { startRender, type RenderHandle } from "@/lib/pdf/thumbnails";
import { formatCount } from "@/lib/format-count";
import { IconButton } from "../ui/IconButton";
import { FilesIcon, MinusIcon, PlusIcon } from "../ui/icons";

/** A file to look at: a result, or one entry of a result's ZIP. */
export type ViewFile = { blob: Blob; name: string; type: string };
export type ViewKind = "pdf" | "image" | "text" | "other";
export const viewKind = (type: string): ViewKind => (type === "application/pdf" ? "pdf" : type.startsWith("image/") ? "image" : type.startsWith("text/") ? "text" : "other");

const copy = {
  region: (name: string) => `Preview of ${name}`,
  page: (n: number, name: string) => `Page ${formatCount(n)} of ${name}`,
  pageOf: (n: number, total: number) => `${formatCount(n)} / ${formatCount(total)}`,
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  textStart: "Start of the text",
  textCut: "The preview ends here. The file holds the rest.",
  image: (name: string) => `Preview of ${name}`,
};

/** Air around the pages (file-viewer.css). */
const PAD = 12;
/** Each zoom step; the widest a page gets is the box (nothing ever scrolls sideways). */
const STEP = 1.25;
/** Pages drawn at once at most: the ones near the screen. */
const KEEP = 10;
/** A text preview reads this much of the file. */
const TEXT_BYTES = 300_000;

/**
 * The shared file viewer of the result screen. A PDF is its pages one under the other, drawn sharp as they
 * come near (pdf.js), starting with the first page whole; text is a sheet of paper; a picture is itself.
 * `mode="scroll"` scrolls inside its box (the result stage from 1024 px, the full-screen view);
 * `mode="fit"` shows the start only, fitted whole (phones, where the page is the one scroller).
 */
export function FileViewer({ file, mode, poster, fallbackText, controls }: { file: ViewFile; mode: "scroll" | "fit"; /** A picture to show when the file itself cannot be drawn (a TIFF). */ poster?: Blob; fallbackText?: string; /** Extra controls in the bar (the file switcher). */ controls?: ReactNode }) {
  const kind = viewKind(file.type);
  if (kind === "pdf") return <PdfView key={mode} file={file} mode={mode} controls={controls} />;
  if (kind === "text") return <TextView file={file} mode={mode} controls={controls} />;
  if (kind === "image" || poster) return <ImageView file={kind === "image" ? file : { ...file, blob: poster! }} poster={poster} controls={controls} />;
  if (fallbackText !== undefined) return <Sheet text={fallbackText} cut mode={mode} controls={controls} />;
  return <Plain controls={controls} />;
}

function Bar({ children }: { children: ReactNode }) {
  return (
    <div className="ip-viewer__bar" data-testid="viewer-bar">
      {children}
    </div>
  );
}

function Plain({ controls }: { controls?: ReactNode }) {
  return (
    <div className="ip-viewer ip-viewer--fit">
      <FilesIcon size={64} className="text-brand-strong" />
      {controls && <Bar>{controls}</Bar>}
    </div>
  );
}

function useUrl(blob: Blob): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

function ImageView({ file, poster, controls }: { file: ViewFile; poster?: Blob; controls?: ReactNode }) {
  const [broken, setBroken] = useState<Blob | null>(null);
  const blob = broken === file.blob && poster ? poster : file.blob;
  const url = useUrl(blob);
  if (broken === file.blob && !poster) return <Plain controls={controls} />;
  return (
    <div className="ip-viewer ip-viewer--fit">
      {url && (
        // eslint-disable-next-line @next/next/no-img-element -- a blob: URL of the result, drawn as is
        <img src={url} alt={copy.image(file.name)} className="ip-fade-in shadow-paper outline outline-1 outline-sand" data-testid="result-preview" onError={() => setBroken(file.blob)} />
      )}
      {controls && <Bar>{controls}</Bar>}
    </div>
  );
}

function Sheet({ text, cut, mode, controls }: { text: string; cut: boolean; mode: "scroll" | "fit"; controls?: ReactNode }) {
  const scroll = mode === "scroll";
  return (
    <div className={scroll ? "ip-viewer" : "ip-viewer ip-viewer--fit"}>
      <div className={scroll ? "ip-viewer__scroll ip-scroll" : "ip-viewer__still"} data-ip-scroll={scroll ? "pages" : undefined} tabIndex={scroll ? 0 : undefined} role={scroll ? "region" : undefined} aria-label={scroll ? copy.textStart : undefined}>
        <pre className="ip-viewer__text ip-fade-in shadow-paper outline outline-1 outline-sand" data-cut={!scroll || undefined} aria-label={scroll ? undefined : copy.textStart} data-testid="result-preview">
          {text}
          {scroll && cut && <span className="ip-viewer__more">{`\n\n${copy.textCut}`}</span>}
        </pre>
      </div>
      {controls && <Bar>{controls}</Bar>}
    </div>
  );
}

function TextView({ file, mode, controls }: { file: ViewFile; mode: "scroll" | "fit"; controls?: ReactNode }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setText(null);
    file.blob
      .slice(0, TEXT_BYTES)
      .text()
      .then(
        (t) => alive && setText(t),
        () => alive && setText(""),
      );
    return () => {
      alive = false;
    };
  }, [file.blob]);
  if (text === null) return <div className="ip-viewer ip-viewer--fit">{controls && <Bar>{controls}</Bar>}</div>;
  return <Sheet text={text} cut={file.blob.size > TEXT_BYTES} mode={mode} controls={controls} />;
}

type Opened = { doc: PDFDocumentProxy; sizes: PageSize[] };

function PdfView({ file, mode, controls }: { file: ViewFile; mode: "scroll" | "fit"; controls?: ReactNode }) {
  const scroll = mode === "scroll";
  const box = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<Opened | null>(null);
  const [failed, setFailed] = useState(false);
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(0);
  const [at, setAt] = useState(0);

  useEffect(() => {
    let alive = true;
    let destroy: (() => void) | undefined;
    setPdf(null);
    setFailed(false);
    setZoom(0);
    setAt(0);
    (async () => {
      const r = await openPdf(new Uint8Array(await file.blob.arrayBuffer()));
      if (!r.ok) throw new Error("unreadable");
      destroy = () => void r.pdf.task.destroy();
      if (!alive) return destroy();
      const sizes = await readPageSizes(r.pdf.doc);
      if (alive) setPdf({ doc: r.pdf.doc, sizes });
    })().catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      destroy?.();
    };
  }, [file.blob]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setRoom((was) => (was && was.w === el.clientWidth && was.h === el.clientHeight ? was : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The first page whole in the box sets the scale; zooming in widens the pages up to the box.
  const layout = useMemo(() => {
    if (!pdf || !room || !room.w || !room.h) return null;
    const first = pdf.sizes[0];
    const widest = Math.max(...pdf.sizes.map((s) => s.width));
    const maxScale = (room.w - 2 * PAD) / widest;
    const fit = Math.min((room.w - 2 * PAD) / first.width, (room.h - 2 * PAD) / first.height, maxScale);
    const steps = fit >= maxScale * 0.98 ? 0 : Math.ceil(Math.log(maxScale / fit) / Math.log(STEP));
    const scale = Math.min(maxScale, fit * STEP ** Math.min(zoom, steps));
    return { scale, steps, percent: Math.round((scale / fit) * 100) };
  }, [pdf, room, zoom]);

  const shown = scroll ? (pdf?.sizes.length ?? 0) : Math.min(1, pdf?.sizes.length ?? 0);
  const scale = layout?.scale ?? 0;

  // Pages are drawn as they come near and dropped as they leave, sharp at the size shown.
  useEffect(() => {
    const root = box.current;
    if (!pdf || !root || !scale) return;
    const slots = [...root.querySelectorAll<HTMLElement>("[data-page]")];
    const running = new Map<number, RenderHandle>();
    const near = new Set<number>();
    const draw = (i: number) => {
      const slot = slots[i];
      const size = pdf.sizes[i];
      const want = Math.round(Math.max(size.width, size.height) * scale);
      if (running.has(i) || slot.dataset.drawn === String(want)) return;
      const handle = startRender(pdf.doc, i, want);
      running.set(i, handle);
      handle.promise.then(
        (canvas) => {
          running.delete(i);
          if (!near.has(i)) return;
          canvas.setAttribute("role", "img");
          canvas.setAttribute("aria-label", copy.page(i + 1, file.name));
          if (i === 0) canvas.dataset.testid = "result-preview";
          if (!slot.firstChild) canvas.className = "ip-fade-in";
          slot.replaceChildren(canvas);
          slot.dataset.drawn = String(want);
        },
        () => void running.delete(i),
      );
    };
    const drop = (i: number) => {
      running.get(i)?.cancel();
      running.delete(i);
      const far = slots.filter((s) => s.firstChild).length > KEEP;
      if (far) {
        slots[i].replaceChildren();
        delete slots[i].dataset.drawn;
      }
    };
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const i = Number((e.target as HTMLElement).dataset.page);
          if (e.isIntersecting) {
            near.add(i);
            draw(i);
          } else if (near.delete(i)) drop(i);
        }
      },
      { root: scroll ? root : null, rootMargin: "600px 0px" },
    );
    slots.forEach((s) => io.observe(s));
    return () => {
      io.disconnect();
      running.forEach((h) => h.cancel());
    };
  }, [pdf, scale, scroll, shown, file.name]);

  // The page the middle of the box is on.
  const onScroll = () => {
    const root = box.current;
    if (!root) return;
    const mid = root.scrollTop + root.clientHeight / 2;
    const slots = root.querySelectorAll<HTMLElement>("[data-page]");
    let now = 0;
    for (let i = 0; i < slots.length && slots[i].offsetTop <= mid; i++) now = i;
    setAt(now);
  };

  const pages = pdf?.sizes.length ?? 0;
  return (
    <div className={scroll ? "ip-viewer" : "ip-viewer ip-viewer--fit"}>
      <div
        ref={box}
        className={scroll ? "ip-viewer__scroll ip-scroll" : "ip-viewer__still"}
        data-ip-scroll={scroll ? "pages" : undefined}
        data-testid="viewer-pages"
        tabIndex={scroll ? 0 : undefined}
        role={scroll ? "region" : undefined}
        aria-label={scroll ? copy.region(file.name) : undefined}
        onScroll={scroll ? onScroll : undefined}
      >
        {failed ? (
          <FilesIcon size={64} className="m-auto text-brand-strong" />
        ) : (
          pdf &&
          layout &&
          pdf.sizes.slice(0, shown).map((s, i) => (
            <div key={i} data-page={i} className="ip-viewer__page shadow-paper outline outline-1 outline-sand" style={{ width: Math.floor(s.width * scale), height: Math.floor(s.height * scale) }} />
          ))
        )}
      </div>
      {(controls || (scroll && pages > 0)) && (
        <Bar>
          {controls}
          {scroll && pages > 0 && layout && (
            <>
              {layout.steps > 0 && (
                <span className="ip-viewer__group">
                  <IconButton size="sm" label={copy.zoomOut} icon={<MinusIcon size={16} />} disabled={zoom <= 0} onClick={() => setZoom((z) => Math.max(0, Math.min(z, layout.steps) - 1))} />
                  <span className="ip-viewer__num" data-testid="viewer-zoom">{`${layout.percent}%`}</span>
                  <IconButton size="sm" label={copy.zoomIn} icon={<PlusIcon size={16} />} disabled={zoom >= layout.steps} onClick={() => setZoom((z) => Math.min(layout.steps, z + 1))} />
                </span>
              )}
              <span className="ip-viewer__num" data-testid="viewer-page" aria-live="off">
                {copy.pageOf(at + 1, pages)}
              </span>
            </>
          )}
        </Bar>
      )}
    </div>
  );
}
