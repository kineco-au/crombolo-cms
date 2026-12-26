/** Story 868: how a person is drawn with no picture, and their pictures asked for together. */
import { describe, expect, test } from 'bun:test'
import { peoplePictures } from '../packages/backoffice-host/plugin/people-pictures.js'
import {
  AVATAR_HUES,
  avatarHue,
  initials,
} from '../packages/backoffice-host/plugin/person-model.js'

describe('a person with no picture', () => {
  test('has up to two initials', () => {
    expect(['Alex Morgan', 'jordan van der wu', 'admin', '', '🦊 Fox'].map(initials)).toEqual([
      'AM',
      'JW',
      'A',
      '?',
      '🦊F',
    ])
  })

  test('always takes the same colour, and names spread across them', () => {
    expect(avatarHue('Alex Morgan')).toBe(avatarHue('Alex Morgan'))
    const hues = new Set(
      ['Alex', 'Jordan Wu', 'Sara Kim', 'Riley Park', 'Sam', 'Admin'].map(avatarHue),
    )
    expect(hues.size).toBeGreaterThan(2)
    for (const hue of hues) expect(hue).toBeLessThan(AVATAR_HUES)
    expect(avatarHue('')).toBe(0)
  })
})

describe("people's pictures", () => {
  const settled = () => Bun.sleep(5)
  const site = () => {
    const kept = new Map([['ada', 'data:ada']])
    const asked: string[][] = []
    const pictures = peoplePictures(async (ids: string[]) => {
      asked.push(ids)
      return {
        people: ids.flatMap((id) =>
          kept.has(id) ? [{ id, picture: kept.get(id) as string }] : [],
        ),
      }
    })
    return { kept, asked, pictures }
  }

  test('named in the same moment are asked for once, each of them once', async () => {
    const { asked, pictures } = site()
    let told = 0
    for (const key of ['ada', 'ADA', 'tom', 'ada'])
      pictures.follow(key, () => {
        told++
      })
    await settled()
    expect(asked).toEqual([['ada', 'tom']])
    expect([pictures.of('Ada'), pictures.of('tom'), told]).toEqual(['data:ada', undefined, 3])
    pictures.follow('ada', () => {})
    await settled()
    expect(asked).toHaveLength(1)
  })

  test('are asked for a hundred at a time', async () => {
    const { asked, pictures } = site()
    for (let n = 0; n < 230; n++) pictures.follow(`p${n}`, () => {})
    await settled()
    expect(asked.map((ids) => ids.length)).toEqual([100, 100, 30])
  })

  test('changed are read again where they are shown, and not where they are not', async () => {
    const { kept, asked, pictures } = site()
    const seen: Array<string | undefined> = []
    const stop = pictures.follow('ada', () => seen.push(pictures.of('ada')))
    await settled()
    kept.set('ada', 'data:new')
    pictures.changed('ADA')
    pictures.changed('nobody')
    await settled()
    kept.delete('ada')
    pictures.changed('ada')
    await settled()
    expect(seen).toEqual(['data:ada', 'data:new', undefined])
    stop()
    pictures.changed('ada')
    await settled()
    expect(asked).toHaveLength(3)
    pictures.follow('ada', () => {})
    await settled()
    expect(asked).toHaveLength(4)
  })

  test('that could not be read are asked for again the next time', async () => {
    let fails = true
    const pictures = peoplePictures(async (ids: string[]) => {
      if (fails) throw new Error('Not answering')
      return { people: ids.map((id) => ({ id, picture: 'data:x' })) }
    })
    pictures.follow('ada', () => {})
    await settled()
    fails = false
    pictures.follow('ada', () => {})
    await settled()
    expect(pictures.of('ada')).toBe('data:x')
  })
})
