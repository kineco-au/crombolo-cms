import { expect } from 'bun:test'
import { BACKOFFICE } from './harness.ts'

type Caller = { call(path: string, init?: RequestInit): Promise<Response> }

/** A page that is not live in Main set to go live with its workspace, as a member asks it. */
export async function bringBack(by: Caller, page: string, workspace: string) {
  const back = await by.call(`${BACKOFFICE}/crombolo/api/publishing/bring-back`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'crombolo-workspace': workspace },
    body: JSON.stringify({ page }),
  })
  expect(back.status, await back.clone().text()).toBe(200)
  expect(await back.json()).toMatchObject({ outcome: 'done' })
}
