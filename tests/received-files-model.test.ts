/**
 * Story 548: what the live side's Received files says of each file, its filters by where a
 * file came from, and the folders a copy may go in.
 */
import { describe, expect, test } from 'bun:test'
import {
  addedLine,
  FOLDER_TYPE,
  foldersOf,
  fromWords,
  moreFolders,
  receivedFilters,
  receivedHref,
  receivedQuery,
  receivedRow,
  typeWords,
} from '../packages/backoffice-host/plugin/received-files-model.js'

const format = (iso: string) => iso.slice(0, 10)

describe('received files on the live side (548)', () => {
  test('the filters offer everything, forms, each form and what was made there', () => {
    const options = receivedFilters([{ key: 'k1', name: 'Contact us' }], 'form:k1')
    expect(options.map((o) => [o.value, o.name, o.selected])).toEqual([
      ['', 'Everything', false],
      ['forms', 'Sent with forms', false],
      ['form:k1', 'Contact us', true],
      ['media', 'Made on the live site', false],
    ])
    expect(receivedQuery('')).toEqual({})
    expect(receivedQuery('forms')).toEqual({ from: 'forms' })
    expect(receivedQuery('media')).toEqual({ from: 'media' })
    expect(receivedQuery('form:k1')).toEqual({ from: 'forms', form: 'k1' })
    expect(receivedHref('/crombolo')).toBe('/crombolo/live/section/approvals/view/received')
  })

  test('where a file came from, in a few words', () => {
    expect(fromWords({ kind: 'form', form: { name: 'Contact us' } } as never)).toBe(
      'Sent with Contact us',
    )
    expect(fromWords({ kind: 'member', name: 'Jo' })).toBe('By Jo')
    expect(fromWords({ kind: 'extension', name: 'Gallery' })).toBe('Through Gallery')
    expect(fromWords({ kind: 'extension', name: 'Gallery', member: 'Jo' })).toBe(
      'Jo, through Gallery',
    )
  })

  test('a row: name, where from, when, size, type, a preview for a picture, earlier copies', () => {
    const row = receivedRow(
      {
        id: 'e-1-0',
        name: 'cv.pdf',
        bytes: 2048,
        mime: 'application/pdf',
        at: '2026-12-08T10:00:00.000Z',
        from: { kind: 'form', form: { name: 'Jobs' } },
        added: [
          {
            at: '2026-12-09T09:00:00.000Z',
            by: 'Ana',
            folder: 'Applications',
            link: 'section/content/media/workspace/media/edit/k',
          },
        ],
      },
      format,
    )
    expect(row).toEqual({
      id: 'e-1-0',
      name: 'cv.pdf',
      from: 'Sent with Jobs',
      when: '2026-12-08',
      size: '2 KB',
      type: 'PDF',
      picture: false,
      added: [
        {
          text: 'Added 2026-12-09 by Ana, to Applications',
          link: 'section/content/media/workspace/media/edit/k',
        },
      ],
    })
    expect(
      receivedRow({ ...row, mime: 'image/png', bytes: 1, at: '', from: {} } as never).picture,
    ).toBe(true)
    expect(typeWords({ name: 'photo', mime: 'image/jpeg' })).toBe('JPEG')
    expect(addedLine({ at: 'x', by: 'Jo', folder: 'Media', link: 'l' }, () => 'today').text).toBe(
      'Added today by Jo, to Media',
    )
  })

  test('the picker lists only folders, and reads on while a page held nothing else', () => {
    const items = [
      { id: 'a', hasChildren: true, mediaType: { id: FOLDER_TYPE }, variants: [{ name: 'Jobs' }] },
      { id: 'b', mediaType: { id: 'image-type' }, variants: [{ name: 'photo' }] },
    ]
    expect(foldersOf(items)).toEqual([{ key: 'a', name: 'Jobs', hasChildren: true }])
    expect(moreFolders(items, 300, 100)).toBe(false)
    expect(moreFolders(items.slice(0, 1), 300, 100)).toBe(true)
    expect(moreFolders(items.slice(0, 1), 100, 100)).toBe(false)
  })
})
