---
title: Connect Shopify
summary: Sell Harbourstone's bottlings from a Shopify store of your own, in place of its sample shop.
order: 16
start: harbourstone
feature: selling-with-shopify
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

Open `.env` in the site's folder and add these lines, with your store's name, the storefront's private token and the reading app's client ID and secret.

```text
SHOPIFY_STORE=your-store
SHOPIFY_STOREFRONT_TOKEN=your-storefront-private-token
SHOPIFY_CLIENT_ID=your-reading-app-client-id
SHOPIFY_CLIENT_SECRET=your-reading-app-client-secret
```

> With all four set, the site sells from your store; with any missing, from the sample. Keep `.env` out of git: it holds the site's secrets.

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
