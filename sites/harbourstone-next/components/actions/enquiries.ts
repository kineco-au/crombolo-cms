import { formAction } from '@crombolo/crombolo/server'
import { enquiry } from '../content-types/enquiry.type.ts'

/** Keeps an enquiry, and says when it will be answered. */
export const send = formAction(enquiry, (entry) =>
  entry.accept({
    message: 'Received. We answer from the stillhouse office within two working days.',
  }),
)
