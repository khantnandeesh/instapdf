/**
 * A list of languages to choose from, by BCP 47 tag (docs/specs/f14-html-to-pdf.md §4.1 "Language"):
 * each tag with its name from the visitor's own browser (`Intl.DisplayNames`, in `locale`, the page's
 * language), sorted by name with the first tag, the default, kept first. The names cost the page no copy
 * and no bytes; a browser without them shows the tag.
 */
export function languageChoices<T extends string>(tags: readonly T[], locale = "en"): { value: T; label: string }[] {
  let names: Intl.DisplayNames | undefined;
  try {
    // "standard": "English (United States)", where the default "dialect" style says "American English".
    names = new Intl.DisplayNames([locale], { type: "language", languageDisplay: "standard" });
  } catch {
    // An old browser: the tags themselves.
  }
  const [first, ...rest] = tags.map((value) => {
    let label: string | undefined;
    try {
      label = names?.of(value);
    } catch {}
    return { value, label: label || value };
  });
  return first ? [first, ...rest.sort((a, b) => a.label.localeCompare(b.label, locale))] : [];
}
