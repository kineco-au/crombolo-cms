/**
 * Story 508: what a converter from another CMS writes, through the public package alone:
 * a schema set shaped as a converter builds one, a small bundle of its pages, and the
 * site's files from `siteFiles`.
 */
import {
  BUNDLE_FORMAT_VERSION,
  type BundleNode,
  type ContentSet,
  type SchemaContentType,
  type SchemaProperty,
  type SchemaSet,
  type SiteFile,
  type SiteFilesOptions,
  siteFiles,
} from '@crombolo/crombolo/transfer'

type Form = NonNullable<SchemaSet['forms']>[number]
type Workflow = NonNullable<SchemaSet['workflows']>[number]

export const HOME_TYPE = '7c0e5a1d-0508-4a00-9000-000000000001'
export const ARTICLE_TYPE = '7c0e5a1d-0508-4a00-9000-000000000002'
export const HOME = '7c0e5a1d-0508-4a00-9000-0000000000a1'
export const ARTICLE = '7c0e5a1d-0508-4a00-9000-0000000000a2'

const property = (alias: string, name: string, type: string, more: Partial<SchemaProperty> = {}) =>
  ({
    alias,
    name,
    type,
    mandatory: false,
    variesByCulture: false,
    variesBySegment: false,
    labelOnTop: false,
    ...more,
  }) as SchemaProperty

const type = (
  alias: string,
  name: string,
  more: Partial<SchemaContentType>,
): SchemaContentType => ({
  alias,
  name,
  icon: 'icon-document',
  allowAtRoot: false,
  isElement: false,
  allowInLibrary: false,
  variesByCulture: false,
  variesBySegment: false,
  compositions: [],
  allowChildren: [],
  cleanup: { prevent: false },
  properties: [],
  tabs: [],
  ...more,
})

const seo = type('pageMeta', 'Page Meta', {
  tabs: [
    {
      name: 'SEO',
      properties: [],
      groups: [
        {
          name: 'Search',
          properties: [property('metaDescription', 'Meta description', 'textarea')],
        },
      ],
    },
  ],
})

const hero = type('heroBlock', 'Hero Block', {
  isElement: true,
  icon: 'icon-picture',
  properties: [
    property('heading', 'Heading', 'textstring', { mandatory: true }),
    property('image', 'Image', 'imageMediaPicker'),
  ],
})

const home = type('homePage', 'Home Page', {
  key: HOME_TYPE,
  icon: 'icon-home',
  allowAtRoot: true,
  compositions: ['pageMeta'],
  allowChildren: ['article'],
  variesByCulture: true,
  tabs: [
    {
      name: 'Content',
      properties: [
        property('title', 'Title', 'textstring', { variesByCulture: true }),
        property('blocks', 'Blocks', 'heroBlocks'),
      ],
      groups: [],
    },
  ],
})

const article = type('article', 'Article', {
  key: ARTICLE_TYPE,
  folder: 'news',
  compositions: ['pageMeta'],
  variesByCulture: true,
  tabs: [
    {
      name: 'Content',
      properties: [
        property('title', 'Title', 'textstring', { variesByCulture: true }),
        property('body', 'Body', 'richtext', { variesByCulture: true }),
        property('related', 'Related', 'articlePicker'),
      ],
      groups: [],
    },
  ],
})

const contact: Form = {
  alias: 'contact',
  name: 'Contact',
  storeEntries: true,
  requiresApproval: false,
  honeypot: true,
  pages: [
    {
      groups: [
        {
          columns: 1,
          fields: [
            {
              alias: 'email',
              type: 'email',
              caption: 'Email',
              mandatory: true,
              sensitive: true,
              values: [],
              accept: [],
            },
            {
              alias: 'message',
              type: 'longAnswer',
              caption: 'Message',
              mandatory: true,
              sensitive: false,
              values: [],
              accept: [],
            },
          ],
        },
      ],
    },
  ],
  handlers: [],
}

