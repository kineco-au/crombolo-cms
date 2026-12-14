import {
  imageMediaPicker,
  numeric,
  pageType,
  richtext,
  textarea,
  textstring,
} from '@crombolo/crombolo/schema'
import { bottlingProduct } from '../data-types/bottlingProduct.type.ts'
import { tastingNotePicker } from '../data-types/tastingNotePicker.type.ts'

export const expression = pageType({
  name: 'Expression',
  description: 'One bottling in the range',
  icon: 'icon-wine-glass',
  tabs: [
    {
      name: 'Content',
      properties: {
        title: { type: textstring, name: 'Title', mandatory: true, siteSearch: 'high' },
        kind: {
          type: textstring,
          name: 'Kind',
          description: 'House malt, Lightly peated, Sherry matured, Cask strength',
        },
        productType: {
          type: textstring,
          name: 'Product type',
          description: 'What the bottling is, e.g. Whisky',
        },
        summary: {
          type: textarea,
          name: 'Summary',
          description: 'One line, shown wherever this bottling is listed',
        },
        bottleImage: { type: imageMediaPicker, name: 'Bottle' },
        product: {
          type: bottlingProduct,
          name: 'Product',
          description: 'The bottling in the shop: its price and Add to cart',
        },
        bodyText: { type: richtext, name: 'Body' },
      },
    },
    {
      name: 'Specification',
      properties: {
        abv: {
          type: textstring,
          name: 'ABV',
          description: 'As it is printed on the label, e.g. 46%',
        },
        age: {
          type: numeric,
          name: 'Age',
          description: 'Years in cask. Leave empty for a batch release.',
        },
        batch: { type: textstring, name: 'Batch', description: 'Shown instead of an age, e.g. 07' },
      },
    },
    {
      name: 'Tasting',
      properties: {
        tastingNotes: {
          type: tastingNotePicker,
          name: 'Tasting notes',
          description: 'Nose, palate and finish, picked from the Library',
        },
      },
    },
  ],
})
