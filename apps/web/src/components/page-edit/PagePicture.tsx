"use client";
import { useEffect, useRef } from "react";
import { renderSize } from "@/components/tool-flow/preview-fit";
import type { FlowApi } from "@/components/tool-flow/types";

/**
 * One page of a loaded file as a picture that fills its parent's width (the parent sets the width,
 * the page's own shape sets the height). Drawn once at `draw` CSS px on its longer side and scaled
 * by the layout; drawn again when the page or `draw` changes. `show` false draws nothing (a closed dialog).
 */
export function PagePicture({ api, fileId, index, size, draw, show = true }: { api: FlowApi | null; fileId: string | undefined; index: number; size: { width: number; height: number }; draw: number; show?: boolean }) {
  const host = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!show || !fileId || !api) return;
    host.current?.replaceChildren();
    return api.renderPage(fileId, index, renderSize(draw, window.devicePixelRatio), (canvas) => {
      canvas.className = "block h-full w-full";
      host.current?.replaceChildren(canvas);
    });
  }, [show, fileId, index, api, draw]);
  return <span ref={host} aria-hidden="true" className="block w-full" style={{ aspectRatio: `${size.width} / ${size.height}` }} />;
}
