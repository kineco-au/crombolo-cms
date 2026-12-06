import { pageType, richtext, seoFields, textarea, textstring } from '@crombolo/crombolo/schema'

export const docsPage = pageType({
  name: 'Docs Page',
  description: "A page of the documentation, with the section's contents beside it",
  compositions: [seoFields],
  get allowChildren() {
    return [docsPage]
  },
  tabs: [
    {
      name: 'Content',
      properties: {
        title: {
          type: textstring,
          name: 'Title',
          description: 'Shown as the page heading',
          mandatory: true,
        },
        standfirst: {
          type: textarea,
          name: 'Summary',
          description: 'A sentence under the title, also shown in the contents',
        },
        body: {
          type: richtext,
          name: 'Body',
          description: "Second-level headings are listed as the page's own contents",
        },
      },
    },
    {
      name: 'Source',
      properties: {
        generatedFrom: {
          type: textstring,
          name: 'Generated from',
          description:
            'Set when the page is written from the product itself, such as the command line; shown at the foot of the page',
        },
        walkthrough: {
          type: textarea,
          name: 'Walkthrough',
          description:
            'Written by the docs build when the page is a walkthrough: its steps, shown one at a time',
        },
        editUrl: {
          type: textstring,
          name: 'Edit link',
          description: 'Where to suggest a change to this page; shown at the foot of the page',
        },
      },
    },
    {
      name: 'Address',
      properties: {
        umbracoUrlName: {
          type: textstring,
          name: 'Address',
          description: "The last part of the page's address; taken from its name when empty",
        },
      },
    },
  ],
})
