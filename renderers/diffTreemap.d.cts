import * as react_jsx_runtime from 'react/jsx-runtime';
import { CSSProperties } from 'react';
import { DiffSubtree, DiffInput } from '@open-athena/treemap';
import { TreeDiffNode, TreeSource } from './treeSource.cjs';

/** `TreeSource.diff()` → what `@open-athena/treemap`'s `<DiffTreemap>` draws.
 *
 *  `diff()` answers one level at a time: a dir and its children, each
 *  `added` / `removed` / `changed` / `touched` / `unchanged`. The widget wants
 *  the change frontier at once: every changed row at every depth, plus enough
 *  unchanged context to keep areas true. `walkDiff` gathers it by reading
 *  levels outward from the compared dir, biggest change first, up to a budget.
 *  A changed dir it doesn't get to is marked `pruned`; the widget's
 *  `fetchSubtree` walks again from there.
 *
 *  An added or removed dir stays one row, as disky stores it: its whole
 *  subtree is the change. Only `changed` and `touched` dirs are read into.
 *
 *  Only types come from the peer, so this module costs nothing at runtime;
 *  it ships in the `renderers/diffTreemap` entry, beside the component.
 */

interface DiffWalkOptions {
    /** Most `diff()` levels one walk reads, the compared dir's own included.
     *  Changed dirs past it are left `pruned`. Default 48. */
    maxLevels?: number;
    /** Levels read at once. Default 6. */
    concurrency?: number;
    /** Unchanged children named per level read (the biggest); the rest are
     *  summed into `unchangedRest`, which the widget draws as one grey filler.
     *  Default 24. */
    unchangedTop?: number;
}
/** One walk from a dir: the widget's `DiffSubtree`, plus the dir's own
 *  diff node and its children (every status), for the root's totals and
 *  `flatRows`. */
interface DiffWalk extends DiffSubtree {
    node: TreeDiffNode;
    children: readonly TreeDiffNode[];
}
/** Walk `source.diff()` outward from `path`, comparing snapshot `a`
 *  (before) to `b` (after). Rows come sorted by `(depth, path)`. */
declare function walkDiff(source: TreeSource, { a, b, path }: {
    a: string;
    b: string;
    path?: string;
}, { maxLevels, concurrency, unchangedTop }?: DiffWalkOptions): Promise<DiffWalk>;
/** A walk from the compared dir → the widget's whole `input`. `label`
 *  names the root (the widget shows `uri` as the root crumb). */
declare function diffInput(walk: DiffWalk, base: string, label: string): DiffInput;

interface DiffMapViewProps {
    source: TreeSource;
    /** Snapshot ids: compare `a` (before) to `b` (after). */
    a: string;
    b: string;
    /** Tree-relative path of the dir to compare (default `''`, the root). */
    path?: string;
    /** Label for the root, which has no basename. Default `'root'`. */
    rootLabel?: string;
    /** Height of the map. Default `'45vh'`. */
    height?: number | string;
    /** Called with a dir cell's tree-relative path when it's clicked. */
    onNavigate?: (path: string) => void;
    /** Budget for the walk behind the map (see `DiffWalkOptions`). */
    walk?: DiffWalkOptions;
    className?: string;
    style?: CSSProperties;
}
declare function DiffMapView({ source, a, b, path, rootLabel, height, onNavigate, walk, className, style }: DiffMapViewProps): react_jsx_runtime.JSX.Element;

export { DiffMapView, type DiffMapViewProps, type DiffWalk, type DiffWalkOptions, diffInput, walkDiff };
