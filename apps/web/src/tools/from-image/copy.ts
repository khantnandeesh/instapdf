/** Image to PDF copy (spec F12 §3). Our own wording; Merge's strings cover tiles, moves and removals. */
import { pageSetupCopy } from "@/components/tool-flow/page-setup-copy";
import { formatCount as n } from "@/lib/format-count";

export const fromImageCopy = {
  ...pageSetupCopy,
  pickerButton: "Choose images",
  pickerHint: "or drop them here",
  limits: "JPG, PNG and more, up to 50 images, 100 MB each",
  limitsFull: "JPG, PNG, GIF, BMP, WebP or TIFF · up to 50 files, 100 MB each, 500 MB and 1,000 pages in total · you can also paste them with Ctrl+V",
  statusEmpty: "Add images to start",
  errorType: (name: string) => `${name} isn't an image we can read, so it was skipped. This tool accepts JPG, PNG, GIF, BMP, WebP and TIFF images.`,
  status: (pages: number) => (pages === 1 ? "1 page" : `${n(pages)} pages`),
  pagesLabel: "Images, in page order",
  filesLabel: "Image files",
  sort: "Sort",
  customWidth: "Page width in millimeters",
  customHeight: "Page height in millimeters",
  customUnitTitle: "Width × height, in millimeters",
  width: "Width (mm)",
  height: "Height (mm)",
  separate: "A PDF for each image",
  separateHelp: "One file per image, in a ZIP",
  zipName: "berrypdf-pdfs.zip",
  customNeeds: "10 to 5,080 mm",
  customRange: "Each side from 10 to 5,080 mm",
  customUnit: "mm",
};
