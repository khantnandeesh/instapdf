import { themeScript } from "@/lib/theme/theme";

/**
 * Inline <head> script (spec U8): the stored light choice is on <html data-theme> before first
 * paint, so a reader who chose light never sees a dark frame, and the header's switch works from
 * this one listener with no code in any bundle. The server always renders dark.
 */
export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: themeScript }} />;
}
