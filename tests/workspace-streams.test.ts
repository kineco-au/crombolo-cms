/**
 * Story 769: bodies passed between a node and a workspace's process: no faster than they are
 * read, whole whatever they hold, and stopped by either side.
 */

import { describe, expect, test } from 'bun:test'
import { AsyncLocalStorage } from 'node:async_hooks'
import {
  type Bodies,
  type BodyMessage,
  createBodies,
  offerAnswer,
  offerRequest,
  PIECE_BYTES,
  receivedAnswer,
  receivedRequest,
} from '../packages/server/src/workspace-streams.ts'

/** Two sides, each message taken in a turn of its own, as between processes. */
function sides() {
  const passed: BodyMessage[] = []
  const pass = (to: () => Bodies) => (message: BodyMessage) => {
    passed.push(message)
    setImmediate(() => to().take(structuredClone(message)))
  }
  const node: Bodies = createBodies(pass(() => child))
  const child: Bodies = createBodies(pass(() => node))
  return { node, child, passed }
}

const streamOf = (
  pieces: Array<Uint8Array | string>,
  on: { cancel?: (why: unknown) => void } = {},
) => {
  const left = [...pieces]
  let pulled = 0
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        pulled++
        const next = left.shift()
        if (next === undefined) controller.close()
        else controller.enqueue(next as Uint8Array)
      },
      cancel: on.cancel,
    },
    { highWaterMark: 0 },
  )
  return { stream, pulled: () => pulled }
}

describe('a body between a node and a process (story 769)', () => {
  test('arrives as it was, whatever its pieces are, none larger than a message carries', async () => {
    const { node, child, passed } = sides()
    const large = crypto.getRandomValues(new Uint8Array(PIECE_BYTES))
    const whole = new Uint8Array(PIECE_BYTES * 3 + 5)
    for (let at = 0; at < whole.length; at += 1000)
      whole.set(large.subarray(0, Math.min(1000, whole.length - at)), at)
    const { stream } = streamOf([whole, new Uint8Array(0), 'text', large.subarray(10, 20)])
    const { body, sent } = child.send(stream)
    const arrived = new Uint8Array(await new Response(node.receive(body).stream).arrayBuffer())
    await sent
    expect(arrived).toEqual(
      new Uint8Array(Buffer.concat([whole, Buffer.from('text'), large.subarray(10, 20)])),
    )
    const sizes = passed.flatMap((one) => (one.type === 'body-piece' ? [one.bytes.byteLength] : []))
    expect(Math.max(...sizes)).toBe(PIECE_BYTES)
    // A view crosses as itself, not with the buffer it is of.
    for (const one of passed)
      if (one.type === 'body-piece') expect(one.bytes.buffer.byteLength).toBe(one.bytes.byteLength)
    expect([node.size, child.size]).toEqual([0, 0])
  })

  test('is read only as it is asked for', async () => {
    const { node, child } = sides()
    const { stream, pulled } = streamOf(Array.from({ length: 50 }, () => 'x'))
    const reader = node.receive(child.send(stream).body).stream.getReader()
    await Bun.sleep(20)
    expect(pulled()).toBe(0)
    await reader.read()
    await reader.read()
    await Bun.sleep(20)
    expect(pulled()).toBe(2)
  })

  test('is stopped at its source once its reader leaves', async () => {
    const { node, child } = sides()
    let why: unknown
    const { stream } = streamOf(['a', 'b'], { cancel: (reason) => (why = reason) })
    const { body, sent } = child.send(stream)
    const reader = node.receive(body).stream.getReader()
    await reader.read()
    await reader.cancel(new Error('gone'))
    await sent
    expect((why as Error).message).toBe('gone')
    expect([node.size, child.size]).toEqual([0, 0])
  })

  test('fails for its reader where its source fails, or the other side goes', async () => {
    const { node, child } = sides()
    const broken = new ReadableStream<Uint8Array>({
      pull() {
        throw new Error('It broke.')
      },
    })
    expect(new Response(node.receive(child.send(broken).body).stream).text()).rejects.toThrow(
      'It broke.',
    )
    const odd = streamOf([3 as never]).stream
    expect(new Response(node.receive(child.send(odd).body).stream).text()).rejects.toThrow(
      'only bytes or text',
    )
    const waiting = new Response(node.receive(99).stream).text()
    node.close('The process stopped.')
    expect(waiting).rejects.toThrow('The process stopped.')
  })

  test('is read in the context it was offered in', async () => {
    const { node, child } = sides()
    const scope = new AsyncLocalStorage<string>()
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          controller.enqueue(new TextEncoder().encode(scope.getStore() ?? 'none'))
          controller.close()
        },
      },
      { highWaterMark: 0 },
    )
    const { body } = scope.run('the request', () => child.send(stream))
    expect(await new Response(node.receive(body).stream).text()).toBe('the request')
  })

  test('a request and an answer cross with their heads', async () => {
    const { node, child } = sides()
    const asked = offerRequest(
      node,
      new Request('http://shop.test/api/x?y=1', {
        method: 'PUT',
        body: 'hello',
        headers: { 'content-type': 'text/odd', cookie: 'a=1' },
      }),
    )
    const { request } = receivedRequest(child, asked.crossed, new AbortController().signal)
    expect([request.method, request.url, request.headers.get('content-type')]).toEqual([
      'PUT',
      'http://shop.test/api/x?y=1',
      'text/odd',
    ])
    expect(request.headers.get('cookie')).toBe('a=1')
    expect(await request.text()).toBe('hello')

    const headers = new Headers({ 'x-one': '1' })
    headers.append('set-cookie', 'a=1')
    headers.append('set-cookie', 'b=2')
    const { crossed } = offerAnswer(child, new Response('made', { status: 201, headers }))
    const { response } = receivedAnswer(node, crossed)
    expect(response.status).toBe(201)
    expect(response.headers.getSetCookie()).toEqual(['a=1', 'b=2'])
    expect(await response.text()).toBe('made')
    expect(offerAnswer(child, new Response(null, { status: 204 })).crossed.body).toBeUndefined()
    expect(
      offerRequest(node, new Request('http://shop.test/', { method: 'GET' })).body,
    ).toBeUndefined()
  })
})
