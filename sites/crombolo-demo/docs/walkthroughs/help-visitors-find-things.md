---
title: Help visitors find things
summary: See what visitors searched for and didn't find, and teach the search other words for it.
order: 39
start: your-first-site
feature: search
way: command-line
pair: help-visitors-find-things-in-the-back-office
---

Visitors don't always use your words. You will see what they search for, and make *rolls* find what you call something else.

## See what they search for

### Search as a visitor

Your site has no search box yet, so ask as an app would, twice.

```sh
curl "http://localhost:8080/crombolo/delivery/api/v2/search?term=rolls"
curl "http://localhost:8080/crombolo/delivery/api/v2/search?term=rolls"
```

> You'll see `"total":0`: nothing on the site says *rolls*.

### Read the list

Searches are counted within about 15 seconds.

```sh
bunx crombolo site-searches list
bunx crombolo site-searches list --nothing-found
```

> You'll see `rolls`, how many times, and `nothing found`. Only the words are kept, never who searched.

## Teach it other words

### Start Typesense

The search built into Crombolo has no synonyms. [Typesense](https://typesense.org) has, and also forgives spelling. Start one in Docker.

```sh
docker run -d --name riverside-search -p 8108:8108 \
  typesense/typesense:30.2 --data-dir /tmp --api-key riverside
bun add @crombolo/typesense
```

Tell the site about it in `.env`:

```sh .env
TYPESENSE_URL=http://localhost:8108
TYPESENSE_KEY=riverside
```

and in its configuration, keeping anything already there.

```ts crombolo.config.ts
import { defineConfig } from '@crombolo/crombolo'
import { typesenseSiteSearch } from '@crombolo/typesense'

export default defineConfig({
  siteName: 'Riverside Bakery',
  search: {
    site: () =>
      typesenseSiteSearch({ url: process.env.TYPESENSE_URL, key: process.env.TYPESENSE_KEY }),
  },
})
```

```sh
bunx crombolo restart
```

> You'll see `the new server is serving`. It fills the new search with your pages by itself, in a few seconds.

### Add the words

```sh
bunx crombolo synonyms add rolls home --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
bunx crombolo synonyms check
```

> You'll see `added    rolls, home`, then `Typesense holds the same synonyms.` If it says `missing`, check again in a few seconds.

### Search again

```sh
bunx crombolo search rolls
```

> You'll see the home page, though it doesn't say *rolls*.

### Change your mind

```sh
bunx crombolo synonyms update rolls --add buns --workspace "My changes" --new
bunx crombolo synonyms remove rolls --yes --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes --accept-lossy file-removed
```

> You'll see the words `saved`, then `removed`.

### Where next

[The search commands](/docs/reference/command-line/content/#synonyms-add) keep words for one language alone.
