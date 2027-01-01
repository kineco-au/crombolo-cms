/** Story 1355: a save asked for while a file is on its way waits for it, and is made once. */
import { describe, expect, test } from 'bun:test'
import { UploadsUnderWay } from '../packages/backoffice-host/plugin/uploads-under-way.js'

const soon = () => new Promise((resolve) => setTimeout(resolve, 5))

function saving() {
  const uploads = new UploadsUnderWay()
  const saves: string[] = []
  return {
    uploads,
    saves,
    save: (name: string) =>
      uploads.save(async () => {
        saves.push(name)
        return name
      }),
  }
}

describe('a save while files are on their way (story 1355)', () => {
  test('is made at once where none is', () => {
    const { save, saves } = saving()
    save('one')
    expect(saves).toEqual(['one'])
  })

  test('waits for the last of them, and asked for twice is made once', async () => {
    const { uploads, save, saves } = saving()
    uploads.tell('en', true)
    uploads.tell('da', true)
    const both = Promise.all([save('one'), save('two')])
    uploads.tell('en', false)
    await soon()
    expect(saves).toEqual([])
    uploads.tell('da', false)
    expect(await both).toEqual(['one', 'one'])
    expect(saves).toEqual(['one'])
  })

  test('waits again for a file chosen as the one before it arrived', async () => {
    const { uploads, save, saves } = saving()
    uploads.tell('en', true)
    const saved = save('one')
    uploads.tell('en', false)
    uploads.tell('en', true)
    await soon()
    expect(saves).toEqual([])
    uploads.tell('en', false)
    await saved
    expect(saves).toEqual(['one'])
  })

  test('the next one is a save of its own, and one that is refused holds nothing back', async () => {
    const { uploads, save, saves } = saving()
    uploads.tell('en', true)
    const refused = uploads.save(() => Promise.reject('no'))
    uploads.tell('en', false)
    await expect(refused).rejects.toBe('no')
    await save('two')
    expect(saves).toEqual(['two'])
  })
})
