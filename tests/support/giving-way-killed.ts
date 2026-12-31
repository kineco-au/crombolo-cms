/** A job killed in a turn it gives while its savepoint is open (story 1257), on the file named. */
import { asChangeWork, connect } from '@crombolo/data'

const db = await connect({ dialect: 'sqlite', file: process.argv[2] as string })
const hold = () => {
  const until = performance.now() + 220
  while (performance.now() < until);
}
await asChangeWork({ begins: async () => {}, happened: async () => {} }, () =>
  db.transaction(async (tx) => {
    await tx.exec("INSERT INTO line (says) VALUES ('outside')")
    await tx.exec('SAVEPOINT staging')
    await tx.exec("INSERT INTO line (says) VALUES ('inside')")
    setImmediate(() => {
      console.log('killed in its turn')
      process.kill(process.pid, 'SIGKILL')
    })
    hold()
    await tx.exec("INSERT INTO line (says) VALUES ('after')")
    console.log('it never gave way')
  }),
)
