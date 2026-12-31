/** Story 1122: the times a file or a change gives a page or a Library item, which are left out. */

export interface TimeLeft {
  name: string
  culture: string | null
  action: 'publish' | 'unpublish'
  date: string
}

/** Each time left out, as an import or a staging says it. Pure. */
export function timeLeftWords(
  { name, culture, action, date }: TimeLeft,
  /** Whether it comes into a change that can be scheduled, or straight into Main. */
  into: 'change' | 'main',
  now = new Date(),
): string {
  const at = new Date(date)
  if (Number.isNaN(at.getTime()))
    return `“${name}” had a time that can’t be read, so it was left out.`
  const was = `“${name}”${culture ? ` in ${culture}` : ''} was to ${
    action === 'publish' ? 'go live' : 'come down'
  } on ${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`
  if (at <= now) return `${was}. That has passed, so the time was left out.`
  return into === 'change'
    ? `${was}. Schedule this change to keep that time.`
    : `${was}. A page has no time of its own, so the time was left out.`
}

/** The times a change from a site before 0.118.0 gives a page. Pure. */
export const timesOfEntries = (
  name: string,
  entries: ReadonlyArray<{
    culture: string | null
    publishTime: string | null
    unpublishTime: string | null
  }>,
): TimeLeft[] =>
  entries.flatMap(({ culture, publishTime, unpublishTime }) => [
    ...(publishTime ? [{ name, culture, action: 'publish' as const, date: publishTime }] : []),
    ...(unpublishTime
      ? [{ name, culture, action: 'unpublish' as const, date: unpublishTime }]
      : []),
  ])

/** The times a file gives an item. Pure. */
export const timesOfNode = (node: {
  key: string
  variants: ReadonlyArray<{ culture: string | null; name: string }>
  schedule?: ReadonlyArray<Omit<TimeLeft, 'name'>>
}): TimeLeft[] =>
  (node.schedule ?? []).map(({ culture, action, date }) => ({
    name: (node.variants.find((v) => v.culture === culture) ?? node.variants[0])?.name || node.key,
    culture,
    action,
    date,
  }))
