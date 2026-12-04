/**
 * Product facts quoted by the legal pages. Kept next to the code they describe so a
 * change here is a prompt to re-read /privacy, /terms and /cookies.
 */
import { RECENT_KEY, RECENT_STORED_MAX } from "@/lib/recent-tools";

export const legalFacts = {
  hosting: "Google Cloud",
  region: "us-central1 (Iowa, United States)",
  /** Server tools delete uploaded files and results within this many hours (charter rule 5; the sweep in lib/server-tools/jobs.ts). */
  serverFileHours: 2,
  /** Google Cloud Logging's default retention for request logs; infra/ does not change it. */
  logRetentionDays: 30,
  recentKey: RECENT_KEY,
  recentMax: RECENT_STORED_MAX,
  /** sessionStorage key for the thumbnail-size slider (ToolFlow.tsx). */
  thumbKey: "ip-thumb-size",
  /** Cache Storage names the service worker keeps (scripts/sw/sw.template.js): pages per release, hashed files. */
  pageCache: "ip-pages-…",
  staticCache: "ip-static-v1",
} as const;
