/** Response bodies that keep their `Content-Length`. */

type FixedLengthStreamCtor = new (length: number) => TransformStream<Uint8Array, Uint8Array>

/** A streamed body, declared to be `size` bytes.
 *
 *  workerd sends a `ReadableStream` built in JS (a `MockStore`'s, an
 *  `HttpStore`'s re-stream) chunked, dropping the `Content-Length` set on
 *  the response, and some clients refuse that (polars' `object_store`:
 *  "Content-Length Header missing"). Piping it through Workers'
 *  `FixedLengthStream` declares the length. R2's bodies carry theirs
 *  already; piping one through changes nothing. Outside Workers there's no
 *  `FixedLengthStream`, and the body is returned as is. */
export function withLength(body: BodyInit | null, size: number): BodyInit | null {
  const FixedLengthStream = (globalThis as { FixedLengthStream?: FixedLengthStreamCtor }).FixedLengthStream
  if (!FixedLengthStream || !(body instanceof ReadableStream)) return body
  return body.pipeThrough(new FixedLengthStream(size))
}
