import * as react_jsx_runtime from 'react/jsx-runtime';
import { ComponentType, ReactNode } from 'react';
import { S as Store } from './types-DsBnwET7.cjs';
import { P as PersistedState } from './persistedState-CB_wfbcb.cjs';

/** What a viewer is handed. Every viewer takes these; anything else it
 *  needs comes from its entry's `options`. */
interface ViewerProps {
    store: Store;
    path: string;
    usePersistedState?: PersistedState;
    /** This is a preview in an expanded listing row, not the file's own page:
     *  show fewer rows, and nothing that acts on the URL (`usePersistedState`
     *  is absent). For height, `--ft-viewer-height` is set around it. */
    embedded?: boolean;
}
/** What `match` gets to decide on. Deliberately a predicate rather than
 *  an extension list: plenty of real dispatch isn't extension-shaped —
 *  `manifest.jsonl` wanting a different viewer than other `.jsonl`,
 *  `part-*.parquet` under a directory that should render as one logical
 *  table, or a key with no extension at all. */
interface ViewerMatchCtx {
    /** Store key of the file. */
    path: string;
    /** Lower-cased extension, or `''` when there isn't one. */
    ext: string;
}
interface ViewerEntry<O = Record<string, unknown>> {
    /** Stable identity for the lazy component this entry resolves to.
     *
     *  Required, and it must be stable across renders: `React.lazy`
     *  mints a component *type*, and a new type each render remounts the
     *  viewer (dropping whatever it had cached). Keying the cache on a
     *  string rather than the entry object means an inline `viewers={[…]}`
     *  array still behaves — which is the mistake everyone makes once. */
    id: string;
    /** First match wins, so array order is the consumer's priority. */
    match: (ctx: ViewerMatchCtx) => boolean;
    /** Dynamic import of the viewer's module. Nothing is fetched until a
     *  matching path is opened. */
    load: () => Promise<{
        default: ComponentType<ViewerProps & O>;
    }>;
    /** Forwarded to the viewer as props. */
    options?: O;
}
declare function findViewer(viewers: readonly ViewerEntry<never>[] | undefined, path: string): ViewerEntry<never> | undefined;
declare function RegistryViewer({ entry, store, path, usePersistedState, embedded, fallback }: {
    entry: ViewerEntry<never>;
    store: Store;
    path: string;
    usePersistedState?: PersistedState;
    embedded?: boolean;
    fallback?: ReactNode;
}): react_jsx_runtime.JSX.Element;

export { RegistryViewer as R, type ViewerProps as V, type ViewerEntry as a, type ViewerMatchCtx as b, findViewer as f };
