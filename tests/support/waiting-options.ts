/** What a server of the site in `waiting-workspaces.ts` is given, for one in a process of its own too. */
import { join } from 'node:path'
import type { EmailMessage } from '@crombolo/server'

/** What each server of the site is given: `keepDatabase` for another on the same database. */
export const siteOptions = (root: string, emails: EmailMessage[], sqliteFile?: string) => ({
  eachPublished: true,
  server: { asBefore669: true },
  config: {
    siteDir: root,
    schemaDir: join(root, 'schema'),
    componentsDir: join(root, 'components'),
    mediaDir: join(root, 'media'),
    componentsCacheDir: join(root, '.cache', 'components'),
    schemaWritable: true,
    workspaces: true,
    ...(sqliteFile ? { sqliteFile } : {}),
    email: {
      description: 'recorded',
      provider: 'custom' as const,
      from: { email: 'site@example.com' },
      send: async (message: EmailMessage) => {
        emails.push(message)
        return { ok: true, id: 'recorded' } as never
      },
    },
    remote: {
      enabled: true,
      environment: 'production',
      protected: false,
      approvals: false,
      maxUploadBytes: 16 * 1024 ** 2,
      access: 'all' as const,
    },
  },
})
