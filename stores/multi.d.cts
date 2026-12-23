import { S as Store } from '../types-DsBnwET7.cjs';

type MultiStoreInput = Record<string, Store>;
declare function MultiStore(children: MultiStoreInput): Store;

export { MultiStore, type MultiStoreInput };
