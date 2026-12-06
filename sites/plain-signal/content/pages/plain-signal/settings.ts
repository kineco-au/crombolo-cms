import { page } from '@crombolo/crombolo/content'
import { siteSettings } from '../../../components/content-types/siteSettings.type.ts'

export default page(siteSettings, {
  name: 'Site Settings',
  order: 9,
  values: {
    tagline: 'AI news with the noise taken out.',
    footerNote: `Plain Signal is a demonstration site for Crombolo. The stories report real research, with their sources; the publication itself is not real.`,
  },
})
