import type { BlockProps } from '@crombolo/crombolo'
import type { textBlock } from './textBlock.type.ts'

export default function TextBlock({ content }: BlockProps<typeof textBlock>) {
  return <div class="prose-site">{content.html('body')}</div>
}
