# @crombolo/google-analytics

Google Analytics for a [crombolo](https://github.com/kineco-au/crombolo-cms) site: its tag on every
published page once the visitor agrees, and each page's figures and the most viewed in the back
office.

```sh
bun add @crombolo/google-analytics
```

```ts
// crombolo.config.ts
import { defineConfig } from '@crombolo/crombolo'
import { googleAnalytics } from '@crombolo/google-analytics'

export default defineConfig({
  analytics: { tools: [googleAnalytics({ key: process.env.GOOGLE_ANALYTICS_KEY })] },
})
```

- The measurement ID and the property ID are given in Settings, Analytics, or with
  `crombolo analytics set --tool google-analytics`.
- `GOOGLE_ANALYTICS_KEY` is a service account's key, as Google's JSON or as base64 of it, for an
  account that is a Viewer of the property. Without one the tag still counts.
- Nothing is fetched from Google, sent to it or kept in its cookies until the site's banner calls
  `crombolo.analytics.allow()`.
- In a single-page app or Next.js, turn off *Page changes based on browser history events* in the
  data stream's enhanced measurement, or each change of page is counted twice.

The steps, from the Google Cloud project to the first figures, are in the site's docs:
`docs/analytics.md`.
