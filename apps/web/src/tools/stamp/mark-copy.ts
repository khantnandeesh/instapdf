/** Watermark: the words for a spot of your own and for more than one mark. In a file of their own, so only that tool carries them. */
export const markCopy = {
  sizePt: "Text size, pt",
  fromLeft: "From the left, %",
  fromTop: "From the top, %",
  spot: "Where the mark goes: drag, or use the arrow keys",
  spotValue: (x: number, y: number) => `${x}% from the left, ${y}% from the top`,
  needsSpot: "Enter a spot from 0 to 100",
  needsSize: "Enter a text size from 6 to 300",
  needsImageSize: "Enter a picture width from 5 to 100",
  marks: "Mark",
  markN: (n: number) => String(n),
  addMark: "Add another mark",
  removeMark: "Remove this mark",
  notReady: (n: number) => `Mark ${n} is not ready`,
};
