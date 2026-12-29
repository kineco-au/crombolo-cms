# Translation

Pages and dictionary items sent for translation, and what comes back reviewed before it
counts (story 585). The site records what each text was translated from, so a later change to
the source shows which languages are behind. A job goes out as an XLIFF file and comes back
into a workspace; or it goes to the translation service the site names, such as DeepL, and comes
back into a workspace by itself (story 600).

## What is behind

A page's source is the site's default language, unless its job named another. Each other
language of a page is one of these, on the page's Info tab and in `crombolo translation status`:

- **Up to date:** every text was translated from what the source says now.
- **Behind:** the source has texts that are new or changed since, each named.
- **Not translated**, or **not tracked** where the page is in that language but nothing
  records what it was translated from.

Publishing a job's workspace records its texts. A translation made by hand is recorded with
**Mark up to date**, or `crombolo translation mark <page> --language <iso>`.

What is compared is a hash of each source text, in `translation_source`. So:

- A block that was only moved or removed in the source doesn't show as behind.
- Undoing a publish doesn't undo the record: the language still says it is up to date.

## What is sent

- **The texts of a page:** its name, text boxes, text areas, Markdown, rich text, lists of
  lines, the names of links, and the same inside its blocks, to any depth.
- **Never** pickers, tags, settings, keys or layout. A rich text's tags are codes in the file,
  so a translator sees the words and can move the formatting with them.
- **A dictionary item** is one text.

A page sends only the texts that are new or changed since they were last translated, so
wording corrected by hand stays. The whole page goes when asked for: "Include text with up to
date translation", or `--all`.

Each language is a job of its own, with its own file, workspace and publish, since an XLIFF 2.0
file holds one target language and languages come back at different times. A job holds up to
2,000 pages and dictionary items. A page already out in a language isn't sent into it again;
it is named with the reason, as is one with nothing to send.

## Sending a job

**New translation job** opens it: on the Translations list, a page's Translation box, and the
actions menu of a page, of pages chosen in a list, and of a dictionary item. It is a view of its
own under Translations, not a dialog, at `dashboard/translations/new` in Content (Translation for
a dictionary item); started from pages it is at `new/pages/<keys>`, and from a dictionary item at
`new/dictionary/<key>`, so the address opens it as it was. Two tabs:

- **Options**, first: **Send to**, the service or "A file", only where the site names a service;
  **Languages**, only those offered for the way chosen; **Share with**, people and user groups,
  chosen with the back office's own pickers; and **What to send**: "Include text with up to date
  translation", and "The whole dictionary" when started from the list.
- **Pages**: the site's tree, its branches opened and closed, a page ticked to send it, "Include the
  pages below those chosen", and what is chosen beside it. Its count is on the tab. Started from a
  page, or pages, they are ticked; from the list, none is.

**Cancel** goes back to where it was opened from. **Send** makes a job for each language and goes
to the list with the first open, what was not sent named above it. `crombolo translation send`
does the same.

### Main as it is sent

A job is shared with people and user groups as it is sent; they are members of its workspace
from the start, whether what comes back is uploaded or comes from a service, so they see it in
their workspaces and can review and publish it. The job says whom it is shared with, on the list and
in `translation show`, and they can open it there.

The last choice for each language is offered the next time it is chosen, so German jobs keep
going to German editors until that is changed. It is kept for the whole site, one `key_value` row
for each language (`crombolo:translation:share:<iso>`), each person and group by key; one no
longer there is left out. With several languages chosen, the job starts shared with all their last
choices. `crombolo translation send --share <who>` (repeatable) names each by e-mail, username or
name, or a group by alias or name; one that names nobody, or more than one, is refused. Left out,
each language's last choice is used.

### Previewing a page you were sent

Story 1003. Drafts and previews ask for *Pages*, as opening a page does. A translator without it may preview a page
while it is in a job that is waiting or in review and is shared with them, or with a group of theirs:

- **Preview,** beside the page in the job, shows the page's draft in Main, which is what was sent. The draft is shown as it is now:
  *Changed since* says when its text is no longer what was sent.
- **Preview translation,** once it is back, shows it in the job's workspace.
- **Only that page,** never one above it, below it or linked from it, beyond what any visitor sees. Their start folder and *Read* are asked too.
- **Until the job is done or cancelled,** or no longer shared with them. It is asked on every request, so a link made before stops too.
- **Only the preview.** The page doesn't open, and its history, comments and analytics stay closed.

