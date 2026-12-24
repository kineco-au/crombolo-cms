---
title: Send an old address on
summary: Send visitors from your old site's addresses to the new ones, tried before it's live and easy to turn off.
order: 23
start: members-only-pages
feature: server-code
way: command-line
---

Middleware is code of yours that runs around every visit, before a page is found or after. The bakery's old site kept its pages under `/shop`, and people still have those addresses. You will write a middleware that sends them to the same page without it, and try it in a workspace first.

## Make it in a workspace

### Open a workspace

Open a workspace, so that nobody is sent anywhere until it works.

```sh
bunx crombolo workspace open "Old addresses"
```

> You'll see `opened "Old addresses"` and its key.

### Make the middleware

Make a file for it there. `--stage request` runs it first, before a page is looked for.

```sh
bunx crombolo components new middleware/oldShop --stage request --workspace "Old addresses"
```

> You'll see `created components/middleware/oldShop.ts`. It is in the workspace, not in your site's folder.

### Say what it does

In the back office, go to **Site**, open the menu at the top right that says **Main**, and choose **Old addresses**. Then open **Components**, **Middleware**, **oldShop.ts**. Replace what it holds, then press **Save**.

```ts components/middleware/oldShop.ts
import { defineRequestMiddleware } from '@crombolo/crombolo/middleware'

export const oldShop = defineRequestMiddleware(
  { name: 'Old shop', matcher: '/shop/:path*' },
  (_request, _next, { url }) => {
    const path = url.pathname.replace('/shop', '') || '/'
    return Response.redirect(new URL(path, url), 307)
  },
)
```

> You'll see "Saved". `matcher` says which addresses it runs for.

> **Why 307?** It says "for now". A browser remembers a `308`, "for good", even after you turn the middleware off. Change it once you're sure.

### Try it there

Find an old address on the workspace's own site.

```sh
bunx crombolo workspace address "Old addresses" --path /shop/sign-in
```

> You'll see an address. Open it in a private window, and you are sent to the sign-in page. On the live site, <http://localhost:8080/shop/sign-in> is still not found.

## Bring it in

### See what it changes

Ask what publishing it would bring.

```sh
bunx crombolo workspace publish "Old addresses" --dry-run
```

> You'll see `middleware  added      Old shop  Request, /shop/:path*`, then `it would be published: --yes publishes it`.

### Publish it

Publish the workspace.

```sh
bunx crombolo workspace publish "Old addresses" --yes
```

> You'll see `published`, and <http://localhost:8080/shop/sign-in> now goes to the sign-in page, within seconds.

## Turn it off

### Turn it off

Stop it without changing any code. It takes effect within seconds, on every server.

```sh
bunx crombolo components middleware disable "Old shop"
```

> You'll see `off     Old shop`, and a moment later <http://localhost:8080/shop/sign-in> is not found again.

### See what runs

List your site's middleware, in the order it runs.

```sh
bunx crombolo components list --middleware
```

> You'll see `Old shop`, that it runs for `/shop/:path*`, and `Off`. In the back office the same list is under **Components**, **Middleware**, with a switch for each.

### Turn it on again

Turn it back on.

```sh
bunx crombolo components middleware enable "Old shop"
```

> You'll see `on      Old shop`, and the old addresses work again.

### Where next

[Server code](/docs/guides/server-code/) says when to use middleware, a route or an action.
