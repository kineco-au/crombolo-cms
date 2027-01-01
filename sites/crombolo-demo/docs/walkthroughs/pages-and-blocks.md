---
title: Pages and blocks
summary: Give a page a list of blocks editors can add to, and put a second page beneath the first.
order: 2
start: your-first-site
feature: blocks
way: command-line
---

Blocks are the pieces a page is built from. You will make one, let a page hold a list of them, and write the views that show it.

## Set it up

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Make a block

Add a highlight block with a heading, as a piece that can go on any page.

```sh
bunx crombolo types new data-type shortText --editor textstring --max-chars 80 \
  --workspace "My changes" --new
bunx crombolo types new content-type highlight --element --name Highlight --no-view \
  --workspace "My changes" --new
bunx crombolo types property add highlight heading --type shortText --name Heading \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see each command say what it added: a data type, then the element type "Highlight", which gains "heading".

### Put blocks on the page

Give the page a list of blocks, and let pages sit beneath it.

```sh
bunx crombolo types new data-type pageBlocks --editor block-list --block highlight \
  --workspace "My changes" --new
bunx crombolo types property add contentPage blocks --type pageBlocks --name Blocks \
  --workspace "My changes" --new
bunx crombolo types update contentPage --allow-child contentPage --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `The content type "Page" gains "blocks"`, then that it allows page beneath it.

## Show it

### Make the views

Write a view for the block.

```sh
bunx crombolo components new --block highlight --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `created components/content-types/highlight.tsx`.

### Show the blocks

Change the two views so the page shows its blocks, and the block its heading.

```tsx components/content-types/contentPage.tsx
import { Blocks, type PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model }: PageProps<typeof contentPage>) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        <Blocks items={model.value('blocks')} />
      </body>
    </html>
  )
}
```

```tsx components/content-types/highlight.tsx
import type { BlockProps } from '@crombolo/crombolo'
import type { highlight } from './highlight.type.ts'

export default function HighlightBlock({ content }: BlockProps<typeof highlight>) {
  return <h2 class="highlight">{content.text('heading')}</h2>
}
```

> You'll see nothing yet: the views are checked when the site starts.

### Start the site

Start the site again, with a new password to note.

```sh
bun start
```

> You'll see `Crombolo is running`. The home page at <http://localhost:8080/> has no blocks yet.

## Fill it in

### Add a block and a page

In the back office, open **Home** and choose **Edit in workspace**. Under **Blocks**, choose **Add Highlight**, then **Highlight**, write the heading *Sourdough, baked daily* and choose **Create**. Choose **Save**. Then open the actions beside **Home** in the tree, choose **Create**, then **Page**. Name it *Visit us*, give it the title *Visit us*, and choose **Save**. Choose **Publish** beside the workspace's name, then **Publish** on the page that opens: both go live together.

> You'll see the home page at <http://localhost:8080/> with its highlight, and the new page at <http://localhost:8080/visit-us>. `bunx crombolo site show` lists everything the site holds.

### Where next

[Content types](/docs/guides/schema-as-code/) covers every kind of field, and [Content files](/docs/guides/content-files/) keeps pages as files in your repository.
