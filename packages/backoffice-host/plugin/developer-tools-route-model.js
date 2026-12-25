/** What the developer tools' Route (story 805) says of a page's report. Pure. */
import { byDrawing, fileHref, treeOf } from './developer-tools-model.js'
import { describeSharing, duration } from './page-sharing.js'

/** Whether copies are shared; "before middleware" where one of the address's did not run to tell. */
function sharedWords({ status, keptFor, memberFiles }, middleware) {
  if (status !== 'shared' || keptFor === 0) return 'No'
  return [
    'Yes',
    ...(keptFor === null ? [] : [`for ${duration(keptFor)}`]),
    ...(memberFiles.length > 0 ? ['for signed-out visitors'] : []),
    ...(middleware.every(({ ran }) => ran) ? [] : ['before middleware']),
  ].join(', ')
}

function sentOf({ visitor, middleware }) {
  const { status, location, memberFiles } = visitor
  if (status === 'redirected') return { redirect: { to: location } }
  if (status === 'unpublished' || status === 'notRendered')
    return { text: describeSharing(visitor).text }
  return {
    shared: sharedWords(visitor, middleware),
    own: status === 'membersOnly' ? 'Yes' : 'No',
    ownFiles: memberFiles,
  }
}

function redirectOf({ outcome, components }) {
  if (!outcome?.location) return undefined
  const component = byDrawing(treeOf({ components }), outcome.by).at(-1)?.component
  return { to: outcome.location, by: component?.name, href: fileHref(component?.file) }
}

/** The tab's two parts, or undefined for a report made before it. */
export function routeOf(report) {
  const { route, page } = report
  if (!route) return undefined
  const { address, domain, language, typeName, template, middleware } = route
  return {
    answered: {
      address,
      domain,
      language: language?.name,
      page: page.name,
      type: typeName ?? page.type,
      template: template && {
        name: template.file ?? template.extension,
        href: fileHref(template.file),
      },
      middleware,
      redirect: redirectOf(report),
    },
    sent: sentOf(route),
  }
}
