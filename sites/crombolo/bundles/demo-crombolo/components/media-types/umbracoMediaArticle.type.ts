import { label, labelBytes, mediaType, uploadArticle } from '@crombolo/crombolo/schema'

export const umbracoMediaArticle = mediaType({
  name: 'Article',
  icon: 'icon-article',
  allowAtRoot: true,
  groups: [
    {
      name: 'Article',
      alias: 'article',
      properties: {
        umbracoFile: { type: uploadArticle, name: 'Article', mandatory: true },
        umbracoExtension: { type: label, name: 'File extension' },
        umbracoBytes: { type: labelBytes, name: 'File size' },
      },
    },
  ],
})
