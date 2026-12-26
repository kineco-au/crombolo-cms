/**
 * The pictures of the people a screen names (story 868), asked for together: those wanted in the
 * same moment go in one request, and each is kept until it changes. Pure but for the reading.
 */
import { callerOf } from './api.js'

/** How many people one request may name. */
const MOST = 100

/**
 * @param {(ids: string[]) => Promise<{ people: Array<{ id: string, picture: string }> }>} read
 * @param {(ask: () => void) => void} [soon]
 */
export function peoplePictures(read, soon = (ask) => setTimeout(ask, 0)) {
  /** @type {Map<string, { picture?: string, told: Set<() => void> }>} */
  const people = new Map()
  const wanted = new Set()
  const idOf = (key) => String(key).toLowerCase()

  async function readSome(ids) {
    try {
      const answer = await read(ids)
      const found = new Map(answer.people.map((p) => [idOf(p.id), p.picture]))
      for (const id of ids) {
        const person = people.get(id)
        if (!person || person.picture === found.get(id)) continue
        person.picture = found.get(id)
        for (const tell of person.told) tell()
      }
    } catch {
      // Their initials stand in, and they are asked for again the next time they are named.
      for (const id of ids) if (!people.get(id)?.picture) people.get(id).failed = true
    }
  }

  function ask(id) {
    if (wanted.size === 0)
      soon(() => {
        const ids = [...wanted]
        wanted.clear()
        for (let at = 0; at < ids.length; at += MOST) void readSome(ids.slice(at, at + MOST))
      })
    wanted.add(id)
  }

  return {
    /** The person's picture as it is known now. */
    of: (key) => people.get(idOf(key))?.picture,

    /** Follows a person's picture, telling of each change until the returned function is called. */
    follow(key, tell) {
      const id = idOf(key)
      const known = people.get(id)
      const person = known ?? { told: new Set() }
      if (!known || known.failed) {
        person.failed = false
        people.set(id, person)
        ask(id)
      }
      person.told.add(tell)
      return () => person.told.delete(tell)
    },

    /** A person's picture is another one now: read again where it is shown, else forgotten. */
    changed(key) {
      const id = idOf(key)
      const person = people.get(id)
      if (!person) return
      if (person.told.size > 0) ask(id)
      else people.delete(id)
    },
  }
}

const call = callerOf('people-pictures')

export const pictures = peoplePictures((ids) => call(`?ids=${ids.join(',')}`))
