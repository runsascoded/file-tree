/** `/rows`: `<RowsTable>` as an app's own table, with no files involved.
 *  The app pages it (a fake API returns one page at a time, `paging`),
 *  each row opens its ticket's page (`rowHref`), and expands in place to
 *  show details (`renderExpanded`). Dates run (`ditto`), so each day shows
 *  once; a queue link filters, which is the app's job here, not the
 *  table's. A ticket's page lists its day's tickets unpaged (`paging:
 *  false`): every row is there, so they sort. */
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { RowsTable, type TableCellRenderer, type TableColumn } from '@rdub/file-tree/table'

const DAY = 86_400_000
const NEWEST = Date.UTC(2026, 8, 30)

/** Deterministic PRNG (mulberry32), so the fixture is the same every load. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Ticket = {
  id: number
  date: string
  time: string
  queue: string
  title: string
  assignee: string
  priority: string
  body: string
}

const QUEUES = ['billing', 'outages', 'accounts', 'hardware']
const TITLES: Record<string, string[]> = {
  billing: ['Charged twice this month', 'Invoice shows the wrong plan', 'Refund still pending', 'Card declined at renewal'],
  outages: ['Dashboard times out', 'API returning 503s', 'Sync stalled overnight', 'Webhooks delayed'],
  accounts: ['Locked out after reset', 'Change the account owner', 'SSO loop on sign-in', 'Merge two accounts'],
  hardware: ['Reader won\'t pair', 'Replacement unit DOA', 'Battery drains in a day', 'Firmware update failed'],
}
const PEOPLE = ['ana', 'bo', 'chidi', 'dev', 'eun']
const PRIORITY = ['low', 'normal', 'normal', 'high', 'urgent']

/** ~1,500 tickets over ~200 days, newest first: a few to a dozen a day. */
const TICKETS: Ticket[] = (() => {
  const r = rng(11)
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]
  const out: Ticket[] = []
  for (let day = 0; out.length < 1500; day++) {
    const n = 2 + Math.floor(r() * 11)
    const mins = Array.from({ length: n }, () => Math.floor(r() * 24 * 60)).sort((a, b) => b - a)
    for (const m of mins) {
      const queue = pick(QUEUES)
      const title = pick(TITLES[queue])
      out.push({
        id: 0,
        date: new Date(NEWEST - day * DAY).toISOString().slice(0, 10),
        time: `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`,
        queue,
        title,
        assignee: pick(PEOPLE),
        priority: pick(PRIORITY),
        body: `${title}. Reported through the ${queue} form; ${pick(['first report', 'second follow-up', 'escalated from chat', 'opened by monitoring'])}.`,
      })
    }
  }
  return out.map((t, k, all) => ({ ...t, id: all.length - k }))
})()

/** The app's API: one page of tickets, optionally one queue's. */
async function fetchTickets(q: { page: number; pageSize: number; queue: string | null }) {
  await new Promise(r => setTimeout(r, 120))
  const all = q.queue ? TICKETS.filter(t => t.queue === q.queue) : TICKETS
  return { rows: all.slice(q.page * q.pageSize, (q.page + 1) * q.pageSize), total: all.length }
}

const COLUMNS: TableColumn[] = [
  { name: 'date' }, { name: 'time' }, { name: 'id', kind: 'number' }, { name: 'queue' }, { name: 'title' },
  { name: 'assignee' }, { name: 'priority' },
]

const SAME_DAY_COLUMNS = COLUMNS.filter(c => c.name !== 'date')

const PRIORITY_COLOR: Record<string, string | undefined> = { high: '#d29922', urgent: '#f85149' }

function Details({ t }: { t: Ticket }) {
  const dl = (k: string, v: ReactNode) => <><dt style={{ opacity: 0.6 }}>{k}</dt><dd style={{ margin: 0 }}>{v}</dd></>
  return (
    <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '0.2em 1em', margin: 0, whiteSpace: 'normal' }}>
      {dl('ticket', `#${t.id}`)}
      {dl('opened', `${t.date} ${t.time} UTC`)}
      {dl('summary', t.body)}
    </dl>
  )
}

export function RowsDemo() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const page = Math.max(0, Number(params.get('p') ?? 1) - 1)
  const pageSize = Number(params.get('n') ?? 20)
  const queue = params.get('queue')
  const [data, setData] = useState<{ rows: Ticket[]; total: number } | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let live = true
    setLoading(true)
    fetchTickets({ page, pageSize, queue }).then(d => { if (live) { setData(d); setLoading(false) } })
    return () => { live = false }
  }, [page, pageSize, queue])

  const setPage = (p: number, n: number) => setParams(prev => {
    const next = new URLSearchParams(prev)
    if (p === 0) next.delete('p')
    else next.set('p', String(p + 1))
    if (n === 20) next.delete('n')
    else next.set('n', String(n))
    return next
  })

  const renderCell: TableCellRenderer = ctx => {
    const { column, value } = ctx
    if (column.name === 'queue') return <Link to={`/rows?queue=${value}`}>{String(value)}</Link>
    if (column.name === 'priority') return <span style={{ color: PRIORITY_COLOR[String(value)] }}>{String(value)}</span>
    if (column.name === 'id') return `#${value}`
    return ctx.defaultNode
  }

  if (id) {
    const t = TICKETS.find(t => String(t.id) === id)
    return (
      <div>
        <p><Link to="/rows">← all tickets</Link></p>
        {t
          ? (
            <>
              <h2 data-testid="ticket-title">#{t.id} · {t.title}</h2>
              <Details t={t} />
              <h3>Also on {t.date}</h3>
              <div data-testid="same-day">
                <RowsTable
                  rows={TICKETS.filter(o => o.date === t.date && o.id !== t.id)}
                  columns={SAME_DAY_COLUMNS}
                  paging={false}
                  renderCell={renderCell}
                  rowHref={r => `/rows/${r.id}`}
                  navigate={navigate}
                  path={`same-day-${t.date}`}
                />
              </div>
            </>
          )
          : <p>No ticket #{id}.</p>}
      </div>
    )
  }

  return (
    <div>
      <h2>Rows of your own</h2>
      <p style={{ maxWidth: '46em' }}>
        A <code>&lt;RowsTable&gt;</code> over an app's records, one page at a time from its API ({TICKETS.length.toLocaleString()} tickets).
        Click a row to open it, ▸ to see it in place; each day's date shows once.
        {queue && <> Showing the <b>{queue}</b> queue (<Link to="/rows">all</Link>).</>}
      </p>
      {data && (
        <RowsTable
          rows={data.rows}
          columns={COLUMNS}
          ditto={{ date: 'sticky' }}
          renderCell={renderCell}
          paging={{ page, pageSize, total: data.total, onChange: setPage }}
          pageSizes={[10, 20, 50]}
          rowKey={r => String(r.id)}
          rowHref={r => `/rows/${r.id}`}
          navigate={navigate}
          renderExpanded={r => <Details t={r as Ticket} />}
          status={loading ? <span style={{ opacity: 0.5 }}>loading…</span> : undefined}
        />
      )}
    </div>
  )
}
