import { element } from '@crombolo/crombolo/content'
import { menu, menuItem } from '@crombolo/crombolo/schema'

export default element(menu, {
  name: 'Footer navigation',
  order: 11,
  values: {
    alias: 'footer',
    items: [
      { type: menuItem, values: { link: ['/home/features'], label: '', children: [] } },
      { type: menuItem, values: { link: ['/home/blog'], label: '', children: [] } },
      { type: menuItem, values: { link: ['/home/contact'], label: '', children: [] } },
    ],
  },
})
