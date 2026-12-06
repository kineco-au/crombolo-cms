import {
  label,
  labelBytes,
  labelPixels,
  mediaType,
  uploadVectorGraphics,
} from '@crombolo/crombolo/schema'

export const umbracoMediaVectorGraphics = mediaType({
  name: 'Vector Graphics (SVG)',
  icon: 'icon-origami',
  allowAtRoot: true,
  groups: [
    {
      name: 'Vector Graphics',
      alias: 'vectorGraphics',
      properties: {
        umbracoFile: { type: uploadVectorGraphics, name: 'Vector Graphics', mandatory: true },
        umbracoExtension: { type: label, name: 'File extension' },
        umbracoBytes: { type: labelBytes, name: 'File size' },
        umbracoWidth: { type: labelPixels, name: 'Width' },
        umbracoHeight: { type: labelPixels, name: 'Height' },
      },
    },
  ],
})
