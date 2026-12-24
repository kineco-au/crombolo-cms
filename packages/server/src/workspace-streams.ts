/**
 * Requests and answers passed between a node and a workspace's own process (story 769), their
 * bodies as streams either way: a piece goes only once the reader at the other end asks for it,
 * so neither side holds more of a body than one piece, and a reader who stops stops the sender.
 * docs/workspaces.md, "Its routes".
 */
import { AsyncLocalStorage } from 'node:async_hooks'

/** The most of a body one message carries. */
export const PIECE_BYTES = 64 * 1024

/**
 * A body's messages, by the number its sender gave it. The two sides number theirs apart:
 * `body-piece` and `body-end` come from a body's sender, `body-pull` and `body-stop` from its
 * reader.
 */
export type BodyMessage =
  | { type: 'body-pull'; body: number }
  | { type: 'body-piece'; body: number; bytes: Uint8Array }
  | { type: 'body-end'; body: number; error?: string }
  | { type: 'body-stop'; body: number; why?: string }

const BODY_MESSAGES: ReadonlySet<string> = new Set([
  'body-pull',
  'body-piece',
  'body-end',
  'body-stop',
])

export const isBodyMessage = (message: { type: string }): message is BodyMessage =>
  BODY_MESSAGES.has(message.type)

const words = (error: unknown): string => (error instanceof Error ? error.message : String(error))

function bytesOf(value: unknown): Uint8Array {
  if (typeof value === 'string') return new TextEncoder().encode(value)
  if (value instanceof Uint8Array) return value
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  throw new TypeError('A body may hold only bytes or text.')
}

/** A body on its way to the other side. */
export interface SentBody {
  body: number
  /** Settled once it has ended, failed or been stopped; never rejects. */
  sent: Promise<void>
  /** Stops reading it, telling the other side nothing. */
  stop(why: string): void
  /** Takes back one nobody has begun to read, left as it was; false where someone has. */
  release(): boolean
}

/** A body arriving from the other side. */
export interface ReceivedBody {
  stream: ReadableStream<Uint8Array>
  /** Whether any of it has been asked for, or something holds it to read. */
  readonly begun: boolean
  /** Ends it as failed, telling the other side nothing. */
  stop(why: string): void
}

/** One side's bodies, `post` sending to the other. */
export function createBodies(post: (message: BodyMessage) => void) {
  const sending = new Map<number, { pull(): void; stop(why: string): void }>()
  const receiving = new Map<number, { piece(bytes: Uint8Array): void; end(error?: string): void }>()
  let next = 1

  return {
    /**
     * Offers a body, read in the context this is called in; throws where it is being read already.
     * It is not touched until the other side asks for some of it.
     */
    send(stream: ReadableStream<Uint8Array>): SentBody {
      if (stream.locked) throw new TypeError('The body is being read already.')
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
      const here = AsyncLocalStorage.snapshot()
      const body = next++
      let rest: Uint8Array | undefined
      let reading = false
      let over = false
      let settled!: () => void
      const sent = new Promise<void>((resolve) => {
        settled = resolve
      })
      const settle = () => {
        over = true
        sending.delete(body)
        settled()
      }
      const piece = async () => {
        if (over || reading) return
        reading = true
        try {
          let bytes = rest
          while (!bytes || bytes.byteLength === 0) {
            reader ??= stream.getReader()
            const { done, value } = await reader.read()
            if (over) return
            if (done) {
              post({ type: 'body-end', body })
              settle()
              return
            }
            bytes = bytesOf(value)
          }
          rest = bytes.byteLength > PIECE_BYTES ? bytes.subarray(PIECE_BYTES) : undefined
          // Copied: a view would cross with the whole buffer it is of.
          post({ type: 'body-piece', body, bytes: bytes.slice(0, PIECE_BYTES) })
        } catch (error) {
          if (over) return
          post({ type: 'body-end', body, error: words(error) })
          settle()
          reader?.cancel(error).catch(() => {})
        } finally {
          reading = false
        }
      }
      const stop = (why: string) => {
        if (over) return
        settle()
        here(() => (reader ?? stream).cancel(new Error(why))).catch(() => {})
      }
      const release = () => {
        if (over || reader) return false
        settle()
        return true
      }
      sending.set(body, { pull: () => void here(piece), stop })
      return { body, sent, stop, release }
    },

    /** The body the other side offers as `body`. */
    receive(body: number): ReceivedBody {
      let wanted: (() => void) | undefined
      let asked = false
      const given = () => {
        wanted?.()
        wanted = undefined
      }
      const stream = new ReadableStream<Uint8Array>(
        {
          start(controller) {
            receiving.set(body, {
              piece(bytes) {
                controller.enqueue(bytes)
                given()
              },
              end(error) {
                receiving.delete(body)
                if (error === undefined) controller.close()
                else controller.error(new Error(error))
                given()
              },
            })
          },
          pull: () =>
            new Promise<void>((resolve) => {
              wanted = resolve
              asked = true
              post({ type: 'body-pull', body })
            }),
          cancel(why) {
            receiving.delete(body)
            given()
            post({ type: 'body-stop', body, ...(why === undefined ? {} : { why: words(why) }) })
          },
        },
        { highWaterMark: 0 },
      )
      return {
        stream,
        get begun() {
          return asked || stream.locked
        },
        stop: (why) => receiving.get(body)?.end(why),
      }
    },

    /** Tells the other side a body it offers will not be read. */
    refuse(body: number, why: string): void {
      post({ type: 'body-stop', body, why })
    },

    /** One message from the other side; one for a body no longer here is dropped. */
    take(message: BodyMessage): void {
      const { body } = message
      if (message.type === 'body-pull') sending.get(body)?.pull()
      else if (message.type === 'body-stop')
        sending.get(body)?.stop(message.why ?? 'It is not read any more.')
      else if (message.type === 'body-piece') receiving.get(body)?.piece(message.bytes)
      else receiving.get(body)?.end(message.error)
    },

    /** Ends every one, as the other side has gone. */
    close(why: string): void {
      for (const one of [...sending.values()]) one.stop(why)
      for (const one of [...receiving.values()]) one.end(why)
    },

    /** How many are being sent or received. */
    get size(): number {
      return sending.size + receiving.size
    },
  }
}

