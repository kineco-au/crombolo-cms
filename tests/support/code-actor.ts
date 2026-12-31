/** The site's own code acting as somebody, whose page writes Main takes with no workspace named (story 298). */
import { type Actor, userActor } from '@crombolo/content'
import { DocumentPermissions, ROOT_ACCESS } from '@crombolo/core'

type Principal = Parameters<typeof userActor>[0]

export const codeActor = (principal: Principal): Actor =>
  userActor(principal, {}, { siteCode: true })

/** The same as an administrator of this name. */
export const codeAs = (name: string): Actor =>
  codeActor({
    id: '3c1f7c55-6b0e-4d2b-9d42-0c0de0000001',
    name,
    isAdmin: true,
    allowedSections: ['Umb.Section.Content'],
    hasAccessToAllLanguages: true,
    languages: [],
    startNodes: { document: ROOT_ACCESS, media: ROOT_ACCESS },
    groups: [{ defaults: Object.values(DocumentPermissions), granular: new Map() }],
  } as unknown as Principal)
