import type { Link } from '@crombolo/crombolo'
import { LinkList } from './link-list.tsx'

/** The pages an editor picked to read after this one. */
export function Related({ label, links }: { label: string; links: Link[] }) {
  if (links.length === 0) return null
  return (
    <nav class="mt-10" aria-label={label}>
      <h2 class="font-serif text-xl font-bold">{label}</h2>
      <LinkList links={links.map(({ name, url }) => ({ label: name, url }))} />
    </nav>
  )
}
