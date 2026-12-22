/**
 * Story 379: while a request is served from a workspace's site, the cache and the renderer
 * it reads are the workspace's. Module-wide, so what a request reaches (an extension's site
 * routes among them, story 459) can tell it is on a workspace's address.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { PublishedCache, Renderer } from '@crombolo/render'

export const workspaceSiteScope = new AsyncLocalStorage<{
  cache: PublishedCache
  renderer: Renderer
  workspace?: { id: number; key: string }
  /** Story 721: a preview in the workspace, which shows its drafts rather than its site. */
  drafts?: boolean
}>()

/** The workspace whose site the request being answered is on; undefined on the site itself. */
export const servingWorkspace = (): { id: number; key: string } | undefined =>
  workspaceSiteScope.getStore()?.workspace
