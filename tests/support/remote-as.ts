import { DEVICE_CODE_GRANT, REMOTE_CLIENT_ID } from '@crombolo/auth'
import { REMOTE_API_PATH } from '@crombolo/server'
import { type Harness, ORIGIN, V1 } from './harness.ts'

const SECURITY = `${V1}/security/back-office`
const ENV = `${REMOTE_API_PATH}/environments/production`

/** The remote API as the command line calls it, signed in as whoever `person` is. */
export async function remoteAs(person: Harness) {
  const form = (fields: Record<string, string>) =>
    person.server.fetch(
      new Request(`${ORIGIN}${SECURITY}/${fields.grant_type ? 'token' : 'device'}`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(fields).toString(),
      }),
    )
  const codes = (await (await form({ client_id: REMOTE_CLIENT_ID })).json()) as {
    device_code: string
    user_code: string
  }
  await person.post(`${SECURITY}/device/decide`, { userCode: codes.user_code, approve: true })
  const { access_token } = (await (
    await form({
      grant_type: DEVICE_CODE_GRANT,
      device_code: codes.device_code,
      client_id: REMOTE_CLIENT_ID,
    })
  ).json()) as { access_token: string }
  return (path: string, method = 'GET', body?: unknown, workspace?: string) =>
    person.server.fetch(
      new Request(`${ORIGIN}${ENV}/${path}`, {
        method,
        headers: {
          authorization: `Bearer ${access_token}`,
          'content-type': 'application/json',
          ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
}
