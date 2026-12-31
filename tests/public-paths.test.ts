/** Story 1221: the paths a change may put in `public/`, and those that stand in each other's way. */
import { describe, expect, test } from 'bun:test'
import { publicInTheWay, publicPathProblem } from '../packages/server/src/public-paths.ts'

describe('a path in public/', () => {
  test.each([
    'logo.png',
    'a/b/c.txt',
    '.well-known/security.txt',
    '.gitkeep',
    'fonts/.gitkeep',
    'with space.pdf',
  ])('may be held: %p', (path) => expect(publicPathProblem(path)).toBeUndefined())

  test.each([
    '',
    '/logo.png',
    '../logo.png',
    'a/../b',
    'a//b',
    'a\\b',
    '.env',
    'a/.git/config',
    'a/.well-known/x',
  ])('may not: %p', (path) => expect(publicPathProblem(path)).toBeString())
})

describe('what is in the way', () => {
  const line = 'a line'
  const cases: Array<[string, Record<string, string | null>, string[], string[]]> = [
    ['nothing', { 'public/a.txt': line }, ['public/b.txt', 'public/c/a.txt'], []],
    ['the file it replaces', { 'public/a.txt': line }, ['public/a.txt'], []],
    [
      'another case on disk',
      { 'public/Logo.png': line },
      ['public/logo.png'],
      [
        'public/Logo.png and public/logo.png differ only in capital letters, which some servers take for one file.',
      ],
    ],
    [
      'one renamed to another case in the same change',
      { 'public/Logo.png': line, 'public/logo.png': null },
      ['public/logo.png'],
      [],
    ],
    [
      'two of the change itself',
      { 'public/a.txt': line, 'public/A.txt': line },
      [],
      [
        'public/A.txt and public/a.txt differ only in capital letters, which some servers take for one file.',
      ],
    ],
    [
      'a file where a folder goes',
      { 'public/a/b.txt': line },
      ['public/a'],
      ['public/a is a file, where the folder of public/a/b.txt goes.'],
    ],
    [
      'a folder where a file goes',
      { 'public/a': line },
      ['public/a/b.txt'],
      ['public/a is a file, where the folder of public/a/b.txt goes.'],
    ],
    [
      'a folder where a file goes, whose files go too',
      { 'public/a': line, 'public/a/b.txt': null },
      ['public/a/b.txt'],
      [],
    ],
    ['files that only go, or are no public file', { 'public/a': null, 'x/A': line }, ['x/a'], []],
  ]
  test.each(cases)('%s', (_, writes, there, says) => {
    expect(publicInTheWay(writes, there)).toEqual(says)
  })
})
