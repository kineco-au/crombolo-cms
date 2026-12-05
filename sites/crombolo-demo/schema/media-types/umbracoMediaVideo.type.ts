import { label, labelBytes, mediaType, uploadVideo } from '@crombolo/crombolo/schema'

export const umbracoMediaVideo = mediaType({
  name: 'Video',
  icon: 'icon-video',
  allowAtRoot: true,
  groups: [
    {
      name: 'Video',
      alias: 'video',
      properties: {
        umbracoFile: { type: uploadVideo, name: 'Video', mandatory: true },
        umbracoExtension: { type: label, name: 'File extension' },
        umbracoBytes: { type: labelBytes, name: 'File size' },
      },
    },
  ],
})
