/**
 * Smallest and largest of a list whose length the file decides. `Math.min(...list)` passes every
 * value as an argument and throws a RangeError past some hundred thousand of them; these loop.
 * An empty list gives what `Math.min()` and `Math.max()` give: Infinity and -Infinity.
 */
export function minOf(values: ArrayLike<number>): number;
export function minOf<T>(values: ArrayLike<T>, pick: (value: T) => number): number;
export function minOf<T>(values: ArrayLike<T>, pick?: (value: T) => number): number {
  let out = Infinity;
  for (let i = 0; i < values.length; i++) {
    out = Math.min(out, pick ? pick(values[i]) : (values[i] as number));
  }
  return out;
}

export function maxOf(values: ArrayLike<number>): number;
export function maxOf<T>(values: ArrayLike<T>, pick: (value: T) => number): number;
export function maxOf<T>(values: ArrayLike<T>, pick?: (value: T) => number): number {
  let out = -Infinity;
  for (let i = 0; i < values.length; i++) {
    out = Math.max(out, pick ? pick(values[i]) : (values[i] as number));
  }
  return out;
}

/** `target.push(...items)` for a list of any length (the spread has the same limit as above). */
export function pushAll<T>(target: T[], items: readonly T[]): void {
  for (let i = 0; i < items.length; i++) target.push(items[i]);
}
