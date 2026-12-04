/**
 * One site's types written twice, in TOML and in TypeScript (stories 496, 497):
 * the two are held to giving one model.
 */

export const TOML: Record<string, string> = {
  'schema/content-types/page-meta.toml': `[content-type]
alias = "pageMeta"
name = "Page meta"
icon = "icon-tag"

[[property]]
alias = "summary"
name = "Summary"
type = "textarea"
`,
  'schema/content-types/content-page.toml': `[content-type]
key = "0b5f3a52-7c1d-4e7a-9a0e-3c6d1f2b8a41"
alias = "contentPage"
name = "Content Page"
description = "A page of text"
icon = "icon-document"
allow-at-root = true
varies-by-culture = true
compositions = ["seoFields", "pageMeta"]
allow-children = ["contentPage", "blogPost"]
collection = "listViewContent"
since = "1.2.0"

[content-type.cleanup]
prevent = true
keep-all-newer-than-days = 7

[seo]
title = "title"

[[property]]
alias = "loose"
name = "Loose"
type = "trueFalse"

[[group]]
name = "Outside"

[[group.property]]
alias = "note"
name = "Note"
type = "textstring"

[[tab]]
name = "Content"
alias = "content"

[[tab.property]]
alias = "title"
name = "Title"
description = "Shown as the heading"
type = "textstring"
mandatory = true
mandatory-message = "A page needs a title"
varies-by-culture = true
site-search = "high"

[[tab.property]]
alias = "blocks"
name = "Blocks"
type = "pageBlocks"
label-on-top = true
searchable = false

[[tab.group]]
name = "More"

[[tab.group.property]]
alias = "ranking"
name = "Ranking"
type = "numeric"
default = 3
site-search = false
`,
  'schema/content-types/blog-post.toml': `[content-type]
alias = "blogPost"
name = "Blog Post"
folder = "blog/posts"
site-search = false

[[tab]]
name = "Content"

[[tab.property]]
alias = "title"
name = "Title"
type = "textstring"
`,
  'schema/content-types/site-settings.toml': `[content-type]
alias = "siteSettings"
name = "Site Settings"
site-settings = true
`,
  'schema/content-types/hero-block.toml': `[content-type]
alias = "heroBlock"
name = "Hero"
is-element = true
allow-in-library = true

[[property]]
alias = "heading"
name = "Heading"
type = "textstring"
`,
  'schema/data-types/page-blocks.toml': `[data-type]
alias = "pageBlocks"
name = "Page Blocks"
editor = "Umbraco.BlockGrid"
editor-ui = "Umb.PropertyEditorUi.BlockGrid"

[data-type.config]
gridColumns = 12
layouts = ["wide", "narrow"]

[[data-type.block]]
element = "heroBlock"
settings = "heroBlock"
label = "Hero: {=heading}"
allow-at-root = true
column-spans = [6, 12]
area-columns = 12

[data-type.block.row-span]
min = 1
max = 2

[[data-type.block.area]]
alias = "main"
column-span = 8
allow = ["heroBlock", { element = "heroBlock", max = 2 }, { group = "Text" }]
`,
  'schema/media-types/diagram.toml': `[media-type]
alias = "diagram"
name = "Diagram"
icon = "icon-chart"
allow-at-root = true
allow-children = ["diagram", "Image"]

[[property]]
alias = "caption"
name = "Caption"
type = "textstring"
`,
  'schema/member-types/subscriber.toml': `[member-type]
alias = "subscriber"
name = "Subscriber"

[[property]]
alias = "phone"
name = "Phone"
type = "textstring"
member-can-view = true
member-can-edit = false
sensitive = true
`,
}

