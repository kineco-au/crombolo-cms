---
title: An endpoint of your own
summary: Answer an app, or a screen in the shop, at an address of your own, and try a change to it before it's live.
order: 22
start: your-first-site
feature: server-code
way: command-line
---

An endpoint is an address on your site that answers a program: an app, or the screen in the shop window. In Crombolo it is a route, a file in `components/routes/`. You will make one that says what the bakery bakes on a day, then add to it in a workspace before anyone else sees it.

## Make it

### Make the route

Make a file for the route. The site can go on running.

```sh
bunx crombolo components new routes/bread --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `created components/routes/bread.ts`.

### Say what it answers

Replace what the file holds. `:day` stands for whatever the address has there.

```ts components/routes/bread.ts
import { Outcome, ok, route } from '@crombolo/crombolo/routes'

const baked: Record<string, string[]> = {
  friday: ['Rye', 'White'],
  saturday: ['Rye', 'White', 'Seeded'],
}

export const bread = route('/api/bread/:day', {
  GET: (_request, { params }) => {
    const loaves = baked[params.day ?? '']
    return loaves ? ok({ loaves }) : Outcome.notFound('We are closed that day.')
  },
})
```

> You'll see nothing yet: no one has asked it anything.

### See where it answers

List the addresses your site answers.

```sh
bunx crombolo components list --routes
```

> You'll see `/api/bread/:day`, that it takes `GET`, and that `Anyone` may call it. In the back office the same list is under **Components**, **Routes**.

### Call it

Start the site, if you stopped it.

```sh
bun start
```

> You'll see `{"loaves":["Rye","White"]}` at <http://localhost:8080/api/bread/friday>. An app that asks for Monday is told "We are closed that day."

### Change it

Leave the site running, and add a day beneath Saturday.

```ts components/routes/bread.ts
  sunday: ['Buns'],
```

> You'll see `{"loaves":["Buns"]}` at <http://localhost:8080/api/bread/sunday> a moment later, with no restart.

## Try a change before it's live

### Open a workspace

A workspace holds its own copy of your routes. Open one, named for the work.

```sh
bunx crombolo workspace open "Bread today"
```

> You'll see `opened "Bread today"` and its key.

### Add to the route there

In the back office, go to **Site**, open the menu at the top right that says **Main**, and choose **Bread today**. Then open **Components**, **Routes**, **bread.ts**. Add this at the end, then press **Save**.

```ts components/routes/bread.ts
export const today = route('/api/bread/today', {
  GET: () => {
    const day = new Date().toLocaleDateString('en', { weekday: 'long' }).toLowerCase()
    return ok({ day, loaves: baked[day] ?? [] })
  },
})
```

> You'll see "Saved". `/api/bread/:day` matches this address too, but the more exact of the two answers.

### Call it there

Find the address on the workspace's own site.

```sh
bunx crombolo workspace address "Bread today" --path /api/bread/today
```

> You'll see an address. Open it in a private window: it answers with today and its loaves, an empty list if there are none. On the live site, <http://localhost:8080/api/bread/today> is still not found.

## Bring it in

### See what it changes

Ask what publishing it would bring.

```sh
bunx crombolo workspace publish "Bread today" --dry-run
```

> You'll see `route   added      /api/bread/today  GET, anyone`, then `it would be published: --yes publishes it`. If publishing takes an address away, it stops and names the files that may still call it.

### Publish it

Publish the workspace.

```sh
bunx crombolo workspace publish "Bread today" --yes
```

> You'll see `published`, and <http://localhost:8080/api/bread/today> now answers on the live site.

### Where next

[Server code](/docs/guides/server-code/) covers who may call a route, and what else your code can do. [Send an old address on](/docs/walkthroughs/send-an-old-address-on/) runs code before a page is found.
