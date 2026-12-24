/** Story 771: a site running its middleware files at every stage, and workspaces with their own. */
import { componentMiddleware } from '@crombolo/common'
import { routesSite } from './workspace-routes.ts'

export const LISTED = {
  request: [componentMiddleware()],
  route: [componentMiddleware()],
  page: [componentMiddleware()],
}

/** A module whose middleware adds its name to `x-ran`, outermost first. */
export const marks = (name: string, options = '', stage = 'request', exported = 'mark') =>
  `import { defineMiddleware } from '@crombolo/crombolo/middleware'

export const ${exported} = defineMiddleware({ name: '${name}', stage: '${stage}'${options && `, ${options}`} }, async (_request, next) => {
  const answer = await next()
  const headers = new Headers(answer.headers)
  headers.set('x-ran', ['${name}', headers.get('x-ran')].filter(Boolean).join(' > '))
  headers.set('x-pid', String(process.pid))
  return new Response(answer.body, { status: answer.status, headers })
})
`

export const middlewareSite = (options: Parameters<typeof routesSite>[0] = {}) =>
  routesSite({
    ...options,
    config: { middleware: LISTED, errors: { showDetails: false }, ...options.config },
    files: (root) => ({
      'components/content-types/contentPage.tsx':
        'export default ({ model }) => <main>{model.name}</main>\n',
      'components/middleware/mark.ts': marks('Main'),
      ...(typeof options.files === 'function' ? options.files(root) : options.files),
    }),
  })