export const TS: Record<string, string> = {
  'components/compositions/pageMeta.type.ts': `import { composition, textarea } from '@crombolo/crombolo/schema'

export const pageMeta = composition({
  name: 'Page meta',
  icon: 'icon-tag',
  properties: { summary: { type: textarea, name: 'Summary' } },
})
`,
  'components/pages/contentPage.type.ts': `// A page of text, and the type most pages are.
import {
  listViewContent,
  numeric,
  pageType,
  seoFields,
  textstring,
  trueFalse,
} from '@crombolo/crombolo/schema'
import { pageBlocks } from '../../schema/data-types/pageBlocks.type.ts'
import { pageMeta } from '../compositions/pageMeta.type.ts'
import { blogPost } from './blog/posts/blogPost.type.ts'

export const contentPage = pageType({
  key: '0b5f3a52-7c1d-4e7a-9a0e-3c6d1f2b8a41',
  name: 'Content Page',
  description: 'A page of text',
  icon: 'icon-document',
  allowAtRoot: true,
  variesByCulture: true,
  compositions: [seoFields, pageMeta],
  get allowChildren() {
    return [contentPage, blogPost]
  },
  collection: listViewContent,
  since: '1.2.0',
  cleanup: { prevent: true, keepAllNewerThanDays: 7 },
  seo: { title: 'title' },
  properties: { loose: { type: trueFalse, name: 'Loose' } },
  groups: [{ name: 'Outside', properties: { note: { type: textstring, name: 'Note' } } }],
  tabs: [
    {
      name: 'Content',
      alias: 'content',
      properties: {
        // The heading, and what a search result shows.
        title: {
          type: textstring,
          name: 'Title',
          description: 'Shown as the heading',
          mandatory: true,
          mandatoryMessage: 'A page needs a title',
          variesByCulture: true,
          siteSearch: 'high',
        },
        blocks: { type: pageBlocks, name: 'Blocks', labelOnTop: true, searchable: false },
      },
      groups: [
        {
          name: 'More',
          properties: {
            ranking: { type: numeric, name: 'Ranking', default: 3, siteSearch: false },
          },
        },
      ],
    },
  ],
})
`,
  'components/pages/blog/posts/blogPost.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const blogPost = pageType({
  name: 'Blog Post',
  siteSearch: false,
  tabs: [{ name: 'Content', properties: { title: { type: textstring, name: 'Title' } } }],
})
`,
  'components/pages/siteSettings.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const siteSettings = pageType({ name: 'Site Settings', siteSettings: true })
`,
  'components/blocks/heroBlock.type.ts': `import { blockType, textstring } from "@crombolo/crombolo/schema";

export const heroBlock = blockType({
  name: "Hero",
  allowInLibrary: true,
  properties: { heading: { type: textstring, name: \`Heading\` } },
});
`,
  'schema/data-types/pageBlocks.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { heroBlock } from '../../components/blocks/heroBlock.type.ts'

export const pageBlocks = dataType({
  name: 'Page Blocks',
  editor: 'Umbraco.BlockGrid',
  editorUi: 'Umb.PropertyEditorUi.BlockGrid',
  config: { gridColumns: 12, layouts: ['wide', 'narrow'] },
  blocks: [
    {
      element: heroBlock,
      settings: heroBlock,
      label: 'Hero: {=heading}',
      allowAtRoot: true,
      columnSpans: [6, 12],
      areaColumns: 12,
      rowSpan: { min: 1, max: 2 },
      areas: [
        {
          alias: 'main',
          columnSpan: 8,
          allow: [heroBlock, { element: heroBlock, max: 2 }, { group: 'Text' }],
        },
      ],
    },
  ],
})
`,
  'schema/media-types/diagram.type.ts': `import { Image, mediaType, textstring } from '@crombolo/crombolo/schema'

export const diagram = mediaType({
  name: 'Diagram',
  icon: 'icon-chart',
  allowAtRoot: true,
  get allowChildren() {
    return [diagram, Image]
  },
  properties: { caption: { type: textstring, name: 'Caption' } },
})
`,
  'schema/member-types/subscriber.type.ts': `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const subscriber = memberType({
  name: 'Subscriber',
  properties: {
    phone: {
      type: textstring,
      name: 'Phone',
      memberCanView: true,
      memberCanEdit: false,
      sensitive: true,
    },
  },
})
`,
}
