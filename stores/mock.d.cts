import { S as Store } from '../types-DsBnwET7.cjs';

interface MockStoreFile {
    bytes: Uint8Array;
    /** ISO-8601 string. Defaults to a fixed test-friendly date. */
    lastModified?: string;
    /** Optional content-type. */
    contentType?: string;
}
interface MockStoreOptions {
    /** Page size for `list`. Default 100 — small enough to exercise
     *  cursor logic in the conformance harness. */
    pageSize?: number;
    /** `lastModified` for files that don't specify one: `2026-01-01` unless
     *  set, `null` for none (like a store that has no mtimes to report). */
    defaultLastModified?: string | null;
    /** Label for the breadcrumb root (`Store.describe`). */
    describe?: string;
}
type MockStoreInput = Record<string, string | Uint8Array | MockStoreFile>;
declare function MockStore(input: MockStoreInput, opts?: MockStoreOptions): Store;

export { MockStore, type MockStoreFile, type MockStoreInput, type MockStoreOptions };
