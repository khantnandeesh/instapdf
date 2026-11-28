/** Compress copy (spec F6). Our own wording. Apart from the other tools' copy, so their pages do not carry it. */
export const compressCopy = {
  step: "Pictures",
  quality: "Picture quality",
  qualities: { low: "Low", regular: "Regular", good: "Good", best: "Best" },
  /** The bar below 1024 px says what the choice is for. */
  short: { low: "Low quality", regular: "Regular quality", good: "Good quality", best: "Best quality" },
  ppi: "Sharpness",
  ppis: { "72": "72 ppi, for screens", "100": "100 ppi", "150": "150 ppi, for printing", "220": "220 ppi", "300": "300 ppi, fine print", keep: "Keep every pixel" },
  extras: "Extras",
  gray: "Pictures in grey",
  fonts: "Slimmer fonts",
  media: "Remove video and sound",
};