A site that wants its translators to see every page gives the group *Pages*. From the command line `translation show` says which pages may be
previewed (`mayPreview`). No command was added. `packages/server/src/page-previews.ts` decides it.

### In the Inbox

A job back for review, from a service or a file, is in the Inbox of whoever sent it and everyone it
is shared with, people and the members of its groups, under **For you** and the **Translations**
pill: "Back from DeepL to review: 3 pages, 1 text that did not fit", or "Back to review: …" from a
file. Opened, it says where it came from and when, who sent it and whom it is shared with, the
pages, each changed since it was sent and what did not fit, and **Review in its workspace**. Once
the job is published, discarded or cancelled it moves to **Done**. **Everything** lists every job that
came back that the reader may open. `crombolo inbox --kind translation` lists them too
([`workflows.md`](workflows.md), "The Inbox").

## What comes back

Uploading the file, or `crombolo translation import <file>`, opens a workspace owned by
whoever sent the job, with whoever uploaded it as a member. Each page has the language as a
draft there, and the dictionary items are in the workspace's dictionary.

- **Nothing is in Main,** nor live, until that workspace is published: the language goes live with it
  (story `793`), unless it was taken down. It is read, corrected, previewed and published as any other is
  ([`workspaces.md`](workspaces.md)).
- **A text that doesn't fit is named with its reason** and the rest are kept: its block has
  been deleted, its formatting was lost, or it wasn't translated. A value the page's type
  refuses is kept and named.
- **A language takes the source's blocks,** in the source's order. A block new to it takes its
  pictures and settings from the source.
- **A file nothing can be used from changes nothing,** and a file for another job is refused.
- **A source changed since it was sent** is flagged on the job and on the page. What comes back
  is still taken, and the language shows as behind after the publish.

A publish closes the job. Discarding the workspace puts the job back to waiting, so another
file can be uploaded. Several languages' workspaces publish one after the other, even where
they share a block list or a dictionary item; publishing them together as one can be refused.

## Through a service

A site names one translation service in `crombolo.config.ts`, and jobs can then be sent to it
instead of out as a file. Unset, nothing of a service shows anywhere: jobs go out as files.

```ts
import { deepl } from '@crombolo/deepl'

export default defineConfig({
  translation: deepl({ key: process.env.DEEPL_API_KEY }),
})
```

`crombolo translation set --key <key>` (or `--stdin`) writes `DEEPL_API_KEY` into the site's `.env`
and never prints it; a hosted site's comes from its host. A running site takes it up when it
restarts. The site is checked as it starts: something named as `translation` that is not a
connector stops it, naming what is wrong.

- **Sending** offers the service beside a file, named by the service ("DeepL"), with only the
  languages it translates into from the site's default one. A language it does not offer is refused
  when the job is sent. `crombolo translation connector` names the service and its languages.
- **Nobody waits on it.** Sending records the job as waiting and queues a background job, on the
  node that runs them, that asks the service; the editor's request never calls it. DeepL, which
  answers at once, goes the same way.
- **What comes back is taken as a file's is,** by the same code: a new workspace for the job, owned
  by whoever sent it, each page's language a draft there, the dictionary's words in its dictionary,
  and what does not fit named on the job. It is taken as whoever sent it, so their rights apply; one
  who can no longer sign in stops the job, saying so.
- **A job sent to a service can still take a file**: **Upload translation** sits beside **Try
  now** while it waits.
- **Where it came from shows:** "In review, from DeepL", "Done, from DeepL"; a file's says nothing
  more. While a job is in review, its state on the list is the way into its workspace, its row open
  or not.

### How a job waits

The Translations screen and `crombolo translation show` say why a job waits: "Waiting for DeepL",
the service's own words ("DeepL is busy."), or that it stopped.

- **A failure is tried again** after 1, 5 and 30 minutes, then every hour.
- **After a day of failing** it stops being tried and says so, still waiting. **Try now**, or
  `crombolo translation collect <job>`, asks again at once and starts the day again; or it is
  cancelled. The day runs from the first failure of an unbroken run, so for a service that answers
  at once it is the day after it was sent.
- **A slow service** (`submit` and `collect`, below) is given the job once, then asked for it on the
  same schedule, hourly after the first half hour. Its "not yet" is not a failure: it is asked
  every hour for as long as it takes, until it answers or the job is cancelled. Only failures
  count toward the day.
- **Cancelling** a waiting job stops it being asked; a try already queued finds it closed and does
  nothing.
