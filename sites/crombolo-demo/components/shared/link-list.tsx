export interface LabelledLink {
  label: string
  url: string
}

/** Links one under another, ruled between; nothing where there are none. */
export function LinkList({ links }: { links: LabelledLink[] }) {
  if (links.length === 0) return null
  return (
    <ul class="mt-4 border-b border-line">
      {links.map(({ label, url }) => (
        <li class="border-t border-line">
          <a class="block py-2 text-green hover:text-terracotta" href={url}>
            {label}
          </a>
        </li>
      ))}
    </ul>
  )
}
