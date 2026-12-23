import { localPath } from '@crombolo/next-integration/route-handlers'
import { crombolo } from '@/lib/crombolo'

/** The form the page at `?path=` places; none for a page that places none. */
async function placed(request: Request): Promise<string | undefined> {
  const page = await crombolo.page(localPath(new URL(request.url).searchParams.get('path')))
  if (!page.ok) return undefined
  const { enquiryForm } = page.value.properties as { enquiryForm?: { id?: string } | null }
  return enquiryForm?.id
}

const answer = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

/** Drawn fresh for `<PlacedEnquiryForm>`: its token carries when it was drawn, so it is never kept. */
export async function GET(request: Request) {
  const id = await placed(request)
  const form = id ? await crombolo.fresh.form(id) : undefined
  return form ? answer(form) : answer(null, 404)
}

/** Sends it, with the signed fields it was drawn with, and says what the CMS did. */
export async function POST(request: Request) {
  const id = await placed(request)
  return id ? answer(await crombolo.sendForm(id, await request.formData())) : answer(null, 404)
}
