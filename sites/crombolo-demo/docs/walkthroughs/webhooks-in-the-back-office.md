---
title: Webhooks in the back office
summary: Tell another service whenever a page is published.
order: 9
start: your-first-site
feature: webhooks
way: back-office
pair: webhooks
---

A webhook calls an address of yours when something changes on the site.

## Set it up

### Send a webhook

In the back office, open **Settings**, then **Webhooks**, and choose **Create**. Name it *Published*. Under **URL** give `https://example.test/hook`, under **Events** choose **Content Published**, and choose **Save**.

> You'll see the webhook in the list, **Enabled**. Its **Deliveries** list each call it makes.

### Where next

[Users and groups](/docs/guides/users-and-groups/#webhooks) covers sending a secret with each call, and choosing which pages count.
