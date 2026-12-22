/**
 * A page as a visit's scratch store has it (story 726, decision 8): drawn at its address for
 * that visit alone. A page the store changed shows the change; one it made and published is
 * there; one it unpublished or deleted is not found. Lists, navigation and counts are the live
 * site's. docs/rendering.md, "Performed only on the live site".
 */
import { normaliseUuid, toPublishedValue } from '@crombolo/core'
import {
  joinPath,
  type PublishedContent,
  type PublishedNode,
  urlSegmentFor,
} from '@crombolo/render'
import type { ScratchPage } from './site-content.ts'

/** The node a scratch page is drawn from, kept beside its content for a workspace's process. */
const nodes = new WeakMap<PublishedContent, PublishedNode>()

/** Remembers the node a scratch page's content was made from. */
export function markScratchContent<T extends PublishedContent>(content: T, node: PublishedNode): T {
  nodes.set(content, node)
  return content
}

/** The node a scratch page's content was made from; undefined for any other page. */
export const scratchNodeOf = (content: PublishedContent): PublishedNode | undefined =>
  nodes.get(content)

/** A node as it crossed to a process, its dates text again. */
export const revivedNode = (node: PublishedNode): PublishedNode => ({
  ...node,
  createDate: new Date(node.createDate),
  updateDate: new Date(node.updateDate),
})

/** A stable id below every real one, for a page the store made. */
function madeId(key: string): number {
  let hash = 0
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return -(Math.abs(hash) + 1)
}

/**
 * The node a scratch page is drawn from: the live page's, its names and values the store's;
 * or, for a page the store made, one placed beneath its parent. Pure.
 */
export function scratchNode(
  key: string,
  page: ScratchPage,
  live: PublishedNode | undefined,
  parent: PublishedNode | undefined,
): PublishedNode {
  const invariant = page.variants.find((v) => v.culture === null) ?? page.variants[0]
  const cultures = page.variants.flatMap((v) => (v.culture ? [v.culture] : []))
  const properties = page.values
    .filter((v) => !v.environment)
    .map((v) => ({
      alias: v.alias,
      editorAlias: v.editorAlias ?? '',
      culture: v.culture,
      segment: v.segment,
      value: toPublishedValue(v.editorAlias, v.value),
    }))
  const named = {
    name: invariant?.name ?? '',
    contentTypeAlias: page.contentType,
    cultures,
    names: Object.fromEntries(
      page.variants.flatMap((v) => (v.culture ? [[v.culture, v.name]] : [])),
    ),
    properties,
    updateDate: new Date(),
  }
  if (live) return { ...live, ...named }
  const id = madeId(key)
  return {
    key: normaliseUuid(key),
    id,
    parentId: parent?.id ?? -1,
    level: (parent?.level ?? 0) + 1,
    path: `${parent?.path ?? '-1'},${id}`,
    sortOrder: Number.MAX_SAFE_INTEGER,
    createDate: new Date(),
    ...named,
  }
}

/** The address a page the store made answers at, beneath its parent's. Pure. */
export function madeUrl(page: ScratchPage, parentUrl: string | undefined, culture: string | null) {
  const variant =
    page.variants.find((v) => v.culture === culture) ??
    page.variants.find((v) => v.culture === null) ??
    page.variants[0]
  const override = page.values.find((v) => v.alias === 'umbracoUrlName' && !v.culture)?.value
  const segment = urlSegmentFor(variant?.name ?? '', typeof override === 'string' ? override : null)
  return joinPath([...(parentUrl ?? '').split('/'), segment])
}

/** Whether two addresses are the same page's, a trailing slash or not. Pure. */
export const sameAddress = (a: string, b: string) =>
  (a.replace(/\/+$/, '') || '/').toLowerCase() === (b.replace(/\/+$/, '') || '/').toLowerCase()
