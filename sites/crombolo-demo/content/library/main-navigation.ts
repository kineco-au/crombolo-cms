import { element } from '@crombolo/crombolo/content'
import { menu, menuItem } from '@crombolo/crombolo/schema'

export default element(menu, {
  name: 'Main navigation',
  order: 10,
  values: {
    alias: 'main',
    items: [
      { type: menuItem, values: { link: ['/home/features'], label: '', children: [] } },
      { type: menuItem, values: { link: ['/home/documentation'], label: '', children: [] } },
      { type: menuItem, values: { link: ['/home/blog'], label: '', children: [] } },
    ],
  },
})
