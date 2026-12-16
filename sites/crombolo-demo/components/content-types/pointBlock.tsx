import type { BlockProps, Link } from '@crombolo/crombolo'
import type { pointBlock } from './pointBlock.type.ts'

export default async function PointBlock({ content }: BlockProps<typeof pointBlock>) {
  const link = ((await content.value('link')) as Link[] | undefined)?.[0]
  return (
    <section>
      <h2 class="mb-2 font-serif text-2xl/snug font-bold">{content.text('heading')}</h2>
      <p>{content.text('text')}</p>
      {link ? (
        <a class="mt-2 inline-block font-medium text-green hover:text-terracotta" href={link.url}>
          {link.name}
        </a>
      ) : null}
    </section>
  )
}
