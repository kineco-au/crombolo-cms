/**
 * The element type a site's Library forms become (story 751): the words an editor writes around a
 * form they pick, and the component that hands them to it (story 749).
 */
import { LIBRARY_FORM_BLOCK_KEY, LIBRARY_FORM_BLOCK_PROPERTIES } from '@crombolo/core'
import type { SchemaContentType } from '@crombolo/schema'
import { quoted } from './words.ts'

export function libraryBlockType(alias: string): SchemaContentType {
  return {
    key: LIBRARY_FORM_BLOCK_KEY,
    alias,
    name: 'Form',
    icon: 'icon-message',
    allowAtRoot: false,
    isElement: true,
    allowInLibrary: true,
    variesByCulture: false,
    variesBySegment: false,
    compositions: [],
    allowChildren: [],
    cleanup: { prevent: false },
    properties: LIBRARY_FORM_BLOCK_PROPERTIES.map(({ alias, name, description, dataType }) => ({
      alias,
      name,
      ...(description ? { description } : {}),
      type: dataType,
      mandatory: false,
      variesByCulture: false,
      variesBySegment: false,
      labelOnTop: false,
    })),
    tabs: [],
  }
}

export const libraryBlockText = (alias: string, tag: string): string =>
  `import { type BlockProps, Form } from '@crombolo/crombolo'
import type { ${alias} } from ${quoted(`./${alias}.type.ts`)}

/** The form an editor picked, handed the words they wrote around it. */
export default function ${tag}({ content }: BlockProps<typeof ${alias}>) {
  const heading = content.text('heading')
  return (
    <>
      {heading ? <h2 class="crombolo-form__heading">{heading}</h2> : null}
      {content.text('introduction') ? (
        <div class="crombolo-form__introduction">{content.html('introduction')}</div>
      ) : null}
      <Form
        form={content.value('form')}
        values={{
          button: content.text('button').trim() || undefined,
          thanks: content.text('thanks').trim() || undefined,
          goTo: content.value('goTo')?.url,
          recipients: content.text('recipients').trim() || undefined,
        }}
      />
    </>
  )
}
`