- **Discarding** what came back puts the job back to waiting, saying so, and it is not asked again by
  itself: Try now asks again, or a file is uploaded.
- **Try now** in the back office queues a try, so even that request never waits on the service.
  `translation collect` from the command line makes the try itself and answers what came of it:
  the job in review, still waiting with the service's word, or, when the service failed, exit code
  9 (`unavailable`) with its reason.
- Each try is a background job of its own (`crombolo:core`, `translation.service`), shown with the
  site's other jobs.
- **A try cut off as its node stopped** (story 965) is taken up by the next node to run jobs. One
  that hadn't reached the service, or was asking a slow one for a job it already had, is made
  again a little later, up to five in a row. Where the service had been given the job and hadn't
  answered, it may have it and may charge for it, so the job stops being tried and says so: Try
  now sends it again. A connector is given the job's `id`, the same on every try, by which a
  service can tell a repeat.
- **What a service answered is kept until it is all in place,** so a node that stops, or a fault,
  while the workspace is filled costs no second translation. A workspace begun is gone on with.
  `translation collect` stopped as it runs is not taken up: collect it again.

### DeepL

`@crombolo/deepl` translates through DeepL's v2 API. Nothing is asked of DeepL until a job is sent
or its languages are asked for, and only with the key the site's config gives it: the environment is
never read by the package itself.

- **Rich text** is sent with DeepL's HTML tag handling, so its tags come back as they were and only
  the words between them are translated; every other text is sent as plain text.
- **Languages:** a source is its language alone (`en-US` is `EN`); a target is the variant where
  DeepL needs one: `en-US` and `en` are `EN-US`, other English `EN-GB`; `pt-BR` is `PT-BR`, other
  Portuguese `PT-PT`; `zh-TW`, `zh-HK` and `zh-Hant` are `ZH-HANT`, other Chinese `ZH-HANS`;
  Spanish outside Spain `ES-419` where DeepL has it; every other language is its language alone.
  What DeepL offers is asked of `/v2/languages` and kept for an hour.
- **A key ending `:fx`** is a Free plan's, sent to `api-free.deepl.com`; any other goes to
  `api.deepl.com`. It is sent as `Authorization: DeepL-Auth-Key`, and never written to a log or
  an error.
- **Its refusals** are the reason the job waits: a key DeepL refuses (403), the key's allowance used
  up (456), DeepL busy (429) or not answering (5xx), each tried again on the schedule above.
- Texts go 50 to a request, under DeepL's 128 KiB limit. No glossary is used yet.

### The sample service

`@crombolo/translation-sample`'s `sampleTranslation()` marks each text with its language,
`[de-DE] Harbour`, keeping rich text's tags. It is for trying a service out and for the suite, which
makes it slow, failing, or a slow service whose texts are ready only when it says.

### Writing a connector

A connector is the one interface a service is reached through, exported from `@crombolo/crombolo`.
It is held to 1.0's compatibility promise ([`api.md`](api.md)): it changes only in a major release,
so it was designed for a slow service, such as a translation agency, before one was built on it.

```ts
interface TranslationConnector {
  readonly name: string                 // shown to editors: "DeepL"
  readonly timeoutMs?: number           // each call's bound; a minute when unset
  languages(call: TranslationCall): Promise<TranslationLanguages>
  // Either, for a service that answers at once:
  translate?(order: TranslationOrder, call: TranslationCall): Promise<TranslationResult>
  // or, for one that takes longer than a request:
  submit?(order: TranslationOrder, call: TranslationCall): Promise<TranslationSubmitted>
  collect?(id: string, call: TranslationCall): Promise<TranslationCollected>
}

interface TranslationCall { signal: AbortSignal }
interface TranslationLanguages {
  from: string[]                        // BCP 47: `en` offers every English culture
  to: string[]
  pairs?: Array<{ from: string; to: string }>  // only these, where not every pair is offered
}
interface TranslationOrder {
  id: string                            // Crombolo's id for the job, the same on every try
  name: string
  from: string                          // the site's cultures, as the site names them
  to: string
  texts: TranslationText[]
}
interface TranslationText {
  id: string
  kind: 'text' | 'html'                 // html: keep the tags, translate the words between them
  text: string
  context: string                       // where it is, for a translator: `About us › Title`
}
interface TranslationResult { texts: TranslatedText[] }   // { id, text }; one left out was not translated
interface TranslationSubmitted { id: string }             // the service's id, `collect` is given it
type TranslationCollected =
  | { ready: false; says?: string }     // shown as why the job waits
  | { ready: true; texts: TranslatedText[] }
```

