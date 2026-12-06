import { page } from '@crombolo/crombolo/content'
import { siteSettings } from '../../../components/content-types/siteSettings.type.ts'

export default page(siteSettings, {
  key: '5c3b6e2a-7d41-4f0e-9b8c-1a2d3e4f5058',
  name: 'Site Settings',
  order: 9,
  values: {
    address: 'Distillery · Cove of Stenwick, Caithness',
    footerNote: 'This is a Crombolo demo site. Nothing here is for sale.',
  },
})
