/**
 * Stories 500 and 522: Content types as the back office draws them, one tree of every
 * kind, and the list of a row chosen in it.
 */
import { describe, expect, test } from 'bun:test'
import {
  BUILT_IN,
  contentTypesHref,
  contentTypeTree,
  countIn,
  definitionRowTree,
  folderChange,
  folderInHref,
  folderNamed,
  folderNode,
  foldersTo,
  kindByKey,
  kindOfNewTypeHref,
  kindOfType,
  moveTargets,
  newRowItemHref,
  newTypeHref,
  rowItemHref,
  TYPE_KINDS,
  typeHref,
  typesIn,
} from '../packages/backoffice-host/plugin/type-tree-model.js'

const item = (alias: string, folder = '', movable = true) => ({
  alias,
  name: alias,
  key: `key-${alias}`,
  icon: 'icon-document',
  folder,
  movable,
})

const KINDS = {
  pages: { items: [item('home'), item('post', 'blog')], folders: ['blog', 'blog/old', 'empty'] },
  blocks: { items: [item('card'), item('hero', 'blog')], folders: ['blog', 'blog/old', 'empty'] },
  compositions: { items: [item('seo', 'blog/old')], folders: ['blog', 'blog/old', 'empty'] },
}

describe('one tree of content types', () => {
  test('every kind together by name, each with its kind, folders after', () => {
    const { tree, folders, count } = contentTypeTree(KINDS)
    expect(tree.items.map((t) => [t.alias, t.kind])).toEqual([
      ['card', 'blocks'],
      ['home', 'pages'],
    ])
    expect(tree.folders.map((f) => f.name)).toEqual(['blog', 'empty'])
    const blog = folderNode(tree, 'blog')
    expect(blog?.items.map((t) => [t.alias, t.kind])).toEqual([
      ['hero', 'blocks'],
      ['post', 'pages'],
    ])
    expect(folderNode(tree, 'blog/old')?.items.map((t) => t.kind)).toEqual(['compositions'])
    expect(folders).toEqual(['blog', 'blog/old', 'empty'])
    expect(count).toBe(5)
    expect(countIn(blog)).toBe(3)
    expect(folderNode(tree, 'nowhere')).toBeUndefined()
  })

  test('each kind has its icon and its word', () => {
    expect(TYPE_KINDS.map((k) => [k.kind, k.icon, k.word])).toEqual([
      ['pages', 'icon-document', 'Page type'],
      ['blocks', 'icon-box', 'Block type'],
      ['compositions', 'icon-merge', 'Composition'],
      ['formTypes', 'icon-notepad', 'Form'],
    ])
    expect(kindOfType('compositions').word).toBe('Composition')
  })

  test('a type moves to any folder, whatever its kind; one that cannot move, nowhere', () => {
    const { folders } = contentTypeTree(KINDS)
    expect(moveTargets(item('seo', 'blog/old'), folders)).toEqual(['', 'blog', 'empty'])
    expect(moveTargets(item('legacy', '', false), folders)).toEqual([])
  })

  test('a folder is made in its folder and renamed where it is', () => {
    expect(folderChange('new', '', 'Blog')).toEqual({
      method: 'POST',
      body: { kind: 'pages', path: 'Blog' },
    })
    expect(folderChange('new', 'Blog', 'Posts').body.path).toBe('Blog/Posts')
    expect(folderChange('rename', 'Blog/Posts', 'News')).toEqual({
      method: 'PUT',
      body: { kind: 'pages', from: 'Blog/Posts', to: 'Blog/News' },
    })
  })

  test('a folder of forms is made and renamed the same way, with no kind', () => {
    expect(folderNamed('new', '', 'Blog')).toEqual({ method: 'POST', body: { path: 'Blog' } })
    expect(folderNamed('new', 'Blog', 'Posts')).toEqual({
      method: 'POST',
      body: { path: 'Blog/Posts' },
    })
    expect(folderNamed('rename', 'Blog', 'News')).toEqual({
      method: 'PUT',
      body: { from: 'Blog', to: 'News' },
    })
    expect(folderNamed('rename', 'Blog/Posts', 'News').body.to).toBe('Blog/News')
  })

  test('what an open type or a list opens down to', () => {
    expect(foldersTo('blog/old')).toEqual(['blog', 'blog/old'])
    expect(foldersTo('')).toEqual([])
  })
})

