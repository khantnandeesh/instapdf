import { ogContentType, ogImage, ogSize } from "@/lib/seo/og";

export const alt = "PDF to TIFF on BerryPDF";
export const size = ogSize;
export const contentType = ogContentType;

export default function Image() {
  return ogImage({ title: "PDF to TIFF", line: "Free, in your browser. Nothing is uploaded." });
}
