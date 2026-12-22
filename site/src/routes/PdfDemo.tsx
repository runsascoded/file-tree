import { PdfJsViewer } from '@rdub/file-tree/renderers/pdf'
import { useUrlPersistedState } from '@rdub/file-tree/url-state'
import { usePersisted } from '../urlState'

/** `/pdf?url=…&p=N`: the PDF viewer on its own, over a URL rather than a
 *  store. Links to a page of a PDF that lives somewhere else. */
export function PdfDemo() {
  const [url, setUrl] = useUrlPersistedState<string>('url', '')
  return (
    <div style={{ maxWidth: 1100, margin: '0 auto', padding: '1.5em' }}>
      <h1 style={{ fontSize: '1.4em', margin: '0 0 0.6em' }}>PDF by URL</h1>
      <form
        style={{ display: 'flex', gap: '0.5em', margin: '0 0 1em' }}
        onSubmit={e => {
          e.preventDefault()
          setUrl(String(new FormData(e.currentTarget).get('url')).trim())
        }}
      >
        <input name="url" type="url" defaultValue={url} key={url} aria-label="PDF URL" placeholder="https://…/report.pdf" style={{ flex: 1, minWidth: 0, padding: '0.3em 0.6em' }} />
        <button>Open</button>
      </form>
      {url
        ? <PdfJsViewer url={url} usePersistedState={usePersisted} />
        : <p style={{ opacity: 0.7 }}>The PDF's server has to allow this page to read it (CORS); many don't.</p>}
    </div>
  )
}
