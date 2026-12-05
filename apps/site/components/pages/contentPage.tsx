import type { PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

export default function ContentPage({ model }: PageProps<typeof contentPage>) {
  return (
    <div>
      <h1>{model.name}</h1>
    </div>
  )
}
