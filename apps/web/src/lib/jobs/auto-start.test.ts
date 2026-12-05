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
