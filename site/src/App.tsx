import { Link, Route, Routes } from 'react-router-dom'
import { TooltipProvider } from '@rdub/file-tree/react'
import { Tooltip } from './components/Tooltip'
import { OgPreview } from './routes/OgPreview'
import { Home } from './routes/Home'
import { MockDemo } from './routes/MockDemo'
import { HttpDemo } from './routes/HttpDemo'
import { S3Demo } from './routes/S3Demo'
import { R2Demo } from './routes/R2Demo'
import { GcsDemo } from './routes/GcsDemo'
import { ElideDemo } from './routes/ElideDemo'
import { FoldDemo } from './routes/FoldDemo'
import { RunsDemo } from './routes/RunsDemo'
import { RowsDemo } from './routes/RowsDemo'
import { PdfDemo } from './routes/PdfDemo'
import { SqlStub } from './routes/SqlStub'
import { SnapshotDemo } from './routes/SnapshotDemo'

export function App() {
  return (
    <TooltipProvider value={Tooltip}>
      <header>
        <h1><Link to="/" style={{ color: 'inherit', textDecoration: 'none' }}>@rdub/file-tree</Link></h1>
        <nav>
          <Link to="/mock">MockStore</Link>
          <Link to="/http">HttpStore</Link>
          <Link to="/s3">S3</Link>
          <Link to="/r2">R2</Link>
          <Link to="/gcs">GCS</Link>
          <Link to="/elide">Elide</Link>
          <Link to="/fold">Fold</Link>
          <Link to="/runs">Runs</Link>
          <Link to="/rows">Rows</Link>
          <Link to="/snapshots">Snapshots</Link>
          <Link to="/pdf">PDF</Link>
          <a href="https://github.com/runsascoded/file-tree" target="_blank" rel="noreferrer">GitHub</a>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/mock" element={<MockDemo />} />
          <Route path="/mock/*" element={<MockDemo />} />
          <Route path="/http" element={<HttpDemo />} />
          <Route path="/http/*" element={<HttpDemo />} />
          <Route path="/s3" element={<S3Demo />} />
          <Route path="/s3/:slug/*" element={<S3Demo />} />
          <Route path="/r2" element={<R2Demo />} />
          <Route path="/r2/:slug/*" element={<R2Demo />} />
          <Route path="/gcs" element={<GcsDemo />} />
          <Route path="/gcs/:slug/*" element={<GcsDemo />} />
          <Route path="/elide" element={<ElideDemo />} />
          <Route path="/fold" element={<FoldDemo />} />
          <Route path="/runs" element={<RunsDemo />} />
          <Route path="/rows" element={<RowsDemo />} />
          <Route path="/rows/:id" element={<RowsDemo />} />
          <Route path="/snapshots" element={<SnapshotDemo />} />
          <Route path="/snapshots/*" element={<SnapshotDemo />} />
          <Route path="/pdf" element={<PdfDemo />} />
          <Route path="/sql" element={<SqlStub />} />
          <Route path="/og" element={<OgPreview />} />
          <Route path="/og/*" element={<OgPreview />} />
          <Route path="/*" element={<Home />} />
        </Routes>
      </main>
    </TooltipProvider>
  )
}
