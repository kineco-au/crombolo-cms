import { label, labelBytes, mediaType, uploadAudio } from '@crombolo/crombolo/schema'

export const umbracoMediaAudio = mediaType({
  name: 'Audio',
  icon: 'icon-audio-lines',
  allowAtRoot: true,
  groups: [
    {
      name: 'Audio',
      alias: 'audio',
      properties: {
        umbracoFile: { type: uploadAudio, name: 'Audio', mandatory: true },
        umbracoExtension: { type: label, name: 'File extension' },
        umbracoBytes: { type: labelBytes, name: 'File size' },
      },
    },
  ],
})
