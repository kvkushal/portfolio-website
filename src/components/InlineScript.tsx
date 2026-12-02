/**
 * A script that runs while the HTML is parsed, before the first paint
 * (docs: guides/preventing-flash-before-hydration). On the client it renders
 * as text/plain so React neither warns nor runs it again on soft navigations.
 * Only pass trusted, static strings.
 */
export function InlineScript({ html }: { html: string }) {
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
