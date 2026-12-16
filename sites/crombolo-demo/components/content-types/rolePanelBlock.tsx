import { type BlockProps, usePage } from '@crombolo/crombolo'
import type { Role } from '../shared/paths.ts'
import { roleColumns, rolePage } from '../shared/role-links.ts'
import type { rolePanelBlock } from './rolePanelBlock.type.ts'

const LOOKS = {
  editors: { panel: 'bg-tint text-cocoa', button: 'btn-primary' },
  developers: { panel: 'bg-green-deep text-white', button: 'btn-light' },
}

export default async function RolePanelBlock({ content }: BlockProps<typeof rolePanelBlock>) {
  const page = usePage()
  const role = String(content.value('role')) as Role
  const image = (await content.media('image'))[0]
  const look = LOOKS[role]
  return (
    <section class={`flex flex-col gap-4 rounded-lg p-7 ${look.panel}`}>
      {image ? (
        <img class="rounded" src={image.cropUrl({ width: 900, height: 560 })} alt={image.name} />
      ) : null}
      <h2 class="font-serif text-3xl/tight font-bold text-balance">{content.text('heading')}</h2>
      <div class="text-lg/8 [&_code]:text-base">{content.html('text')}</div>
      <ol class="flex flex-wrap gap-x-5 gap-y-1 font-semibold">
        {roleColumns(role, page).map((column) => (
          <li>{column.label}</li>
        ))}
      </ol>
      <p class="mt-auto pt-2">
        <a class={look.button} href={rolePage(role, page)?.url}>
          {page.dictionary(`role.${role}`)}
        </a>
      </p>
    </section>
  )
}
