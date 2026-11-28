/**
 * Inline <head> script: a file picker that works before the page's code has arrived. On a slow
 * connection the picker card paints seconds before the code that handles it; until FilePicker mounts
 * (lib/perf/early-intake.ts markIntakeReady), this
 * - opens the picker's file input on a click of its button ([data-ip-pick] in [data-ip-picker]),
 * - keeps the files chosen there, or dropped anywhere on a page that has a picker, on
 *   `window.__ipEarly`, and stops the browser from opening a dropped file in place of the page,
 * - sets `<html data-ip-waking>`, which gives the button its busy look (Button `wake`) until the tool
 *   takes the files (takeEarlyFiles). It never reads or sends the files: the tool does, as always.
 * stopImmediatePropagation keeps React (which may be hydrating already) from handling the same event twice.
 */
const SCRIPT = `(function(){var w=window,d=document;function on(){return!w.__ipReady}function keep(f){if(!f||!f.length)return;w.__ipEarly={files:Array.prototype.slice.call(f)};d.documentElement.setAttribute("data-ip-waking","")}function pick(){return d.querySelector("[data-ip-pick]:not(:disabled)")}d.addEventListener("click",function(e){if(!on())return;var t=e.target,b=t&&t.closest&&t.closest("[data-ip-pick]");if(!b||b.disabled)return;var i=b.closest("[data-ip-picker]");i=i&&i.querySelector("input[type=file]");if(!i)return;e.preventDefault();e.stopImmediatePropagation();i.click()},true);d.addEventListener("change",function(e){var i=e.target;if(!on()||!i||i.type!=="file"||!i.closest("[data-ip-picker]"))return;e.stopImmediatePropagation();keep(i.files);i.value=""},true);w.addEventListener("dragover",function(e){if(on()&&pick())e.preventDefault()});w.addEventListener("drop",function(e){if(!on()||!pick())return;e.preventDefault();keep(e.dataTransfer&&e.dataTransfer.files)})})()`;

export function EarlyIntakeScript() {
  return <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />;
}
