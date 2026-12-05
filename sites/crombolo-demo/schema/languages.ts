import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English', default: true })

export const esES = language({ iso: 'es-ES', name: 'Español', fallback: enUS })
