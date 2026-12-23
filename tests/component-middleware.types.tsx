/**
 * Story 770: a middleware's context is its stage's. Checked by `tsc`, never run.
 */

import { defineConfig } from '@crombolo/crombolo'
import {
  componentMiddleware,
  defineMiddleware,
  definePageMiddleware,
  defineRequestMiddleware,
} from '@crombolo/crombolo/middleware'

export const early = defineRequestMiddleware({ name: 'Early' }, (_request, next, context) => {
  context.url.pathname.toUpperCase()
  // @ts-expect-error no page is found yet
  context.page
  // @ts-expect-error nor is a member known
  context.member
  return next()
})

export const late = definePageMiddleware({ name: 'Late' }, (_request, next, { page, member }) => {
  page?.name.toUpperCase()
  member?.roles.includes('Trade')
  return next()
})

export const routed = defineMiddleware(
  { name: 'Routed', stage: 'route', matcher: '/shop/:path*', order: 20 },
  (_request, next, context) => {
    context.page?.name.toUpperCase()
    // @ts-expect-error access is not decided yet
    context.member
    return next()
  },
)

// @ts-expect-error the stage is said by the name
defineRequestMiddleware({ name: 'Early', stage: 'request' }, (_request, next) => next())
// @ts-expect-error the stage is said by the name
definePageMiddleware({ name: 'Late', stage: 'page' }, (_request, next) => next())
// @ts-expect-error not a stage
defineMiddleware({ name: 'Never', stage: 'nowhere' }, (_request, next) => next())
// @ts-expect-error a name is needed
defineRequestMiddleware({}, (_request, next) => next())

export default defineConfig({
  middleware: {
    request: [componentMiddleware(), early, (_request, next) => next()],
    page: [componentMiddleware()],
  },
})
