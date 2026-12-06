import type { BlockProps } from '@crombolo/crombolo'
import type { quoteBlock } from './quoteBlock.type.ts'

export default function QuoteBlock({ content }: BlockProps<typeof quoteBlock>) {
  return (
    <figure class={`text-column py-12 text-center`}>
      <blockquote class="font-serif text-2xl/snug text-balance italic md:text-3xl/snug">
        {content.text('quote')}
      </blockquote>
      <figcaption class="mt-4 text-muted">{content.text('attribution')}</figcaption>
    </figure>
  )
}
