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
 */
export const themeScript = `(function(){var d=document,h=d.documentElement,k=${JSON.stringify(THEME_KEY)},l=0;try{l=localStorage.getItem(k)=="light"}catch(e){}function s(){var b=d.querySelector("[data-theme-switch]"),m=d.querySelector('meta[name="theme-color"]');h.dataset.theme=l?"light":"dark";b&&b.setAttribute("aria-pressed",!!l);m&&(m.content=l?"${THEME_GROUND.light}":"${THEME_GROUND.dark}")}l&&(h.dataset.theme="light",d.addEventListener("DOMContentLoaded",s));d.addEventListener("click",function(e){var t=e.target;if(t.closest&&t.closest("[data-theme-switch]")){l=!l;try{l?localStorage.setItem(k,"light"):localStorage.removeItem(k)}catch(e){}s()}})})()`;