describe('the list of a row chosen', () => {
  test('a folder’s types and its folders’, in the tree’s order', () => {
    const { tree } = contentTypeTree(KINDS)
    expect(typesIn(tree).map((t) => t.alias)).toEqual(['card', 'home', 'hero', 'post', 'seo'])
    expect(typesIn(folderNode(tree, 'blog')).map((t) => [t.alias, t.folder])).toEqual([
      ['hero', 'blog'],
      ['post', 'blog'],
      ['seo', 'blog/old'],
    ])
  })

  test('its address names the folder, and only its own address does', () => {
    expect(contentTypesHref()).toBe('section/content/structure/content-types')
    expect(contentTypesHref('Spring sale/Old')).toBe(
      'section/content/structure/content-types/Spring%20sale/Old',
    )
    expect(folderInHref('/umbraco/section/content/structure/content-types')).toBe('')
    expect(folderInHref('/umbraco/section/content/structure/content-types/Spring%20sale/Old')).toBe(
      'Spring sale/Old',
    )
    expect(folderInHref('/umbraco/section/content/structure/content-typesX')).toBeUndefined()
    expect(folderInHref('/umbraco/section/content/structure')).toBeUndefined()
  })
})

describe('an open type', () => {
  test('opens in its editor, a new one starting as its kind', () => {
    expect(typeHref('abc')).toBe('section/content/structure/workspace/document-type/edit/abc')
    const NEW =
      'section/content/structure/workspace/document-type/create/parent/document-type-root/null'
    expect(TYPE_KINDS.map((kind) => newTypeHref(kind.preset))).toEqual([
      `${NEW}/page`,
      `${NEW}/element`,
      `${NEW}/composition`,
      `${NEW}/form`,
    ])
    expect(newTypeHref('composition', 'Spring sale/Old')).toBe(
      `${NEW}/composition?folder=Spring%20sale%2FOld`,
    )
  })

  test('a new one says the kind its address names (523)', () => {
    const at = (preset: string) => `/umbraco/${newTypeHref(preset, 'Shop')}`
    expect(TYPE_KINDS.map((kind) => kindOfNewTypeHref(at(kind.preset)))).toEqual([
      'pages',
      'blocks',
      'compositions',
      'formTypes',
    ])
    expect(
      kindOfNewTypeHref('/umbraco/section/content/structure/workspace/document-type/edit/abc'),
    ).toBeUndefined()
  })

  test('says its kind, found by its key', () => {
    expect(kindByKey(KINDS, 'key-seo')).toBe('compositions')
    expect(kindByKey(KINDS, 'key-home')).toBe('pages')
    expect(kindByKey(KINDS, 'key-none')).toBeUndefined()
  })
})

describe('media types, member types and data types (525)', () => {
  const row = {
    items: [
      {
        alias: 'photo',
        name: 'Photo',
        key: 'k-photo',
        icon: 'icon-picture',
        folder: 'Gallery',
        movable: true,
      },
      { alias: 'clip', name: 'Clip', key: 'k-clip', icon: 'icon-video', folder: '', movable: true },
    ],
    folders: ['Gallery', 'Archive'],
    builtIns: [
      {
        alias: 'Image',
        name: 'Image',
        key: 'k-image',
        icon: 'icon-picture',
        folder: '',
        movable: false,
      },
      {
        alias: 'File',
        name: 'File',
        key: 'k-file',
        icon: 'icon-document',
        folder: '',
        movable: false,
      },
    ],
  }

  test('each row: the site’s own in their folders, what ships by name, and both counted', () => {
    const { tree, folders, builtIns, count } = definitionRowTree(row)
    expect(tree.items.map((i) => i.alias)).toEqual(['clip'])
    expect(
      tree.folders.map((f) => [f.name, f.items.map((i: { alias: string }) => i.alias)]),
    ).toEqual([
      ['Archive', []],
      ['Gallery', ['photo']],
    ])
    expect(folders).toEqual(['Archive', 'Gallery'])
    expect(builtIns.map((i) => i.name)).toEqual(['File', 'Image'])
    expect(count).toBe(4)
    expect(BUILT_IN).toBe('Built in')
    expect(definitionRowTree(undefined).count).toBe(0)
  })

  test('a type opens in its editor, a new one in the folder it was made from', () => {
    expect(rowItemHref('data', 'abc')).toBe(
      'section/content/structure/workspace/data-type/edit/abc',
    )
    expect(newRowItemHref('media', 'Gallery/Old')).toBe(
      'section/content/structure/workspace/media-type/create/parent/media-type-root/null?folder=Gallery%2FOld',
    )
    expect(newRowItemHref('member')).toBe(
      'section/member-management/workspace/member-type/create/parent/member-type-root/null',
    )
    expect(rowItemHref('member', 'abc', 'section/settings/workspace')).toBe(
      'section/settings/workspace/member-type/edit/abc',
    )
  })

  test('a folder is changed in its own row', () => {
    expect(folderChange('new', 'Gallery', 'Old', 'media')).toEqual({
      method: 'POST',
      body: { kind: 'media', path: 'Gallery/Old' },
    })
  })
})
