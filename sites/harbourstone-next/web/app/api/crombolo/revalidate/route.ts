import { revalidateHandler } from '@crombolo/next-integration/route-handlers'
import { crombolo } from '@/lib/crombolo'

/** The CMS's webhook posts here on every change: `dev.ts` makes it here, `crombolo webhooks new` elsewhere. */
export const POST = revalidateHandler(crombolo)
