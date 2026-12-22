---
title: Connect Shopify
summary: Sell Harbourstone's bottlings from a Shopify store of your own, in place of its sample shop.
order: 19
start: harbourstone
feature: selling-with-shopify
way: command-line
---

Harbourstone's shop sells from `catalogue.ts`, a sample catalogue. You will make a Shopify store, stock it from that same file, and point the site at it. You need a Shopify account: a free development store, from Shopify's Dev Dashboard, will do.

## Set up the store

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### See what it sells

The shop sells what `catalogue.ts` names. Check it against the sample shop, changing nothing.

```sh
bunx crombolo commerce stock catalogue.ts --dry-run
```

> You'll see `Sample, held in memory`, as no store is set up yet, then each product `unchanged`, `14 products: 0 created, 0 updated, 14 unchanged.` and `Nothing was changed (--dry-run).`

### Make a store

In Shopify's Dev Dashboard, make a development store whose currency is Australian dollars, the catalogue's.

> You'll see the new store in the Dev Dashboard. Its name is the part of its address before `.myshopify.com`.

### Add the Headless channel

From Shopify's App Store, add the Headless channel to the store, and create a storefront in it. The site reads products through it, so do this before stocking the store.

> You'll see the storefront's tokens. Keep its private token: the site reads the store with it.

### Make an app that reads

In the Dev Dashboard, make an app with the scopes `read_products`, `read_inventory` and `read_publications`, and install it on the store. The site reads the store with it.

> You'll see the app's client ID and client secret. Keep both.

### Make an app that writes

Make a second app, with the scopes `write_products`, `write_inventory` and `write_publications`, and install it on the store too. Only you use it, to stock the store: the site never needs it.

> You'll see its client ID and client secret. Keep both, apart from the first app's.

## Connect the site

### Tell the site about the store

Write the store's name, the storefront's private token and the reading app's client ID and secret into the site's `.env`.

```sh
bunx crombolo commerce set --store your-store \
  --storefront-token your-storefront-private-token \
  --client-id your-reading-app-client-id --client-secret your-reading-app-client-secret
```

> You'll see `Set SHOPIFY_STORE, SHOPIFY_STOREFRONT_TOKEN, SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET in .env.` Every other line of `.env` is kept. Keep `.env` out of git: it holds the site's secrets.

> **Rather keep the secrets out of your terminal's history?** Leave out `--storefront-token` and `--client-secret`, add `--stdin`, and give the token and the secret on two lines.

### See what it sells from

Ask the store for its products, through the site's settings.

```sh
bunx crombolo commerce show
```

> You'll see `Shopify your-store.myshopify.com`, answering, with no products until you stock it: the site now sells from your store. One not answering says why: check the four settings.

### Check what it will add

Ask the store what stocking it would change, with the writing app, changing nothing.

```sh
bunx crombolo commerce stock catalogue.ts --dry-run \
  --client-id your-writing-app-client-id --client-secret your-writing-app-client-secret
```

> You'll see `Shopify your-store.myshopify.com:`, each product `created`, then `14 products: 14 created, 0 updated, 0 unchanged.` and `Nothing was changed (--dry-run).`

> **Rather keep the secret out of your terminal's history?** Set `SHOPIFY_WRITE_CLIENT_ID` and `SHOPIFY_WRITE_CLIENT_SECRET` in the terminal first, and leave out the two flags.

### Stock the store

Add the collections and products to the store, with their prices, stock and photographs, and publish them to the Headless channel.

```sh
bunx crombolo commerce stock catalogue.ts \
  --client-id your-writing-app-client-id --client-secret your-writing-app-client-secret
```

> You'll see each product `created`, the stock set for each of its sizes, then `14 products: 14 created, 0 updated, 0 unchanged.` Run it again and it changes nothing.

### Start it

Start the site, now selling from your store.

```sh
bun start
```

> You'll see `Crombolo is running`, and a new password under `Sign in with`.

### Where next

Open <http://localhost:8080/shop>: the same bottlings, with your store's prices and stock. Each bottling's page finds its product in your store by its handle, so no page needs changing. Add one to the cart and check out: the checkout is your store's own. A development store asks for its password first, under Online Store, Preferences, and takes test payments only: turn on "(for testing) Bogus Gateway" under Settings, Payments, and pay with card number 1.

To show a price or stock change at once, the store must be able to reach the site: once it has a public address, `bunx crombolo commerce connect --url` with that address subscribes it to the store's changes.
