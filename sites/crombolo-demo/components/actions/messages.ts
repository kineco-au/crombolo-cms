import { formAction } from '@crombolo/crombolo/server'
import { contactMessage } from '../content-types/contactMessage.type.ts'

/**
 * Keeps a message, and e-mails it to the addresses an editor wrote in "E-mail entries to". The
 * message is kept whatever `send` answers: with no address, or no e-mail provider, none is sent.
 */
export const send = formAction(contactMessage, async (entry, { site }) => {
  const { visitorName, visitorEmail } = entry.values
  const to = String(entry.given.recipients ?? '')
    .split(/[\s,;]+/)
    .filter(Boolean)
  await site().email.send({
    to,
    replyTo: visitorEmail,
    subject: `A message from ${visitorName}`,
    entry,
  })
  return entry.accept()
})
