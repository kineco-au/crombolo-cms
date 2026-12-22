---
title: Webhooks
summary: Tell another service whenever a page is published.
order: 9
start: your-first-site
feature: webhooks
way: command-line
pair: webhooks-in-the-back-office
---

A webhook calls an address of yours when something changes on the site.

## Set it up

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Send a webhook

Tell another service whenever a page is published.

```sh
bunx crombolo webhooks new published --url https://example.test/hook --event content-published
```

> You'll see `added the webhook "published"`. `bunx crombolo webhooks events` lists the other events.

### Where next

Start the site again with `bun start`. [Users and groups](/docs/guides/users-and-groups/#webhooks) covers sending a secret with each call, and choosing which pages count.
