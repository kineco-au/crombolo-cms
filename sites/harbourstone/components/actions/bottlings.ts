import { formAction } from '@crombolo/crombolo/server'
import { bottlingReminder } from '../content-types/bottlingReminder.type.ts'

/** Keeps who to tell when a bottling is back: its entry says which page, so which bottling. */
export const remindMe = formAction(bottlingReminder, (entry) =>
  entry.accept({
    message: `We will tell ${entry.values.email} when ${entry.given.bottling} is back.`,
  }),
)
