import { describe, expect, it } from "vitest";
import { copy } from "../../tool-flow/copy";
import { windowCopy } from "./copy";

describe("the provider window's privacy line (F14 key checks G-7)", () => {
  it("for a server tool it is the tool page's own privacy line, and never says the file stays in the browser", () => {
    const line = windowCopy.windowPrivacyServer("google");
    expect(line).toBe("Uploaded securely, deleted after 2 hours. We never see your Google Drive sign‑in.");
    expect(line.startsWith(copy.privacyIntroServer)).toBe(true);
    expect(line).not.toMatch(/straight to|never see them/);
  });
  it("saving a server tool's result makes no claim that we never saw the file", () => {
    expect(windowCopy.savingPrivacy("google", true)).toBe("Goes from this browser straight to your Drive.");
    expect(windowCopy.savingPrivacy("google")).toMatch(/We never see it\.$/);
  });
  it("for a browser tool it is unchanged", () => {
    expect(windowCopy.windowPrivacy("google")).toBe("Files go from Google Drive straight to this browser. We never see them or your sign‑in.");
  });
});
