import { describe, expect, it, vi } from "vitest";
import type { LoadedFile } from "@/components/tool-flow/types";
import { autoStart } from "./auto-start";

const file = (id: string, status: LoadedFile["status"]): LoadedFile => ({ id, name: `${id}.docx`, size: 1, source: new Blob(["x"]), status, pageCount: 0, pages: status === "ready" ? [] : null, wasEncrypted: false, denied: [] });

function setup(canRun: () => true | string = () => true) {
  const submit = vi.fn();
  return { submit, ...autoStart(submit, canRun) };
}

describe("autoStart (F14 §1, key checks M5): a tool with no options starts on the file", () => {
  it("an accepted file starts one run, once it is ready and not before", () => {
    const a = setup();
    a.onFilesAdded([file("f1", "loading")]);
    a.onFilesChange([file("f1", "loading")]);
    expect(a.submit).not.toHaveBeenCalled();
    a.onFilesChange([file("f1", "ready")]);
    expect(a.submit).toHaveBeenCalledTimes(1);
  });

  it("the same file never starts a second run: not when the list is told again after Cancel, a failure or Back to editing", () => {
    const a = setup();
    a.onFilesAdded([file("f1", "loading")]);
    a.onFilesChange([file("f1", "ready")]);
    a.onFilesChange([file("f1", "ready")]);
    a.onFilesChange([{ ...file("f1", "ready") }]);
    expect(a.submit).toHaveBeenCalledTimes(1);
  });

  it("nothing starts without an accepted file: a refused file is never added, and Start over empties the list", () => {
    const a = setup();
    a.onFilesChange([]);
    a.onFilesChange([file("old", "ready")]);
    expect(a.submit).not.toHaveBeenCalled();
    // A file that was accepted and then removed before it was ready starts nothing either, then or later.
    a.onFilesAdded([file("f1", "loading")]);
    a.onFilesChange([]);
    a.onFilesChange([file("old", "ready")]);
    expect(a.submit).not.toHaveBeenCalled();
  });

  it("a pause is respected: the file is not started, and not later behind the visitor's back", () => {
    let paused: true | string = "Server tools are paused";
    const a = setup(() => paused);
    a.onFilesAdded([file("f1", "loading")]);
    a.onFilesChange([file("f1", "ready")]);
    expect(a.submit).not.toHaveBeenCalled();
    paused = true;
    a.onFilesChange([file("f1", "ready")]);
    expect(a.submit).not.toHaveBeenCalled();
  });

  it("a replacement is a new file and starts its own run", () => {
    const a = setup();
    a.onFilesAdded([file("f1", "loading")]);
    a.onFilesChange([file("f1", "ready")]);
    a.onFilesAdded([file("f2", "loading")]);
    a.onFilesChange([file("f2", "ready")]);
    expect(a.submit).toHaveBeenCalledTimes(2);
  });
});

describe("autoStart with a rule for which files start (f14-html-to-pdf §4.3): a tool with options starts on a file its dialog's filled button made", () => {
  const byTag = (canRun: () => true | string = () => true) => {
    const submit = vi.fn();
    return { submit, ...autoStart(submit, canRun, (tag) => tag === true) };
  };

  it("a file handed over to run starts once it is ready; a picked, dropped or quietly added one waits for the button", () => {
    const a = byTag();
    a.onFilesAdded([file("f1", "loading")], true);
    a.onFilesChange([file("f1", "loading")]);
    expect(a.submit).not.toHaveBeenCalled();
    a.onFilesChange([file("f1", "ready")]);
    expect(a.submit).toHaveBeenCalledTimes(1);
    for (const tag of [undefined, false, "run", 1, {}]) {
      const quiet = byTag();
      quiet.onFilesAdded([file("f1", "loading")], tag);
      quiet.onFilesChange([file("f1", "ready")]);
      expect(quiet.submit, String(tag)).not.toHaveBeenCalled();
    }
  });

  it("a file added quietly after one that was to run takes its place: the earlier one no longer starts", () => {
    const a = byTag();
    a.onFilesAdded([file("f1", "loading")], true);
    a.onFilesAdded([file("f2", "loading")], undefined);
    a.onFilesChange([file("f1", "ready"), file("f2", "ready")]);
    expect(a.submit).not.toHaveBeenCalled();
  });

  it("when the tool cannot run (paused, or a setting that cannot be sent) the file stays and nothing starts, then or later", () => {
    let reason: true | string = "Margin from 0 to 50 mm";
    const a = byTag(() => reason);
    a.onFilesAdded([file("f1", "loading")], true);
    a.onFilesChange([file("f1", "ready")]);
    reason = true;
    a.onFilesChange([file("f1", "ready")]);
    expect(a.submit).not.toHaveBeenCalled();
  });
});
