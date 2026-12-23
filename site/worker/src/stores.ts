/** The stores the edge serves, shared by the `/v1/files/*` API and the
 *  OG image route so both see the same tree. */
import type { Store } from '@rdub/file-tree'
import { HttpStore } from '@rdub/file-tree/stores/http'
import { R2Store, type R2PresignOptions } from '@rdub/file-tree/stores/r2'
import { MultiStore } from '@rdub/file-tree/stores/multi'
import { MockStore } from '@rdub/file-tree/stores/mock'
import { walkTreeSource } from '@rdub/file-tree/renderers/walkTreeSource'
import type { TreeSource } from '@rdub/file-tree/renderers/treeSource'
import type { Env } from './env'
import { MOUNT_SOURCES, type Mount } from './routes'

function presignFor(env: Env, bucketName: string): R2PresignOptions | undefined {
  if (!env.R2_S3_ENDPOINT || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY) return undefined
  const expiresIn = env.R2_PRESIGN_EXPIRES ? parseInt(env.R2_PRESIGN_EXPIRES, 10) : undefined
  return {
    endpoint: env.R2_S3_ENDPOINT,
    bucket: bucketName,
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    ...(expiresIn ? { expiresIn } : {}),
  }
}

/** Two projects' public file APIs, each `createHandlers` over a bucket in
 *  that project's own Cloudflare account, where this Worker can't bind it. */
const CTBK_API = 'https://ctbk-gbfs-api.hccs-ctbk.workers.dev/api/files'
const CRASHES_API = 'https://crashes-cells.hccs.dev/v1/files'

/** Our own bucket, whole: the `demo` child below, and the S3 API's `demo`
 *  bucket. Only this one is served as S3: a recursive listing of the
 *  other two would walk their APIs a directory at a time. */
export function r2DemoBucket(env: Env): Store {
  const presign = presignFor(env, 'file-tree-demo')
  return R2Store(env.DEMO, { prefixes: [''], ...(presign ? { presign } : {}) })
}

/** `MultiStore({ demo, ctbk, crashes })`, what `/http` browses: our own
 *  bucket, and two projects' APIs. Those decide which prefixes to show, so
 *  this Worker can't reveal anything they don't already serve. */
export function r2DemoStore(env: Env): Store {
  return MultiStore({
    demo: r2DemoBucket(env),
    ctbk: HttpStore(CTBK_API),
    crashes: HttpStore(CRASHES_API),
  })
}

/** The `/mock` fixture as a store, for the S3 API's `mock` bucket: built on
 *  first use (it builds parquet files), so other requests don't pay for it. */
export function fixtureBucket(): Store {
  const store = () => fixtureCardSource().then(c => c.store)
  return {
    list: async (prefix, opts) => (await store()).list(prefix, opts),
    listAll: async (prefix, opts) => (await store()).listAll!(prefix, opts),
    get: async (path, range) => (await store()).get(path, range),
    head: async path => (await store()).head!(path),
    getStream: async (path, range) => (await store()).getStream!(path, range),
    capabilities: { range: true },
  }
}

/** What `ogCardData` resolves a mount's cards against. */
export interface CardSource {
  store: Store
  treeSource?: TreeSource
}

/** Walk cap for the live R2 tree. Each walked dir is one R2 `list`
 *  (a binding op, capped per invocation), so keep it well under that;
 *  past it `walkTreeSource` throws `TreeTooLargeError` and `ogCardData`
 *  degrades to a plain dir card. */
const R2_MAX_NODES = 500

/** The fixture `MockStore` + its walk, built once per isolate. The
 *  fixture is imported lazily: it builds a parquet file at module init,
 *  which the API path shouldn't pay for. */
let fixtureSource: Promise<CardSource> | undefined
function fixtureCardSource(): Promise<CardSource> {
  fixtureSource ??= import('../../src/fixtures/demo').then(({ DEMO_FIXTURE }) => {
    const store = MockStore(DEMO_FIXTURE, { describe: 'mock://demo-bucket' })
    return { store, treeSource: walkTreeSource(store) }
  })
  return fixtureSource
}

/** The card source for a mount, per `MOUNT_SOURCES`. Of the live tree, only
 *  our own bucket is walked for sizes: elsewhere each dir would be a request
 *  to another project's API. */
export async function cardSource(mount: Mount, splat: string, env: Env): Promise<CardSource> {
  const { kind } = MOUNT_SOURCES[mount]
  switch (kind) {
    case 'fixture':
      return fixtureCardSource()
    case 'r2': {
      const store = r2DemoStore(env)
      return {
        store: { ...store, describe: () => 'r2 · demo · ctbk · crashes' },
        ...(splat.startsWith('demo/') ? { treeSource: walkTreeSource(store, { maxNodes: R2_MAX_NODES }) } : {}),
      }
    }
    case 'path':
      // An empty store: `ogCardData` finds no size and draws a plain card.
      return { store: MockStore({}, { describe: mount }) }
  }
}
