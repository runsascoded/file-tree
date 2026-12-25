import { makeUrlPersistedState } from '@rdub/file-tree/url-state'

/** The demo's URL state: file-tree's keys, golfed. `aliases`: the long
 *  names (`?view=list&open=…`) still read, and are rewritten to these;
 *  safe because none of the demo's own keys is one of them. `q` keeps its
 *  name. The Runs demo golfs its own way (`RunsDemo.tsx`): its `p` is
 *  taken, so `page` is `n` there. */
export const usePersisted = makeUrlPersistedState({
  keys: { view: 'v', open: 'o', hide: 'h', sort: 's', page: 'p', rows: 'n', table: 't', fold: 'f', depth: 'd', jq: 'j', cw: 'w', cmp: 'c' },
  codes: { view: { list: 'l', tree: 't', split: 's', diff: 'd', text: 'x' } },
  aliases: true,
})
