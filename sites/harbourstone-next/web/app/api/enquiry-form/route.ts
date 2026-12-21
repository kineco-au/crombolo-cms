import { localPath } from '@crombolo/next-integration/route-handlers'
import { crombolo } from '@/lib/crombolo'

/**
 * The form the page at `?path=` places, drawn fresh for `<PlacedEnquiryForm>`: its token
 * carries when it was drawn, so it is never kept. Only a form a page places is answered.
 */
export async function GET(request: Request) {
  const page = await crombolo.page(localPath(new URL(request.url).searchParams.get('path')))
  const picked = page.ok
    ? ((page.value.properties as Record<string, unknown>).enquiryForm as { id?: string } | null)
    : undefined
  const form = picked?.id ? await crombolo.fresh.form(picked.id) : undefined
  if (!form) return Response.json(null, { status: 404, headers: { 'cache-control': 'no-store' } })
  return Response.json(form, { headers: { 'cache-control': 'no-store' } })
}
