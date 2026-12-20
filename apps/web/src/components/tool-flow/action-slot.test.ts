import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProgressPill, shortError, SlotError } from "./ActionSlot";
import { copy } from "./copy";
import { PrivacyNote, privacyText } from "./notes";
import { ordinal, slotCopy } from "./slot-copy";

const pill = (state: Parameters<typeof ProgressPill>[0]["state"], cancel = true) =>
  renderToStaticMarkup(createElement(ProgressPill, { state, action: "Delete pages", onCancel: cancel ? () => {} : undefined }));

describe("ProgressPill (F25 §6)", () => {
  it("is a group named after the action, holding a determinate progressbar while working", () => {
    const html = pill({ phase: "work", fraction: 0.42, verb: "Deleting" });
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Delete pages progress"');
    expect(html).toContain('data-progress="work"');
    expect(html).toContain("Deleting… 42%");
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="42"');
    expect(html).toContain('aria-valuemin="0"');
    expect(html).toContain('data-testid="cancel"');
    expect(html).toContain('data-testid="pill-spinner"');
  });

  it("sweeps without a fraction and leaves the value out", () => {
    const html = pill({ phase: "work", verb: "Compressing" });
    expect(html).toContain("Compressing…");
    expect(html).toContain("mp-bar--sweep");
    expect(html).not.toContain("aria-valuenow");
  });

  it("uploading: a percentage and Keep this tab open", () => {
    const html = pill({ phase: "upload", fraction: 0.6, verb: "Compressing" });
    expect(html).toContain('data-progress="upload"');
    expect(html).toContain("Uploading… 60%");
    expect(html).toContain("Keep this tab open.");
  });

  it("queue: the position in place of the spinner, an ETA line and a value text", () => {
    const html = pill({ phase: "queue", position: 25, etaSeconds: 120, verb: "Compressing" });
    expect(html).toContain('data-testid="queue-position"');
    expect(html).toContain("#25");
    expect(html).toContain("in line");
    expect(html).toContain("About 2 min. Keep this tab open.");
    expect(html).toContain('aria-valuetext="25th in line, about 2 minutes"');
    expect(html).not.toContain('data-testid="pill-spinner"');
  });

  it("G-5: the server's estimate is shown as it is: seconds under a minute, whole minutes from there, nothing when there is none", () => {
    const first = pill({ phase: "queue", position: 1, etaSeconds: 20, verb: "Converting" });
    expect(first).toContain("About 20 sec. Keep this tab open.");
    expect(first).toContain('aria-valuetext="1st in line, about 20 seconds"');
    expect(first).not.toContain(" min");
    expect(pill({ phase: "queue", position: 3, etaSeconds: 59, verb: "Converting" })).toContain("About 59 sec.");
    const minute = pill({ phase: "queue", position: 3, etaSeconds: 60, verb: "Converting" });
    expect(minute).toContain("About 1 min. Keep this tab open.");
    expect(minute).toContain('aria-valuetext="3rd in line, about 1 minute"');
    expect(pill({ phase: "queue", position: 9, etaSeconds: 100, verb: "Converting" })).toContain("About 2 min.");
    expect(slotCopy.queueText(2, 1)).toBe("2nd in line, about 1 second");
    // Rounded once, then worded: never "60 sec", and the two wordings always agree.
    expect(slotCopy.queueEta(59.6)).toBe("About 1 min. Keep this tab open.");
    // A slot too narrow for the whole line shows the estimate alone (layout.css reads `data-short`); with no estimate the line is short already.
    expect(first).toContain('data-short="About 20 sec."');
    expect(minute).toContain('data-short="About 1 min."');
    expect(slotCopy.eta(59.6)).toBe("About 1 min.");
    expect(pill({ phase: "upload", fraction: 0.6, verb: "Converting" })).not.toContain("data-short");
    expect(pill({ phase: "queue", position: 1, verb: "Converting" })).not.toContain("data-short");
    expect(slotCopy.queueText(2, 59.6)).toBe("2nd in line, about 1 minute");
    for (const etaSeconds of [undefined, 0, 0.4]) {
      const none = pill({ phase: "queue", position: 1, etaSeconds, verb: "Converting" });
      expect(none).not.toContain("About");
      expect(none).toContain("Keep this tab open.");
      expect(none).toContain('aria-valuetext="1st in line"');
    }
  });

  it("done: the tick, no Cancel, no progressbar", () => {
    const html = pill({ phase: "done", verb: "Deleting" });
    expect(html).toContain('data-progress="done"');
    expect(html).toContain("Done");
    expect(html).not.toContain('data-testid="cancel"');
    expect(html).not.toContain('role="progressbar"');
  });
});

describe("the slot's error", () => {
  it("keeps a short first sentence, else the generic line", () => {
    expect(shortError("This PDF is damaged. Repair it, then try again.")).toBe("This PDF is damaged.");
    expect(shortError("Something long went wrong while making the file you asked for.")).toBe(slotCopy.errorShort);
  });
  it("G-6: where the same file would fail again, the main button is the label given (Replace file), not Try again", () => {
    const html = renderToStaticMarkup(createElement(SlotError, { line: slotCopy.errorShort, onRetry: () => {}, retryLabel: copy.replaceFile }));
    expect(html).toContain("Replace file");
    expect(html).not.toContain("Try again");
  });
  it("shows Try again and, when given, the fixing tool", () => {
    const html = renderToStaticMarkup(createElement(SlotError, { line: "This PDF is damaged.", onRetry: () => {}, fix: { label: "Repair", onClick: () => {} } }));
    expect(html).toContain('data-testid="process-error"');
    expect(html).toContain("Try again");
    expect(html).toContain('data-testid="process-fix"');
  });
});

describe("copy", () => {
  it("ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th"]);
  });
  it("names the result by what it is: a ZIP, an image, text, a Word file, else a PDF", () => {
    const titles = ["application/zip", "image/png", "text/plain", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/pdf"].map(slotCopy.resultTitle);
    expect(titles).toEqual(["Your files are ready", "Your image is ready", "Your text is ready", "Your Word file is ready", "Your PDF is ready"]);
  });
  it("AC-603: the privacy line is honest per runtime", () => {
    expect(privacyText("client", "intro")).toBe("Your files stay on this device.");
    expect(privacyText("server", "intro")).toBe("Uploaded securely, deleted after 2 hours.");
    expect(privacyText("server", "result")).toBe("Deleted from our server in 2 hours.");
    expect(renderToStaticMarkup(createElement(PrivacyNote, { runtime: "server", context: "intro" }))).toContain("Uploaded securely, deleted after 2 hours.");
  });
});
