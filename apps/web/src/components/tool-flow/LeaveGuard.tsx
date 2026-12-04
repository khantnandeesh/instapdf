"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { inOwnDocument } from "@/lib/jobs/own-document";
import { leavingHref } from "@/lib/perf/nav-links";
import { startNavProgress } from "@/lib/perf/nav-progress";
import { siteCopy } from "../site/copy";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { useLeaveGuard } from "./useLeaveGuard";

/**
 * While `active` (the tool holds the user's files), asks before leaving:
 * the browser's own prompt on reload/close (beforeunload), and a "Leave this
 * tool?" dialog for in-app link clicks, which client-side navigation would
 * otherwise do silently (spec F2 H-11 item 1). The click listener runs in the
 * capture phase so it fires before next/link and the tool menu.
 */
export function LeaveGuard({ active }: { active: boolean }) {
  const release = useLeaveGuard(active);
  const router = useRouter();
  const [pending, setPending] = useState<URL | null>(null);
  const stay = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!active) return;
    const onClick = (e: MouseEvent) => {
      const url = leavingHref(e, new URL(window.location.href));
      if (!url) return;
      e.preventDefault();
      e.stopPropagation();
      setPending(url);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [active]);

  const leave = () => {
    const url = pending;
    setPending(null);
    if (!url) return;
    const href = url.pathname + url.search + url.hash;
    if (inOwnDocument()) {
      // From a server tool's page this is a full load: the next page must not inherit its upload
      // policy. The visitor has just said Leave, so the browser's own prompt is not shown as well.
      release();
      location.assign(href);
    } else {
      startNavProgress();
      router.push(href);
    }
  };

  return (
    <Dialog
      open={!!pending}
      onClose={() => setPending(null)}
      title={siteCopy.leaveTitle}
      description={siteCopy.leaveBody}
      initialFocusRef={stay}
      fallbackFocus={() => document.getElementById("main")}
      footer={
        <>
          <Button ref={stay} variant="ghost" onClick={() => setPending(null)}>
            {siteCopy.leaveStay}
          </Button>
          <Button variant="primary" onClick={leave}>
            {siteCopy.leaveGo}
          </Button>
        </>
      }
    />
  );
}
