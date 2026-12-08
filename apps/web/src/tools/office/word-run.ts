/**
 * PDF to Word's code beyond the page, as one lazy part: the converter and the scan check are fetched
 * together when a file is picked (a second part would be one more entry in every page's chunk table).
 */
export { pdfsToWord, warmWord } from "@/lib/office/word";
export { looksScanned } from "@/lib/office/scan";
