---
title: Connect Google Analytics
summary: Count visits with Google Analytics, and see the figures beside your pages.
order: 35
start: your-first-site
feature: insights
way: command-line
pair: connect-google-analytics-in-the-back-office
---

You will connect a site to Google Analytics. You need a Google Analytics property of your own; the IDs here are examples.

## Count visits

### Add it to the site

```sh
bun add @crombolo/google-analytics
```

Name it in the site's configuration.

```ts crombolo.config.ts
import { defineConfig } from '@crombolo/crombolo'
import { googleAnalytics } from '@crombolo/google-analytics'

export default defineConfig({
  siteName: 'Riverside Bakery',
  analytics: { tools: [googleAnalytics({ key: process.env.GOOGLE_ANALYTICS_KEY })] },
})
```

Keep anything else your configuration already has.

> You'll see `installed @crombolo/google-analytics`, with its version.

### Connect your property

In Google Analytics, find the *Measurement ID* of your web stream and the *Property ID*. Give both.

```sh
bunx crombolo analytics set --tool google-analytics \
  --value measurement=G-ABC123DEF4 --value property=123456789
```

> You'll see `Google Analytics: connected`, and `counts with  Google Analytics`.

> **Nobody is being counted?** Visits count only once a visitor agrees in the site's cookie banner.

## See the figures

### Give the site a key

Figures need a key that lets the site read your property.

- In the [Google Cloud console](https://console.cloud.google.com), make a project and turn on the **Google Analytics Data API**.
- In that project, make a **service account**, and a JSON key for it. A file is downloaded.
- In Google Analytics, under **Property access management**, add the service account's e-mail address as a **Viewer**.
- Put the whole of the file in `.env` as `GOOGLE_ANALYTICS_KEY`, on one line, then delete the file. Never put it in your repository.

```sh
bunx crombolo restart
bunx crombolo analytics check
```

> You'll see `Connected`. Without a key it adds `Figures need a service account key.`

### Read them

```sh
bunx crombolo analytics top --days 7
bunx crombolo analytics page /
```

> You'll see the most viewed pages, then the home page's views and visitors against the period before. Google takes a day or two to work out new figures.

### Where next

[The analytics commands](/docs/reference/command-line/content/#analytics-leave-out) also leave a website out of the count.
