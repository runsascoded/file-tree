import { P as PersistedState } from '../persistedState-CB_wfbcb.cjs';

/** The `owner` file-tree's params register under in `use-prms`, so
 *  reflection attributes them and reports a key the app also uses. */
declare const OWNER = "file-tree";
/** Every URL key file-tree's components persist. */
type FileTreeKey = 'view' | 'open' | 'q' | 'hide' | 'sort' | 'page' | 'rows' | 'table' | 'fold' | 'depth' | 'jq' | 'cw' | 'cmp';
interface KeyDescribe {
    label: string;
    description: string;
    /** Labels for the key's values, by value (not URL code). */
    values?: Record<string, string>;
}
/** What each key holds, for `use-prms` reflection (e.g. use-kbd's "URL
 *  parameters" view). Several components can share a key: `view` is the
 *  folder layout on a folder and table/text on a file; `page`, `q` are
 *  whichever viewer is showing. */
declare const FILE_TREE_PARAMS: Readonly<Record<FileTreeKey, KeyDescribe>>;
/** A string value's URL form, for values that aren't a fixed set (sort
 *  columns, hidden-column lists). `decode` is given URL text and returns
 *  the value. */
interface ValueCodec {
    encode: (value: string) => string;
    decode: (encoded: string) => string;
}
interface UrlStateOptions {
    /** URL key for each of file-tree's keys, e.g. `{ view: 'v', page: 'p' }`.
     *  Unlisted keys keep their names. */
    keys?: Partial<Record<FileTreeKey, string>>;
    /** Short codes for a key's values, e.g. `{ view: { list: 'l', tree: 't' } }`.
     *  Values without a code are written as-is. */
    codes?: Partial<Record<FileTreeKey, Record<string, string>>>;
    /** Functional codecs, for string values that aren't a fixed set. */
    codecs?: Partial<Record<FileTreeKey, ValueCodec>>;
    /** Read a renamed key's original name too, rewriting it to the new one,
     *  so links from before the rename keep working. Off by default: if the
     *  app itself uses an old name (it renamed `q` to `fq` to free its own
     *  `?q=`), the alias would read the app's value and move it to `?fq=`.
     *  Only for renames that just shorten keys the app doesn't use. */
    aliases?: boolean;
}
/** A `PersistedState` hook, plus what an app needs to link to file-tree
 *  state under the same keys. */
type UrlPersistedState = PersistedState & {
    /** The URL key file-tree's `key` is written under. */
    urlKey: (key: FileTreeKey) => string;
    /** Query params for a link that sets file-tree state, keys and values
     *  as the hook writes them: `?${usePersisted.params({ table: 'stations' })}`. */
    params: (values: Partial<Record<FileTreeKey, string | number>>) => URLSearchParams;
    /** Declare every file-tree key, under these names, to `use-prms`, so a
     *  clash with one of the app's keys is reported even where the component
     *  using it isn't mounted. Done automatically while any file-tree
     *  component using this hook is mounted; call it at startup to declare
     *  them always. Returns a disposer. */
    declare: () => () => void;
};
/** A hook for `<FileTree usePersistedState>`, writing file-tree's state
 *  under the keys and codes given. Call at module scope. */
declare function makeUrlPersistedState({ keys, codes, codecs, aliases }?: UrlStateOptions): UrlPersistedState;
/** file-tree's own key names and values. */
declare const useUrlPersistedState: UrlPersistedState;

export { FILE_TREE_PARAMS, type FileTreeKey, OWNER, PersistedState, type UrlPersistedState, type UrlStateOptions, type ValueCodec, makeUrlPersistedState, useUrlPersistedState };
