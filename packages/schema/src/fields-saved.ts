interface Field {
  key: string
  alias: string
}

/**
 * Which of a type's fields a sync saves, `files` as the new files have them and `before` as the type
 * has them now. Under a prepared sync each field a server on the old files reads is kept by its name
 * until the cut-over, and one of the files that needs the name waits (story 1127). Pure.
 */
export function fieldsSaved<F extends Field, B extends Field>(
  files: readonly F[],
  before: readonly B[],
  prepared: boolean,
) {
  const idOf = ({ key }: Field) => key.toLowerCase()
  const nowAt = new Map(files.map((field) => [idOf(field), field.alias]))
  const wasAt = new Map(before.map((field) => [idOf(field), field.alias]))
  const fresh = files.filter((field) => !wasAt.has(idOf(field)))
  const renamed = before.flatMap((field): Array<[string, string]> => {
    const now = nowAt.get(idOf(field))
    return now === undefined || now === field.alias ? [] : [[field.alias, now]]
  })
  // One of the same name with another key is the same field, saved with it.
  const again = new Set(fresh.map(({ alias }) => alias))
  const retired = before
    .filter((field) => !nowAt.has(idOf(field)) && !again.has(field.alias))
    .map(({ alias }) => alias)
  const from = new Set(renamed.map(([alias]) => alias))
  const waiting = prepared ? fresh.filter(({ alias }) => from.has(alias)) : []
  const same = new Set(before.filter((field) => !nowAt.has(idOf(field))).map(({ alias }) => alias))
  const created = fresh.filter(({ alias }) => !same.has(alias)).length - waiting.length
  const kept = new Set(prepared ? [...from, ...retired] : [])
  const saved: Array<F | B> = prepared
    ? [
        ...files.filter(
          (field) =>
            !waiting.includes(field) && (wasAt.get(idOf(field)) ?? field.alias) === field.alias,
        ),
        ...before.filter(({ alias }) => kept.has(alias)),
      ]
    : [...files]
  return { saved, waiting, renamed, retired, created }
}
