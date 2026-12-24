---
title: Server code
summary: Run code of your own when a form is sent, when a program asks, around every page, and after the answer has gone.
order: 13
---

Most of a site is pages. Now and then it needs code of its own on the server, and there are four places for it:

| You want to | Use | It lives in |
| --- | --- | --- |
| do something with what a visitor sends from a page | an **action** | `components/actions/` |
| answer a program: an app, an island, another service | a **route** | `components/routes/` |
| do something on many pages, before or after they are drawn | **middleware** | `components/middleware/` |
| do something the visitor need not wait for | **`after()`** | any of the three |

The files change like your views do. Save one, in your editor or in the back office under **Components**, and the site runs it with no restart. A [workspace](/docs/walkthroughs/change-an-action-in-a-workspace/) holds its own copy of them, so a change can be tried on a site of its own and published when it works. In the back office, changing them needs the **Code** permission.

The back office won't save one that can't run. With a file you change yourself, a running site goes on with the last one that worked. Check them all from the command line:

```sh
bunx crombolo components check
```

## An action

A function that a form on a page calls. The form works without JavaScript, and the page says what came back.

```ts
// components/actions/notes.ts
import { type ActionContext, Outcome, ok } from '@crombolo/crombolo/routes'

export async function save(form: FormData, { site, member }: ActionContext) {
  const me = await member()
  if (!me) return Outcome.unauthorized('Sign in to leave a note.')
  const note = String(form.get('note') ?? '').trim()
  const saved = await site().members.update(me.key, { properties: { note } })
  return saved.isOk() ? ok({ note }) : saved
}
```

In the page's view, `<form action={notes.save}>` calls it. [Your first server action](/docs/walkthroughs/your-first-server-action/) makes this one, and [Forms](/docs/guides/forms/) covers forms that keep what people send.

## A route

An address of your own. It answers `GET`, `POST` and the rest, each with a function:

```ts
// components/routes/orders.ts
import { Outcome, ok, route } from '@crombolo/crombolo/routes'

export const orders = route(
  '/api/orders/:loaf',
  {
    POST: async (_request, { params, member }) => {
      const customer = await member()
      if (!customer) return Outcome.unauthorized('Sign in to order.')
      return ok({ loaf: params.loaf, for: customer.name })
    },
  },
  { members: { groups: ['Customers'] } },
)
```

- `:loaf` stands for one part of an address, and `:rest*` for all that is left. Where two routes match, the more exact answers.
- `ok(…)` is sent as JSON, and an `Outcome` as the error it names. A `Response` is sent as it is.
- A route wins over a page at the same address.

What it takes is set beside it:

| Option | Without it | With it |
| --- | --- | --- |
| `members` | anyone may call it | `true` for any member, or `{ groups: ['Customers'] }` |
| `csrf` | a member's browser may post to it from this site alone | `false` takes posts from other sites, for a service that calls you |
| `rateLimit` | the site's own limit | `{ perMinute: 20, by: 'caller' }`, or `false` for none |
| `cors` | other sites' pages can't read it | `true` lets those the site allows |

`bunx crombolo components list --routes` lists every address your site answers, an extension's too, with who may call it and what it turns off. [An endpoint of your own](/docs/walkthroughs/an-endpoint-of-your-own/) makes one a step at a time.

## Middleware

Code that runs around a visit. What it returns is what the visitor gets: answer yourself, or call `next()` for the page and pass on what comes back.

```ts
// components/middleware/oldShop.ts
import { defineRequestMiddleware } from '@crombolo/crombolo/middleware'

export const oldShop = defineRequestMiddleware(
  { name: 'Old shop', matcher: '/shop/:path*' },
  (_request, _next, { url }) => {
    const path = url.pathname.replace('/shop', '') || '/'
    return Response.redirect(new URL(path, url), 307)
  },
)
```

```ts
// components/middleware/membersPages.ts
import { definePageMiddleware } from '@crombolo/crombolo/middleware'

export const membersPages = definePageMiddleware(
  { name: 'Members’ pages', matcher: '/members/:path*', order: 10 },
  async (_request, next, { member }) => {
    const answer = await next()
    if (member) answer.headers.set('x-robots-tag', 'noindex')
    return answer
  },
)
```

- `defineRequestMiddleware` runs first, before a page is looked for: redirects, and visits to turn away.
- `definePageMiddleware` runs round a page once it's found and the visitor may see it, so it's given the `page` and the `member`.
- `matcher` says which addresses it runs for. Without one, it runs for them all.
- `order` says which goes first, the lowest number before the others. Those without a number run last.

They run where `crombolo.config.ts` says, which a new site's does already:

```ts
import { defineConfig } from '@crombolo/crombolo'
import { componentMiddleware } from '@crombolo/crombolo/middleware'

export default defineConfig({
  middleware: {
    request: [componentMiddleware()],
    page: [componentMiddleware()],
  },
})
```

One that fails shows visitors the error page, as it may be there to keep somebody out. Turn it off without changing code, on every server within seconds:

```sh
bunx crombolo components middleware disable "Old shop"
bunx crombolo components middleware enable "Old shop"
```

`bunx crombolo components list --middleware` lists them in the order they run. [Send an old address on](/docs/walkthroughs/send-an-old-address-on/) makes one, tries it and turns it off.

## After the answer

`after()` runs a few lines once the visitor has their answer, so nobody waits for them. Call it in an action, a route or middleware:

```ts
import { ok, route } from '@crombolo/crombolo/routes'
import { after } from '@crombolo/crombolo/server'

export const sold = route('/api/sold/:loaf', {
  POST: (_request, { params }) => {
    after(() => fetch(`https://screen.example.com/sold/${params.loaf}`, { method: 'POST' }))
    return ok({ sold: params.loaf })
  },
})
```

It runs once and is never tried again, so it can be lost: if it fails, if it takes more than ten seconds, or if the server stops. `bunx crombolo status` says how many were. For what must happen, such as an e-mail, call `site().email.send` in the action or the route itself: it is queued, and tried again if it fails.
