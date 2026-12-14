/**
 * A link to a listing's next page, when there is one.
 * Written by `crombolo commerce add`: yours to change.
 */
import type { Listing } from '@crombolo/crombolo/server'

export default function Pager({ listing }: { listing: Listing }) {
  if (!listing.next) return null
  return (
    <nav class="pager">
      <a href={listing.href({ after: listing.next })} rel="next">
        More
      </a>
    </nav>
  )
}
