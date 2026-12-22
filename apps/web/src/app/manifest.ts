import type { MetadataRoute } from "next";
import { siteCopy } from "@/components/site/copy";
import { THEME_GROUND } from "@/lib/theme/theme";

/** Web app manifest: name, colours and icons for install prompts and search/app surfaces. The colours are the default theme's ground (dark, spec U8). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BerryPDF",
    short_name: "BerryPDF",
    description: siteCopy.homeDescription,
    start_url: "/",
    display: "standalone",
    background_color: THEME_GROUND.dark,
    theme_color: THEME_GROUND.dark,
    icons: [
      { src: "/logo.png", sizes: "512x512", type: "image/png" },
      { src: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
