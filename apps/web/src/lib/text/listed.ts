/** "A", "A and B", "A, B and C": a list as a sentence says it. */
export const listed = (items: readonly string[]): string => (items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