export type Bodies = ReturnType<typeof createBodies>

/** A request as it crosses: its body by its number, whatever its type. */
export interface CrossedRequest {
  url: string
  method: string
  headers: Array<[string, string]>
  body?: number
}

/** An answer as it crosses. */
export interface CrossedAnswer {
  status: number
  statusText: string
  headers: Array<[string, string]>
  body?: number
}

/** A request to pass on, its body offered. */
export function offerRequest(
  bodies: Bodies,
  request: Request,
  headers: Headers = request.headers,
): { crossed: CrossedRequest; body: SentBody | undefined } {
  const reads = request.method !== 'GET' && request.method !== 'HEAD'
  const body = reads && request.body ? bodies.send(request.body) : undefined
  return {
    crossed: {
      url: request.url,
      method: request.method,
      headers: [...headers.entries()],
      ...(body ? { body: body.body } : {}),
    },
    body,
  }
}

/** The request the other side passed on. */
export function receivedRequest(
  bodies: Bodies,
  crossed: CrossedRequest,
  signal: AbortSignal,
): { request: Request; body: ReceivedBody | undefined } {
  const body = crossed.body === undefined ? undefined : bodies.receive(crossed.body)
  const init: RequestInit & { duplex?: 'half' } = {
    method: crossed.method,
    headers: crossed.headers,
    signal,
    ...(body ? { body: body.stream, duplex: 'half' } : {}),
  }
  return { request: new Request(crossed.url, init), body }
}

/** An answer to pass on, its body offered. */
export function offerAnswer(
  bodies: Bodies,
  response: Response,
): { crossed: CrossedAnswer; body: SentBody | undefined } {
  const body = response.body ? bodies.send(response.body) : undefined
  return {
    crossed: {
      status: response.status,
      statusText: response.statusText,
      headers: [...response.headers.entries()],
      ...(body ? { body: body.body } : {}),
    },
    body,
  }
}

/** The answer the other side passed on, no more of its body held than is read. */
export function receivedAnswer(
  bodies: Bodies,
  crossed: CrossedAnswer,
): { response: Response; body: ReceivedBody | undefined } {
  const body = crossed.body === undefined ? undefined : bodies.receive(crossed.body)
  return {
    response: new Response(body?.stream ?? null, {
      status: crossed.status,
      statusText: crossed.statusText,
      headers: crossed.headers,
    }),
    body,
  }
}
