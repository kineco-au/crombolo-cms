/**
 * Story 500: the tree of types as the back office draws it.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import {
  folderChange,
  moveTargets,
  newTypeHref,
  TYPE_KINDS,
  typeForest,
  typeHref,
} from '../packages/backoffice-host/plugin/type-tree-model.js'

const item = (alias: string, folder = '', movable = true) => ({
  alias,
  name: alias,
  key: `key-${alias}`,
  icon: 'icon-document',
  folder,
  movable,
})

describe('the tree of types', () => {
  test('three kinds, in order, each with its folders and its types', () => {
    const forest = typeForest({
      blocks: { items: [item('hero', 'heroes')], folders: ['heroes'] },
      pages: { items: [item('home'), item('post', 'blog')], folders: ['blog', 'empty'] },
    })
    expect(forest.map((kind) => kind.label)).toEqual(['Page types', 'Block types', 'Compositions'])
    const [pages, blocks, compositions] = forest
    expect(pages?.tree.items.map((type) => type.alias)).toEqual(['home'])
    expect(pages?.tree.folders.map((folder) => folder.name)).toEqual(['blog', 'empty'])
    expect(blocks?.tree.folders[0]?.items[0]?.alias).toBe('hero')
    expect(compositions?.tree).toMatchObject({ folders: [], items: [] })
  })

  test('a type moves within its kind, and one that cannot move is offered nowhere', () => {
    expect(moveTargets(item('post', 'blog'), ['blog', 'news'])).toEqual(['', 'news'])
    expect(moveTargets(item('home'), ['blog'])).toEqual(['blog'])
    expect(moveTargets(item('legacy', '', false), ['blog'])).toEqual([])
  })

  test('a folder is made in its folder and renamed where it is', () => {
    expect(folderChange('pages', 'new', '', 'Blog')).toEqual({
      method: 'POST',
      body: { kind: 'pages', path: 'Blog' },
    })
    expect(folderChange('pages', 'new', 'Blog', 'Posts').body).toEqual({
      kind: 'pages',
      path: 'Blog/Posts',
    })
    expect(folderChange('blocks', 'rename', 'Blog/Posts', 'News')).toEqual({
      method: 'PUT',
      body: { kind: 'blocks', from: 'Blog/Posts', to: 'Blog/News' },
    })
  })

  test('a type opens in its editor, and a new one starts as its kind', () => {
    expect(typeHref('abc')).toBe('section/content/structure/workspace/document-type/edit/abc')
    expect(TYPE_KINDS.map((kind) => kind.preset && newTypeHref(kind.preset))).toEqual([
      'section/content/structure/workspace/document-type/create/parent/document-type-root/null/null',
      'section/content/structure/workspace/document-type/create/parent/document-type-root/null/element',
      undefined,
    ])
  })

  test('no words in the tree beyond the names, the headings and "+ Folder"', () => {
    const source = readFileSync('packages/backoffice-host/plugin/type-tree.js', 'utf8')
    expect(source).not.toContain('class="note"')
    expect(source).not.toContain('readOnlyWords')
    expect(source).toContain('label="+ Folder"')
  })
})
