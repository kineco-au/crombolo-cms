/** `<plugin>/api/recycle-bin`: what the back office's list of the recycle bin reads (story 1154). */
import type { Principal } from '@crombolo/api-management/domain'
import type { Db } from '@crombolo/data'
import { binList, binnedItem, binRestore } from './bin-list.ts'
import { type Gate, read, routeTable } from './route-table.ts'
import { BIN_KINDS } from './undo.ts'

export interface BinRouteOptions {
  db: Db
  recycleBinDays: number
  /** The workspace the request works in, by its id; none for Main. */
  workspace(): number | undefined
  locked(): boolean
}

interface Call {
  url: URL
  principal: Principal
}

const KEY = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const MOST = 200

const notThere = () =>
  Response.json({ message: 'It isn’t in the recycle bin any more.' }, { status: 404 })

const whole = (text: string | null, otherwise: number) =>
  text !== null && /^\d{1,9}$/.test(text) ? Number(text) : otherwise

export function createBinRoutes({ db, recycleBinDays, workspace, locked }: BinRouteOptions) {
  const asked = (person: Principal) => ({
    person,
    recycleBinDays,
    workspace: workspace(),
    locked: locked(),
  })
  const routes = routeTable<Call>([
    read('items/:key', async ({ principal }, { key = '' }) => {
      const found = KEY.test(key) ? await binnedItem(db, key, asked(principal)) : undefined
      return found ? Response.json(found) : notThere()
    }),
    read('items/:key/restore', async ({ url, principal }, { key = '' }) => {
      const to = url.searchParams.get('to')
      if (to !== null && to !== 'top' && !KEY.test(to))
        return Response.json({ message: 'There is no such place.' }, { status: 400 })
      const found = KEY.test(key)
        ? await binRestore(db, key, to === 'top' ? null : (to ?? undefined), asked(principal))
        : undefined
      return found ? Response.json(found) : notThere()
    }),
    read(':kind', async ({ url, principal }, params) => {
      const kind = BIN_KINDS.find((one) => one === params.kind)
      if (!kind) return undefined
      const found = await binList(db, kind, {
        ...asked(principal),
        search: url.searchParams.get('search') ?? '',
        skip: whole(url.searchParams.get('skip'), 0),
        take: Math.min(MOST, whole(url.searchParams.get('take'), 50)),
      })
      return found
        ? Response.json(found)
        : Response.json({ message: 'You may not open this recycle bin.' }, { status: 403 })
    }),
  ])
  return {
    routes,
    handle: (request: Request, principal: Principal, what: string, gate: Gate) =>
      routes.handle(request, what, { url: new URL(request.url), principal }, gate),
  }
}
