/** Layer 1 demo: `snapshotTreeSource` over a disk-tree snapshot library
 *  sitting in a `MockStore` (stand-in for a bucket) — no walk, no live
 *  compute. The listing's dir sizes and the treemap both read precomputed
 *  rollups; the picker pins them to a point in history. The source diffs,
 *  so `<FileTree>` offers Compare mode too: two snapshots of the current
 *  dir, as `DiffMapView`'s map over a compare table.
 *
 *  The picker is demo scaffolding: `<FileTree>` doesn't yet offer a
 *  snapshot pin of its own outside Compare mode. */
import { useEffect, useMemo, useState } from 'react'
import { FileTree, fmtSize, type Snapshot } from '@rdub/file-tree/react'
import { MockStore } from '@rdub/file-tree/stores/mock'
import { snapshotTreeSource } from '@rdub/file-tree/renderers/snapshotTreeSource'
import { TreeMapView } from '@rdub/file-tree/renderers/treemap'
import { DiffMapView } from '@rdub/file-tree/renderers/diffTreemap'
import { usePersisted } from '../urlState'
import { DEMO_FIXTURE } from '../fixtures/demo'
import { SNAPSHOT_LIBRARY } from '../fixtures/snapshots'

export function SnapshotDemo() {
  const store = useMemo(() => MockStore(DEMO_FIXTURE, { pageSize: 100, describe: 'mock://demo-bucket/' }), [])
  const library = useMemo(() => MockStore(SNAPSHOT_LIBRARY), [])
  const [snapshot, setSnapshot] = useState<string>('')
  // A fresh source per pin: `snapshot` is the default every un-pinned
  // request (listing sizes, treemap drills) reads.
  const treeSource = useMemo(
    () => snapshotTreeSource({ store: library, ...(snapshot ? { snapshot } : {}) }),
    [library, snapshot])

  const [snapshots, setSnapshots] = useState<readonly Snapshot[]>([])
  useEffect(() => {
    void snapshotTreeSource({ store: library }).snapshots!().then(setSnapshots)
  }, [library])

  return (
    <>
      <div style={{ display: 'flex', gap: '0.6em', alignItems: 'center', margin: '0 0 0.8em' }}>
        <label htmlFor="snapshot-pick">Snapshot</label>
        <select id="snapshot-pick" data-testid="snapshot-pick" value={snapshot} onChange={e => setSnapshot(e.target.value)}>
          <option value="">newest</option>
          {snapshots.map(s => (
            <option key={s.id} value={s.id}>#{s.id} · {s.time.slice(0, 10)} · {fmtSize(s.size ?? 0)}</option>
          ))}
        </select>
      </div>
      <FileTree
        key={snapshot}
        store={store}
        routeBase="/snapshots"
        title="Snapshot library"
        treeSource={treeSource}
        treemapRenderer={TreeMapView}
        diffRenderer={DiffMapView}
        usePersistedState={usePersisted}
      />
    </>
  )
}
