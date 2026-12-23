import { blockType, formPicker, textarea, textstring } from '@crombolo/crombolo/schema'

// The words around a form are an editor's, handed to it by formBlock.tsx. One left empty is
// the form's own.
export const formBlock = blockType({
  name: 'Form',
  icon: 'icon-message',
  tabs: [
    {
      name: 'Content',
      properties: {
        heading: { type: textstring, name: 'Heading' },
        form: { type: formPicker, name: 'Form' },
        button: { type: textstring, name: 'Submit button' },
        thanks: { type: textarea, name: 'Thank-you message' },
        recipients: { type: textstring, name: 'E-mail entries to' },
      },
    },
  ],
})
