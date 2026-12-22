/**
 * Product facts quoted by the legal pages. Kept next to the code they describe so a
 * change here is a prompt to re-read /privacy, /terms and /cookies.
 */
import { RECENT_KEY, RECENT_STORED_MAX } from "@/lib/recent-tools";
import { THEME_KEY } from "@/lib/theme/theme";

export const legalFacts = {
  hosting: "Google Cloud",
  region: "us-central1 (Iowa, United States)",
  /** The country of `region`, as a sentence names it: where a web address's page is loaded from (docs/specs/f14-html-to-pdf.md §4.1 "Region"). */
  serverCountry: "the United States",
  /** Server tools delete uploaded files and results within this many hours (charter rule 5; the sweep in lib/server-tools/jobs.ts). */
  serverFileHours: 2,
  /** Google Cloud Logging's default retention for request logs; infra/ does not change it. */
  logRetentionDays: 30,
  recentKey: RECENT_KEY,
  recentMax: RECENT_STORED_MAX,
  /** localStorage key that holds "light" once the light theme is chosen; absent in dark (lib/theme). */
  themeKey: THEME_KEY,
  /** sessionStorage key for the thumbnail-size slider (ToolFlow.tsx). */
  thumbKey: "ip-thumb-size",
  /** Cache Storage names the service worker keeps (scripts/sw/sw.template.js): pages per release, hashed files. */
  pageCache: "ip-pages-…",
  staticCache: "ip-static-v1",
} as const;

/**
 * The one sentence on what becomes of a web address given to HTML to PDF (docs/specs/f14-html-to-pdf.md
 * §4.4): the address dialog's privacy line, the tool page's FAQ answer and /privacy say it word for word,
 * and nothing else says how long. It is what the job API does (lib/server-tools/jobs.ts).
 */
export const addressPrivacy = `The address is sent to our server when you select Convert to PDF and deleted when the task ends; the PDF and its name are deleted within ${legalFacts.serverFileHours} hours, or at once if you cancel.`;
/** Where a web address's page is loaded from: the options panel's last line and the FAQ. */
export const pagesLoadFrom = `Pages load from our server in ${legalFacts.serverCountry}.`;
