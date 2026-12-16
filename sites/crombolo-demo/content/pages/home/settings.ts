import { page } from '@crombolo/crombolo/content'
import { siteSettings } from '../../../components/content-types/siteSettings.type.ts'

export default page(siteSettings, {
  name: { 'en-US': 'Site Settings', 'es-ES': 'Ajustes del sitio' },
  order: 10,
  values: {
    repositoryUrl: 'https://github.com/kineco-au/crombolo-cms',
    editorsPage: '/home/editors',
    developersPage: '/home/developers',
    guidePage: '/home/getting-started',
    documentationPage: '/home/documentation',
    contactPage: '/home/contact',
    'en-US': {
      banner: 'This is a demonstration site built with Crombolo',
      tagline: 'A CMS crafted for the agentic era',
      footerNote: 'Come say Hi',
    },
    'es-ES': {
      banner: 'Este es un sitio de demostración creado con Crombolo',
      tagline: 'Un CMS creado para la era de los agentes',
      footerNote: 'Ven a saludarnos',
    },
  },
})
