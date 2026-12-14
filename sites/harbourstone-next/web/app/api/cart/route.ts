import { cookies } from 'next/headers'
import { crombolo } from '@/lib/crombolo'

/** How many items the visitor's cart holds, for the header's link; never kept. */
export async function GET() {
  const id = (await cookies()).get('harbourstone-cart')?.value
  const cart = id ? await crombolo.cart.read(id).catch(() => undefined) : undefined
  return Response.json(
    { quantity: cart?.quantity ?? 0 },
    { headers: { 'cache-control': 'no-store' } },
  )
}
