import { language } from '@crombolo/crombolo/schema'

export const enUS = language({
  iso: 'en-US',
  name: 'English (United States)',
  default: true,
  mandatory: true,
})

export const enGB = language({ iso: 'en-GB', name: 'English (United Kingdom)', fallback: enUS })
