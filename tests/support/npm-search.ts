/** The registry's search as npm answers one (story 872). */

export interface Searched {
  name: string
  keywords: readonly string[]
}

/** The packages with every keyword named, in pages; other text only orders npm's answer. */
export function npmSearch<T extends Searched>(url: URL, packages: readonly T[]): Response {
  const text = url.searchParams.get('text') ?? ''
  if (text.length > 64) return Response.json({ code: 'ERR_TEXT_LENGTH' }, { status: 400 })
  const asked = /(?:^|\s)keywords:(\S+)/.exec(text)?.[1]?.split(',') ?? []
  const found = packages.filter((pkg) => asked.every((keyword) => pkg.keywords.includes(keyword)))
  const from = Number(url.searchParams.get('from') ?? 0)
  const size = Math.min(Number(url.searchParams.get('size') ?? 20), 250)
  return Response.json({
    objects: found.slice(from, from + size).map((pkg) => ({ package: pkg })),
    total: found.length,
  })
}
