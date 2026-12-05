import { blockType, imageMediaPicker, textarea, textstring } from '@crombolo/crombolo/schema'

export const person = blockType({
  name: 'Person',
  description: 'Someone on the team, kept in the Library',
  icon: 'icon-user',
  allowInLibrary: true,
  variesByCulture: true,
  tabs: [
    {
      name: 'Content',
      properties: {
        fullName: { type: textstring, name: 'Full name', mandatory: true },
        role: { type: textstring, name: 'Role', variesByCulture: true },
        bio: { type: textarea, name: 'Biography', variesByCulture: true },
        photo: {
          type: imageMediaPicker,
          name: 'Photo',
          description: 'Leave empty to show their initials',
        },
      },
    },
  ],
})
