/**
 * Story 379: while a request is served from a workspace's site, the cache and the renderer
 * it reads are the workspace's. Module-wide, so what a request reaches (an extension's site
 * routes among them, story 459) can tell it is on a workspace's address.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { PublishedCache, Renderer } from '@crombolo/render'

/** Story 724: who is on a workspace's site, as a post to one of its actions is audited. */
export interface SitePoster {
  userKey: string | null
  userName: string | null
  /** A link's holder, whoever they are: `a link made by Ada`. */
  through?: string
}

export const workspaceSiteScope = new AsyncLocalStorage<{
  cache: PublishedCache
  renderer: Renderer
  workspace?: { id: number; key: string }
  /** Story 721: a preview in the workspace, which shows its drafts rather than its site. */
  drafts?: boolean
  /** Story 724: who let the request in, looked up when a post needs it. */
  poster?: () => Promise<SitePoster>
  /** Story 724: whether it came on the workspace's own host, rather than by a cookie on Main's. */
  hosted?: boolean
  /** Whether a link alone let the request in, rather than someone signed in. */
  byLink?: boolean
}>()

/** The workspace whose site the request being answered is on; undefined on the site itself. */
export const servingWorkspace = (): { id: number; key: string } | undefined =>
  workspaceSiteScope.getStore()?.workspace
