const decode = (text: string) =>
  text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')

/** Links to the second-level headings in a page's text; none for fewer than two. */
export function OnThisPage({ markup, label }: { markup: string; label: string }) {
  const headings = [...markup.matchAll(/<h2\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/g)].map(
    ([, id = '', inner = '']) => ({
      id: decode(id),
      text: decode(inner.replaceAll(/<[^>]+>/g, '')).trim(),
    }),
  )
  if (headings.length < 2) return null
  return (
    <nav class="mb-8 rounded border border-line bg-white px-5 py-4" aria-label={label}>
      <p class="mb-2 font-semibold">{label}</p>
      <ul class="space-y-1">
        {headings.map(({ id, text }) => (
          <li>
            <a href={`#${id}`}>{text}</a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
