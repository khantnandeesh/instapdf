import { ogContentType, ogImage, ogSize } from "@/lib/seo/og";

export const alt = "HTML to PDF on BerryPDF";
export const size = ogSize;
export const contentType = ogContentType;

export default function Image() {
  return ogImage({ title: "HTML to PDF", line: "Free. Uploads are deleted within 2 hours." });
}
