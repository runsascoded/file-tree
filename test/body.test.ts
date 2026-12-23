/** `withLength`: a streamed body declared to be `size` bytes on Workers
 *  (via `FixedLengthStream`), and left alone elsewhere. */
import { afterEach, describe, expect, it } from 'vitest'
import { withLength } from '../src/server/body'

const g = globalThis as { FixedLengthStream?: unknown }

function stream(text: string) {
  return new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode(text)); c.close() } })
}

describe('withLength', () => {
  afterEach(() => { delete g.FixedLengthStream })

  it('leaves a body alone outside Workers', () => {
    const body = stream('hello')
    expect(withLength(body, 5)).toBe(body)
  })

  it('pipes a stream through FixedLengthStream(size) on Workers', async () => {
    const sizes: number[] = []
    g.FixedLengthStream = class extends TransformStream<Uint8Array, Uint8Array> {
      constructor(size: number) { super(); sizes.push(size) }
    }
    const body = stream('hello')
    const out = withLength(body, 5)
    expect(out).not.toBe(body)
    expect([sizes, await new Response(out).text()]).toEqual([[5], 'hello'])
  })

  it('leaves bytes and null alone on Workers', () => {
    g.FixedLengthStream = class extends TransformStream {}
    const bytes = new Uint8Array([1, 2])
    expect([withLength(bytes, 2), withLength(null, 0)]).toEqual([bytes, null])
  })
})
