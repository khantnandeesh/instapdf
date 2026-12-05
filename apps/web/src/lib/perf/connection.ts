type Conn = { saveData?: boolean; effectiveType?: string };

/** Whether the visitor asked to save data (Data Saver) or is on 2g: fetch nothing ahead of need. */
export function frugal(): boolean {
  const c = (navigator as Navigator & { connection?: Conn }).connection;
  return !!c && (!!c.saveData || /(^|-)2g$/.test(c.effectiveType ?? ""));
}
