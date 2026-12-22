/**
 * Story 726: `interceptable` given an action: on the live site, or outside any request, the
 * action itself; anywhere else the action run as a wrapped one, whose writes through `site()`
 * are the visit's scratch store's. Still an action to the loader, a form and an island.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type ActionContext, ok } from '@crombolo/common'
import { interceptable } from '@crombolo/crombolo/server'
import {
  inScratch,
  interceptionScope,
  isInterceptableAction,
  loadActions,
  scratchScope,
} from '@crombolo/render'
import { writeFiles } from './support/schema-files.ts'

const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

const at = <T>(place: { preview: boolean; workspace?: string }, run: () => T) =>
  interceptionScope({ place: { workspace: undefined, ...place }, intercepted: [] }, run)

/** An action that says whether its writes would be scratch, and what it was given. */
const action = async (form: FormData, context: ActionContext) =>
  ok({ scratch: inScratch(), name: form.get('name'), workspace: context.workspace })

const context = { workspace: 'Spring sale' } as unknown as ActionContext

describe('interceptable(action)', () => {
  test('answers a function that is the action on the live site and outside any request', async () => {
    const wrapped = interceptable(action)
    expect(typeof wrapped).toBe('function')
    expect(wrapped).not.toBe(action)
    const form = new FormData()
    form.set('name', 'Ada')
    const outside = await wrapped(form, context)
    expect(outside.isOk() && outside.value).toEqual({
      scratch: false,
      name: 'Ada',
      workspace: 'Spring sale',
    })
    const live = await at({ preview: false }, () => wrapped(form, context))
    expect(live.isOk() && live.value.scratch).toBe(false)
  })

  test('anywhere else its writes are scratch, in a preview and a workspace alike', async () => {
    const wrapped = interceptable(action)
    for (const place of [
      { preview: true },
      { preview: false, workspace: 'Spring sale' },
      { preview: true, workspace: 'Spring sale' },
    ]) {
      const answer = await at(place, () => wrapped(new FormData(), context))
      expect(answer.isOk() && answer.value.scratch).toBe(true)
    }
    // An action that is not wrapped is untouched.
    const plain = await at({ preview: true }, () => action(new FormData(), context))
    expect(plain.isOk() && plain.value.scratch).toBe(false)
  })

  test('the scratch scope alone is nothing on the live site', () => {
    expect(at({ preview: false }, () => scratchScope(() => inScratch()))).toBe(false)
    expect(at({ preview: true }, () => scratchScope(() => inScratch()))).toBe(true)
    expect(scratchScope(() => inScratch())).toBe(false)
  })

  test('keeps its name, is marked, and is wrapped once', () => {
    async function register() {
      return ok(null)
    }
    const wrapped = interceptable(register)
    expect(wrapped.name).toBe('register')
    expect(isInterceptableAction(wrapped)).toBe(true)
    expect(isInterceptableAction(register)).toBe(false)
    expect(interceptable(wrapped)).toBe(wrapped)
  })

  test('is still an action to the loader, by its export', async () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const root = mkdtempSync(join(process.cwd(), 'output', 'interceptable-action-'))
    dirs.push(root)
    writeFiles(root, {
      'actions/account.ts': `import { interceptable } from '@crombolo/crombolo/server'
export const register = interceptable(async () => ({ ok: true }))
export async function plain() {}
`,
    })
    const loaded = await loadActions(root)
    expect(loaded.problems).toEqual([])
    expect([...loaded.ids].sort()).toEqual(['account.plain', 'account.register'])
    const register = loaded.byId('account.register')
    expect(isInterceptableAction(register)).toBe(true)
    expect(loaded.idOf(register)).toBe('account.register')
  })

  test('the types: an action in, the same action out', () => {
    const typed = interceptable(async (_form: FormData, _context: ActionContext) => ok(1))
    const answer: Promise<{ isOk(): boolean }> = typed(new FormData(), context)
    expect(answer).toBeInstanceOf(Promise)
    void interceptable(
      async () => 1,
      // @ts-expect-error an operation is still given what it does, as words
      async () => 2,
    )
  })
})