const approval: Workflow = {
  alias: 'articleApproval',
  name: 'Article approval',
  appliesTo: { branches: [], contentTypes: ['article'] },
  publishersMaySkip: false,
  onEdit: 'approve-latest',
  selfApproval: 'refused',
  comments: 'on-send-back',
  unpublish: true,
  onChange: 'restart',
  stages: [
    {
      alias: 'edit',
      name: 'Editor',
      approvers: ['editors'],
      required: 'one',
      next: [],
      sendBack: 'editor',
    },
  ],
}

/** The set a converter builds from what it read. */
export const convertedSet = (): SchemaSet => ({
  version: '1.0.0',
  contentTypes: [seo, hero, home, article],
  mediaTypes: [],
  memberTypes: [
    type('customer', 'Customer', {
      icon: 'icon-user',
      properties: [property('company', 'Company', 'textstring')],
    }),
  ],
  dataTypes: [
    {
      alias: 'heroBlocks',
      name: 'Hero Blocks',
      editor: 'Umbraco.BlockList',
      editorUi: 'Umb.PropertyEditorUi.BlockList',
      config: {},
      blocks: [{ element: 'heroBlock' }],
    },
    {
      alias: 'articlePicker',
      name: 'Article Picker',
      editor: 'Umbraco.MultiNodeTreePicker',
      editorUi: 'Umb.PropertyEditorUi.ContentPicker',
      config: { filter: 'article' },
    },
  ],
  languages: [
    { iso: 'en-US', name: 'English (United States)', default: true, mandatory: true },
    { iso: 'fr-FR', name: 'French (France)', default: false, mandatory: false, fallback: 'en-US' },
  ],
  userGroups: [
    {
      alias: 'editors',
      name: 'Editors',
      sections: ['content', 'media'],
      permissions: ['Umb.Document.Read', 'Umb.Document.Update', 'Umb.Document.Publish'],
      languages: 'all',
    },
  ],
  forms: [contact],
  workflows: [approval],
})

/** The site's domains, which the set does not hold. */
export const convertedOptions = (): SiteFilesOptions => ({
  domains: [{ node: HOME, host: 'example.test', culture: 'en-US' }],
})

/** Every file of the converted site. */
export const convertedFiles = (): SiteFile[] => siteFiles(convertedSet(), convertedOptions())

const page = (
  key: string,
  contentType: { key: string; alias: string },
  parent: string | null,
  name: string,
  title: string,
): BundleNode => ({
  key,
  kind: 'document',
  contentType,
  parent,
  sortOrder: 0,
  variants: [{ culture: 'en-US', segment: null, name, published: true }],
  values: [
    { property: 'title', culture: 'en-US', segment: null, editor: 'Umbraco.TextBox', value: title },
  ],
})

/** The pages it converted, as a bundle. */
export function convertedContent(): ContentSet {
  const nodes = [
    page(HOME, { key: HOME_TYPE, alias: 'homePage' }, null, 'Home', 'Welcome'),
    page(ARTICLE, { key: ARTICLE_TYPE, alias: 'article' }, HOME, 'First', 'The first article'),
  ]
  return {
    manifest: {
      formatVersion: BUNDLE_FORMAT_VERSION,
      id: 'converted',
      bundleType: 'site',
      createdAt: '2026-12-05T00:00:00.000Z',
      createdBy: 'converter',
      integrity: '',
      snapshot: 'published',
      provenance: {
        siteName: 'Converted',
        schemaVersion: '1.0.0',
        schemaRevision: '0',
        schemaHash: null,
      },
      selector: { roots: [HOME], descendants: true, asGiven: ['/'] },
      counts: { document: nodes.length },
      dependencies: {
        carried: nodes.map((n) => n.key),
        expected: [],
        schema: {
          contentTypes: [
            { key: HOME_TYPE, alias: 'homePage' },
            { key: ARTICLE_TYPE, alias: 'article' },
          ],
          components: ['homePage', 'article'],
          languages: ['en-US'],
        },
      },
      blobs: [],
    },
    nodes,
  }
}
