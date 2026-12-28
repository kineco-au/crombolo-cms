/** The component `crombolo components new forms/<alias>` first wrote, until 0.109.0. */
import { quotedPath } from '@crombolo/core'

/**
 * A form's component (story 096): draws the form as `<Form>` does by itself, every page,
 * group and field placed, ready to lay out. Typed from the form's file where `from`, its
 * import path from the component, is given; `default.tsx`, for any form, where it is not.
 */
export function formComponentScaffold(alias: string | undefined, from?: string): string {
  const typed = alias && from
  const name = alias ? `${alias.charAt(0).toUpperCase()}${alias.slice(1)}` : 'AnyForm'
  return `import { FormGroup, type FormLayoutProps, FormPage } from '@crombolo/crombolo'
${typed ? `import type { ${alias} } from ${quotedPath(from, `'`)}\n` : ''}
export default function ${name}({ pages, submit, library }: ${typed ? `FormLayoutProps<typeof ${alias}>` : 'FormLayoutProps'}) {
  return (
    <>
      {library?.heading ? <h2 class="crombolo-form__heading">{library.heading}</h2> : null}
      {library?.introduction ? (
        <div class="crombolo-form__introduction">{library.introduction}</div>
      ) : null}
      {pages.map((page) => (
        <FormPage page={page}>
          {page.groups.map((group) => (
            <FormGroup group={group}>{group.fields}</FormGroup>
          ))}
        </FormPage>
      ))}
      {submit}
    </>
  )
}
`
}
