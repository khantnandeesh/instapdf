import { describe, expect, it } from "vitest";
import { typedMm } from "./OptionFields";

describe("typedMm: what a millimetre field takes of the text typed", () => {
  it("whole millimetres: digits only, written as the number they are, up to the field's length", () => {
    expect(typedMm("7", 2, true)).toBe("7");
    expect(typedMm("07", 2, true)).toBe("7");
    expect(typedMm("00", 2, true)).toBe("0");
    expect(typedMm("50", 2, true)).toBe("50");
    // An emptied field is taken (the tool marks it as not a length yet).
    expect(typedMm("", 2, true)).toBe("");
    for (const refused of ["7.5", "7,5", "-7", "1e", " 7", "7mm", "123"]) expect(typedMm(refused, 2, true), refused).toBeNull();
  });
  it("decimals: digits, points and commas as typed, up to the field's length", () => {
    expect(typedMm("210", 7)).toBe("210");
    expect(typedMm("148.5", 7)).toBe("148.5");
    expect(typedMm("148,5", 7)).toBe("148,5");
    // Kept as typed, not rewritten: a number half typed is still being typed.
    expect(typedMm("05", 7)).toBe("05");
    expect(typedMm("1.", 7)).toBe("1.");
    expect(typedMm("", 7)).toBe("");
    for (const refused of ["-5", "1e3", "12 ", "12mm", "1234.567"]) expect(typedMm(refused, 7), refused).toBeNull();
  });
});
