---
title: Use your content in an app
summary: Read published pages as data from an app, and choose who may.
order: 42
start: your-first-site
feature: content-for-apps
way: command-line
---

Everything you publish can be read as data too, by a phone app, a screen in the shop or another site.

## Read it

### Ask for the home page

```sh
curl "http://localhost:8080/crombolo/delivery/api/v2/content/item/"
```

> You'll see the home page as data: its `name`, its address, and its `title` under `properties`.

### Ask for the pages below it

```sh
curl "http://localhost:8080/crombolo/delivery/api/v2/content?fetch=children:/"
```

> You'll see a `total`, then each page. Drafts are never included.

## Choose who may read it

### Ask for a key

Anyone can read what is already public on your site. To let in only your own apps, add two lines to `.env`, with a long key of your own.

```sh .env
CROMBOLO_DELIVERY_API_PRIVATE=true
CROMBOLO_DELIVERY_API_KEY=<a long key of your own>
```

```sh
bunx crombolo restart
```

> You'll see `the new server is serving`. The site itself is still open to everyone.

### Read it with the key

```sh
curl -i "http://localhost:8080/crombolo/delivery/api/v2/content/item/"
curl -H "Api-Key: <your key>" "http://localhost:8080/crombolo/delivery/api/v2/content/item/"
```

> You'll see `401` without the key, and the page with it. Keep the key on a server: anyone can read what is in a phone app or a web page.

### Take the key away

Change the key in `.env` and restart: the old one stops working. Remove both lines to open the content to everyone again.

### Where next

[Harbourstone with Next.js](/docs/walkthroughs/harbourstone-with-nextjs/) builds a whole site this way.