- **One way, not both:** `translate`, or `submit` and `collect`. `translationConnectorProblems`
  says what is wrong with one, and the site refuses to start with it.
- **Every call is bounded** (`boundedTranslation`): it is given a signal that fires when its time
  runs out, and is given up then whether or not it honours it. A call that throws or runs over is a
  `TranslationError`, whose message is shown as the reason the job waits, so write it for an
  editor and never put a secret in it.
- **Languages are matched** to the site's cultures by `offeredTag`: the same tag, or the culture's
  language alone. The connector is given the site's cultures as they are and maps them to its own.
- **A text left out** of what comes back is named on the job as not translated; the rest are kept.
- What may be added in a minor release is optional: a new optional call, or a new field in an
  order. Cancelling at the service, and glossaries, are not in it yet.

## Who may do what

- **Sending** needs Content and the right to read each page, and to work in each language.
  Dictionary items need Translation or Settings.
- **Taking a file back** also needs the right to change each page. A page the person may not
  change is named and left out.
- **A job is seen** by whoever sent it, whom it is shared with, administrators, and anyone who
  could have sent it. The same people may cancel it, and ask its service for it now.
- **A page in a job** can be previewed by whom it is shared with; see "Previewing a page you were sent".
- **A CI job** can't do any of it.

Translation needs workspaces: with `CROMBOLO_WORKSPACES=false` sending is refused. A site whose
content is locked takes no jobs; they are sent from the site where its content is made.

In the back office it is there once the site has a second language: on a page's Info tab, in
the menu of a page or dictionary item, on pages chosen in a list, on the Translations
screen under Content and under Translation, and in the Inbox.

## From the command line

`crombolo translation status`, `send`, `list`, `show`, `cancel`, `export`, `import`, `publish`,
`mark`, `collect` and `connector`, in a site folder or with `--profile`, and `set`, in a site folder
only ([`cli/commands.md`](cli/commands.md)). Review
is `crombolo workspace`'s own commands; `translation merge` merges a job's workspace as
`workspace publish` does.

A job is named by its id, or by a page and `--to <iso>`: the one open job holding that page in
that language. Two such jobs are refused, naming both, so one is named by its id (story `640`).
`translation import <file>` reads the job from the file's `original="crombolo:<job>/<page>"`,
and refuses a file whose job is done or cancelled; a job named before the file must be the one
it names. `translation send --out <file>` writes the job's file at once, for one language: with
several, each is written by `export`, so no file name is made up.

```bash
crombolo translation send /news --to fr-FR --out news-fr.xlf
crombolo translation import news-fr.xlf
crombolo translation merge /news --to fr-FR --yes

crombolo translation connector
crombolo translation send /news --to de-DE --via service --share german-editors
crombolo translation collect /news --to de-DE
crombolo inbox --kind translation
```

## How it is built

- `packages/content/src/translation-units.ts`: a page to its texts, and back. Pure.
- `packages/transfer/src/xliff.ts`, over `xml.ts`: a job to XLIFF 2.0, and back.
- `packages/data/src/repositories/translation-jobs.ts`: `translation_source`,
  `translation_job` and `translation_job_item`. A publish settles the job in its own transaction.
- `packages/server/src/translation.ts`: the rules above; `place` takes what came back, from a file
  or a service, and `attempt` is one try at a service. `translation-routes.ts` serves them to the
  back office and to the remote protocol alike, the service's under the `translation-service`
  capability.
- `packages/core/src/translation-connector.ts`: the connector, its check and its bound.
- `packages/deepl`, `packages/translation-sample`: the connectors.
- Migration 136 adds to `translation_job` the service it went to, the service's id for it, why it
  waits, its tries, its next try, since when it has failed and when it stopped; and, for any job,
  whom it is shared with (`shared_with`, JSON) and when it last came back (`returned_at`).
- `packages/server/src/inbox.ts` lists the jobs back for review as the `translation` kind, from
  `translations.inbox`; a job coming back, and one leaving review, tell the Inbox it changed.
- `packages/backoffice-host/plugin/translation*.js`: the screens. `translation-screen.js` is the
  dashboard, routing the list (`translation-dashboard.js`) and New translation job
  (`translation-new-job.js`); `translation-nav.js` goes between them.
