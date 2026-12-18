# Translation

Pages and dictionary items sent for translation, and what comes back reviewed before it
counts (story 585). The site records what each text was translated from, so a later change to
the source shows which languages are behind. A job goes out as an XLIFF file and comes back
into a workspace. Sending through a translation service is story `600`.

## What is behind

A page's source is the site's default language, unless its job named another. Each other
language of a page is one of these, on the page's Info tab and in `crombolo translation status`:

- **Up to date:** every text was translated from what the source says now.
- **Behind:** the source has texts that are new or changed since, each named.
- **Not translated**, or **not tracked** where the page is in that language but nothing
  records what it was translated from.

Merging a job's workspace records its texts. A translation made by hand is recorded with
**Mark up to date**, or `crombolo translation mark <page> --language <iso>`.

What is compared is a hash of each source text, in `translation_source`. So:

- A block that was only moved or removed in the source doesn't show as behind.
- Undoing a merge doesn't undo the record: the language still says it is up to date.

## What is sent

- **The texts of a page:** its name, text boxes, text areas, Markdown, rich text, lists of
  lines, the names of links, and the same inside its blocks, to any depth.
- **Never** pickers, tags, settings, keys or layout. A rich text's tags are codes in the file,
  so a translator sees the words and can move the formatting with them.
- **A dictionary item** is one text.

A page sends only the texts that are new or changed since they were last translated, so
wording corrected by hand stays. The whole page goes when asked for: "Text that is already
up to date too", or `--all`.

Each language is a job of its own, with its own file, workspace and merge, since an XLIFF 2.0
file holds one target language and languages come back at different times. A job holds up to
2,000 pages and dictionary items. A page already out in a language isn't sent into it again;
it is named with the reason, as is one with nothing to send.

## What comes back

Uploading the file, or `crombolo translation import <file>`, opens a workspace owned by
whoever sent the job, with whoever uploaded it as a member. Each page has the language as a
draft there, and the dictionary items are in the workspace's dictionary.

- **Nothing is in Shared** until that workspace is merged, and nothing is live until it is
  published. It is read, corrected, previewed and merged as any other is
  ([`workspaces.md`](workspaces.md)).
- **A text that doesn't fit is named with its reason** and the rest are kept: its block has
  been deleted, its formatting was lost, or it wasn't translated. A value the page's type
  refuses is kept and named.
- **A language takes the source's blocks,** in the source's order. A block new to it takes its
  pictures and settings from the source.
- **A file nothing can be used from changes nothing,** and a file for another job is refused.
- **A source changed since it was sent** is flagged on the job and on the page. What comes back
  is still taken, and the language shows as behind after the merge.

A merge closes the job. Discarding the workspace puts the job back to waiting, so another
file can be uploaded. Several languages' workspaces merge one after the other, even where
they share a block list or a dictionary item; merging them together as one can be refused.

## Who may do what

- **Sending** needs Content and the right to read each page, and to work in each language.
  Dictionary items need Translation or Settings.
- **Taking a file back** also needs the right to change each page. A page the person may not
  change is named and left out.
- **A job is seen** by whoever sent it, by administrators, and by anyone who could have sent it.
- **A CI job** can't do any of it.

Translation needs workspaces: with `CROMBOLO_WORKSPACES=false` sending is refused. A site whose
content is locked takes no jobs; they are sent from the site where its content is made.

In the back office it is there once the site has a second language: on a page's Info tab, in
the menu of a page or dictionary item, on pages chosen in a list, and on the Translations
screen under Content and under Translation.

## From the command line

`crombolo translation status`, `send`, `list`, `show`, `cancel`, `export`, `import`, `merge`
and `mark`, in a site folder or with `--profile` ([`cli/commands.md`](cli/commands.md)). Review
is `crombolo workspace`'s own commands; `translation merge` merges a job's workspace as
`workspace merge` does.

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
```

## How it is built

- `packages/content/src/translation-units.ts`: a page to its texts, and back. Pure.
- `packages/transfer/src/xliff.ts`, over `xml.ts`: a job to XLIFF 2.0, and back.
- `packages/data/src/repositories/translation-jobs.ts`: `translation_source`,
  `translation_job` and `translation_job_item`. A merge settles the job in its own transaction.
- `packages/server/src/translation.ts`: the rules above. `translation-routes.ts` serves them to
  the back office and to the remote protocol alike.
- `packages/backoffice-host/plugin/translation*.js`: the screens.
