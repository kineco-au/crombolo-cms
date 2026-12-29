/** A server left running on a SQLite site as it is restored: it is seen, and says when what it wrote has gone. */
import { connect, touchServer, writeKeyValue } from '@crombolo/data'

const db = await connect({ dialect: 'sqlite', file: process.env.SITE_DATABASE as string })
await writeKeyValue(db, 'left', 'here')
let before = -1
for (;;) {
  await touchServer(db, { nodeId: 'web-1', version: '1.0.0', revision: '', role: 'web' })
  const { n } = await db.q
    .selectFrom('key_value')
    .select((eb) => eb.fn.countAll().as('n'))
    .where('key', '=', 'left')
    .executeTakeFirstOrThrow()
  if (Number(n) !== before) console.log(`left: ${n}`)
  before = Number(n)
  await Bun.sleep(500)
}
