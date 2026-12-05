import { siteDomains } from '@crombolo/crombolo/schema'
import { esES } from './schema/languages.ts'

// Spanish lives at /es on whatever hostname the site runs on. A path alone needs
// no hostname, so this one file works on localhost and in production. English,
// the default language, stays at the root. See docs/rendering.md, "Cultures".
export const domains = siteDomains([{ node: '/', host: '/es', culture: esES }])
