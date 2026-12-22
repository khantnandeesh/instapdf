/**
 * The two themes (spec U8, docs/design/berrypdf.md "Dark mode"). Dark is the default for everyone,
 * whatever the OS says; light is a stored choice. The colours themselves are tokens.css.
 */

/** localStorage: holds "light" while the reader has chosen light; absent means the default (dark). */
export const THEME_KEY = "berrypdf:theme";

/**
 * The page ground of each theme, for the places CSS cannot reach: the browser's own bar
 * (`theme-color`) and the web app manifest. Kept equal to --mp-grid-ground by theme-tokens.test.ts.
 */
export const THEME_GROUND = { dark: "#161113", light: "#fffdfb" } as const;

/**
 * The inline <head> script (ThemeScript). Before first paint it puts a stored light choice on
 * <html data-theme>; after that it owns the switch: any click on `[data-theme-switch]` flips the
 * theme, stores it, and keeps the switch's `aria-pressed` and the browser bar's colour in step.
 * One delegated listener, so the switch is plain server HTML and no bundle carries theme code.
 * It reads the stored choice again when another tab changes it (`storage`) and when a page comes
 * back from the browser's back-forward cache (`pageshow`), so no open page keeps the other theme.
 * Only a change of this key (or a clear of everything) is read: where the browser can read but not
 * write (storage full), another tab's unrelated write must not undo the choice made in this visit.
 * With storage blocked the read throws and the visit's own choice stands.
 *
 * The browser bar: the page's own `theme-color` meta is the dark ground and is never touched (React
 * owns it, and would add a second one beside a changed one). In light the script puts its own meta
 * first in <head>, and the first one in the tree is the one a browser reads; in dark it takes it out.
 */
export const themeScript = `(function(){var d=document,h=d.documentElement,k=${JSON.stringify(THEME_KEY)},l=0,m=d.createElement("meta");m.name="theme-color";m.content="${THEME_GROUND.light}";function s(){var b=d.querySelector("[data-theme-switch]");h.dataset.theme=l?"light":"dark";l?d.head.prepend(m):m.remove();b&&b.setAttribute("aria-pressed",!!l)}function r(){try{l=localStorage.getItem(k)=="light"}catch(e){}s()}r();d.addEventListener("DOMContentLoaded",s);addEventListener("storage",function(e){e.key&&e.key!=k||r()});addEventListener("pageshow",r);d.addEventListener("click",function(e){var t=e.target;if(t.closest&&t.closest("[data-theme-switch]")){l=!l;try{l?localStorage.setItem(k,"light"):localStorage.removeItem(k)}catch(e){}s()}})})()`;
