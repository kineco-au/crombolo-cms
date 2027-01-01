# Values per environment

A property may have a value for each copy of the site, beside its shared value
(story `387`): a production API address, a banner only staging shows. Each copy serves
its own environment's value where there is one, and the shared value otherwise.

## Which environment a copy is

- **`CROMBOLO_ENVIRONMENT`** (`environment` in `crombolo.config.ts`) names it: `local` in
  development, `production` otherwise. `remote.environment` defaults to it.
- **The environments that exist** are the schema's, so every copy edits the same set:

  ```ts
  // schema/schema.ts
  export const settings = siteSettings({
    version: '1.2.0',
    environments: ['staging', 'production'],
  })
  ```

- `GET <backoffice>/crombolo/api/environment-values` answers
  `{ current, names, readOnly }`.

## A property that varies by environment

```ts
apiAddress: { type: textstring, name: 'API address', variesByEnvironment: true },
```

- **Stored** as `property_value.environment` (migration 089) beside language and segment,
  null for the shared value. The shared value is optional: an environment with no value
  of its own, and no shared one, reads the property as empty.
- **Rendering, the Delivery API and templates** read the property as they always have and
  get the current environment's value (`forEnvironment` in `@crombolo/core`), the
  published cache, drafts, previews and a workspace's site alike.
- **The editor** edits the shared value in the field. "Values per environment" in the
  field's actions opens the others: one row per environment, the current one marked, and
  any value kept for an environment the site no longer names, to remove. A save of the
  page from the editor keeps each environment's value; one set in the dialog is saved as
  an edit of the page and shows once the page is published.
- **In a workspace** (story `1009`) the dialog shows and sets the page's values as the workspace has them, for the
  fields its own copy of the type varies by environment. Main's stay as they are until it is published. Each is listed in
  what the workspace changes, is reverted with its publish, and is asked about where Main has been given another since.
  No command was added: `crombolo content update --workspace` already did this.
- **Not for secrets.** Every value is on every copy of the site and in every change: keep
  anything that must not be read in the site's own settings.

## Moving between copies

Every environment's value travels with the others: a change (`changes.md`) and a content
bundle carry each one, so every copy holds the same set and the change shows
"production" beside its value. A copy can refuse to set its own values here, taking them
only by a change: `CROMBOLO_ENVIRONMENT_VALUES_READONLY=true`, or `CROMBOLO_CONTENT=locked`
(story `388`).

## From the command line and content files

- `crombolo content update /Home --set apiAddress@production=https://api.example.com`, and
  `--unset apiAddress@production` to clear it.
- A content file: `'apiAddress@production': 'https://api.example.com'` in `values`,
  beside the shared `apiAddress`. `crombolo content export` writes each environment's value this way, for pages, media and
  Library items (story `982`).
- An import compares each environment's value by itself, and is answered for one with
  `--resolve <key>/apiAddress@production=keep-local` ([`content-transfer.md`](content-transfer.md#resolutions)). A replace takes
  away a value the file lacks.
- A block's own properties have no value for each environment: a property that holds blocks may have one, of all of its blocks.

## Turning it on and off

Turning it on keeps a property's values as its shared value. Turning it off keeps the
shared value and drops each environment's own: a lossy change
(`property-environments-dropped`, story `382`) that a publish refuses until it is accepted.
An environment taken out of `names` keeps its values, shown as belonging to an
environment the site no longer has until they are removed.
