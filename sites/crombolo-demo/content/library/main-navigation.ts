import { element } from '@crombolo/crombolo/content'
import { menu, menuItem } from '@crombolo/crombolo/schema'

export default element(menu, {
  name: 'Main navigation',
  order: 10,
  values: {
    alias: 'main',
    items: [
      { type: menuItem, values: { link: ['/home/features'], label: '', children: [] } },
      { type: menuItem, values: { link: ['/home/editors'], label: '', children: [] } },
      { type: menuItem, values: { link: ['/home/developers'], label: '', children: [] } },
      { type: menuItem, values: { link: ['/home/shopify'], label: '', children: [] } },
      { type: menuItem, values: { link: ['/home/blog'], label: '', children: [] } },
      { type: menuItem, values: { link: ['/home/getting-started'], label: '', children: [] } },
      { type: menuItem, values: { link: ['/home/documentation'], label: '', children: [] } },
      { type: menuItem, values: { link: ['/home/contact'], label: '', children: [] } },
    ],
  },
})
