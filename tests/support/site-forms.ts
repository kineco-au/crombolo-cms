/** A form of a test's site: its type and the component over it. */

export type FormField = [
  alias: string,
  input:
    | 'checkboxList'
    | 'dropdown'
    | 'email'
    | 'numeric'
    | 'textarea'
    | 'textstring'
    | 'trueFalse'
    | 'upload',
  caption: string,
  more?: string,
]

export interface FormMade {
  key?: string
  name: string
  fields: FormField[]
  /** Its entries wait for someone to approve them. */
  reviewed?: boolean
}

const tagOf = (alias: string) => `${alias.charAt(0).toUpperCase()}${alias.slice(1)}`

/** `components/content-types/<alias>Answers.type.ts` and `components/forms/<alias>.tsx`. */
export function formFiles(alias: string, made: FormMade): Record<string, string> {
  const inputs = [...new Set(made.fields.map(([, input]) => input))].sort()
  const over = `${alias}Answers`
  return {
    [`components/content-types/${over}.type.ts`]: `import { formType, ${inputs.join(', ')} } from '@crombolo/crombolo/schema'

export const ${over} = formType({
  name: '${made.name} answers',${made.reviewed ? '\n  requiresApproval: true,' : ''}
  properties: {
${made.fields
  .map(
    ([field, input, caption, more]) =>
      `    ${field}: { type: ${input}, name: '${caption}'${more ? `, ${more}` : ''} },`,
  )
  .join('\n')}
  },
})
`,
    [`components/forms/${alias}.tsx`]: `import { defineForm } from '@crombolo/crombolo'
import { ${over} } from '../content-types/${over}.type.ts'

export const ${tagOf(alias)} = defineForm({${made.key ? ` key: '${made.key}',` : ''} name: '${made.name}', type: ${over} })
`,
  }
}

/** Sends the form a page draws as a visitor's browser does, with script. */
export async function sendForm(
  fetch: (request: Request) => Promise<Response>,
  page: string,
  alias: string,
  fields: Record<string, string | string[] | File> = {},
  headers: Record<string, string> = { accept: 'application/json' },
): Promise<Response> {
  const { origin } = new URL(page)
  const markup = await (await fetch(new Request(page))).text()
  const drawn = markup.split('<form ').find((part) => part.includes(`data-form="${alias}"`))
  if (!drawn) throw new Error(`${page} draws no form ${alias}: ${markup.slice(-500)}`)
  const body = new FormData()
  for (const [input] of (drawn.split('</form>')[0] as string).matchAll(
    /<input[^>]*type="hidden"[^>]*>/g,
  ))
    body.append(/name="([^"]+)"/.exec(input)?.[1] ?? '', /value="([^"]*)"/.exec(input)?.[1] ?? '')
  for (const [name, given] of Object.entries(fields))
    for (const value of [given].flat()) body.append(name, value)
  return fetch(
    new Request(new URL(/action="([^"]+)"/.exec(drawn)?.[1] as string, origin), {
      method: 'POST',
      body,
      headers: { origin, referer: page, ...headers },
      redirect: 'manual',
    }),
  )
}
