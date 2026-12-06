/** One site's types in TypeScript (stories 496, 497). */

export const TS: Record<string, string> = {
  'components/content-types/pageMeta.type.ts': `import { composition, textarea } from '@crombolo/crombolo/schema'

export const pageMeta = composition({
  name: 'Page meta',
  icon: 'icon-tag',
  properties: { summary: { type: textarea, name: 'Summary' } },
})
`,
  'components/content-types/contentPage.type.ts': `// A page of text, and the type most pages are.
import {
  listViewContent,
  numeric,
  pageType,
  seoFields,
  textstring,
  trueFalse,
} from '@crombolo/crombolo/schema'
import { pageBlocks } from '../../schema/data-types/pageBlocks.type.ts'
import { pageMeta } from './pageMeta.type.ts'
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
  'components/content-types/blog/posts/blogPost.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const blogPost = pageType({
  name: 'Blog Post',
  siteSearch: false,
  tabs: [{ name: 'Content', properties: { title: { type: textstring, name: 'Title' } } }],
})
`,
  'components/content-types/siteSettings.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const siteSettings = pageType({ name: 'Site Settings', siteSettings: true })
`,
  'components/content-types/heroBlock.type.ts': `import { blockType, textstring } from "@crombolo/crombolo/schema";

export const heroBlock = blockType({
  name: "Hero",
  allowInLibrary: true,
  properties: { heading: { type: textstring, name: \`Heading\` } },
});
`,
  'schema/data-types/pageBlocks.type.ts': `import { dataType } from '@crombolo/crombolo/schema'
import { heroBlock } from '../../components/content-types/heroBlock.type.ts'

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
