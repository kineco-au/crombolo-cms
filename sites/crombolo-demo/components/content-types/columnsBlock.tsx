import { type BlockItem, type BlockProps, Blocks } from '@crombolo/crombolo'
import type { columnsBlock } from './columnsBlock.type.ts'

export default function ColumnsBlock({ content }: BlockProps<typeof columnsBlock>) {
  const columns = (content.value('columns') ?? []) as BlockItem[]
  return (
    <div
      class={`page-column grid grid-cols-1 gap-8 pt-12 pb-4 md:pt-16 ${columns.length > 2 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}
    >
      <Blocks items={columns} />
    </div>
  )
}
