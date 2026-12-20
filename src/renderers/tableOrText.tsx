/** The Table / Text switch of viewers that parse a text file into a table:
 *  Text shows the bytes as they are, for checking what the parse hid, or for
 *  a file that isn't what its name says. */
import { defaultUseState, type PersistedState } from '../react/persistedState'
import { BTN } from './tableControls'

export type TableOrTextMode = 'table' | 'text'

/** `?view=text`, when state is persisted. */
export function useTableOrText(usePersistedState?: PersistedState): [TableOrTextMode, (m: TableOrTextMode) => void] {
  const use = usePersistedState ?? defaultUseState
  const [view, setView] = use<string>('view', 'table')
  return [view === 'text' ? 'text' : 'table', setView]
}

export function TableOrText({ label, mode, setMode }: { label: string; mode: TableOrTextMode; setMode: (m: TableOrTextMode) => void }) {
  return (
    <span role="group" aria-label={label} style={{ display: 'inline-flex', gap: '0.25em' }}>
      {(['table', 'text'] as const).map(m => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          onClick={() => setMode(m)}
          style={{ ...BTN, ...(mode === m ? { background: 'rgba(74,158,255,0.25)' } : {}) }}
        >
          {m === 'table' ? 'Table' : 'Text'}
        </button>
      ))}
    </span>
  )
}
