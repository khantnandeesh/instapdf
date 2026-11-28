/** An empty main as tall as a first screen, so the footer does not jump up while a page is on its way. */
export function PageBlank() {
  return <main id="main" tabIndex={-1} aria-busy="true" className="min-h-[calc(100dvh-var(--ip-header-h))] outline-none" />;
}
