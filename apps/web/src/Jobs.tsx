import { useState } from 'react'
import type { Job } from '@fileproc/shared'
import { download, fileSize, retry } from './api'
import { Icon } from './Icon'

function summary(result: Job['result']) {
  if (!result) return '—'
  if ('width' in result) return `${result.width} × ${result.height} px`
  return `${result.pageCount} ${result.pageCount === 1 ? 'page' : 'pages'}`
}

function JobRow({ job, onRetry }: { job: Job; onRetry: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const created = new Date(job.createdAt)
  const complete = job.status === 'completed'

  async function act() {
    setBusy(true)
    setError('')
    try {
      if (complete) await download(job.jobId)
      else {
        await retry(job.jobId)
        onRetry()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <tr data-job-id={job.jobId}>
      <td className="name">
        <div className="file">
          <span className={'file-icon ' + job.fileType}>
            <Icon name={job.fileType === 'pdf' ? 'pdf' : 'image'} size={20} />
          </span>
          <div>
            <strong title={job.fileName}>{job.fileName}</strong>
            <small>{fileSize(job.sizeBytes)}</small>
          </div>
        </div>
      </td>
      <td className="type">{job.fileType.toUpperCase()}</td>
      <td className="status">
        <span className={'badge ' + job.status}><Icon name={job.status} size={14} />{job.status}</span>
      </td>
      <td className="created">
        <time dateTime={job.createdAt} title={created.toLocaleString()}>
          {created.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
        </time>
      </td>
      <td className="result">
        {job.error || error ? <span role="alert">{error || job.error}</span> : summary(job.result)}
      </td>
      <td className="action">
        {(complete || job.status === 'failed') && (
          <button type="button" disabled={busy} onClick={act}>
            <Icon size={15} name={busy ? 'processing' : complete ? 'download' : 'retry'} />
            {complete ? 'Download' : 'Retry'}
          </button>
        )}
      </td>
    </tr>
  )
}

export function Jobs({ jobs, onRetry }: { jobs: Job[] | undefined; onRetry: () => void }) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const visible = jobs?.filter(job => (!status || job.status === status)
    && job.fileName.toLowerCase().includes(search.toLowerCase().trim()))

  return (
    <section className="jobs" aria-label="Recent jobs">
      <div className="toolbar">
        <h2>Recent jobs {jobs && <span className="count">{jobs.length}</span>}</h2>
        <label className="control">
          <Icon name="search" />
          <input type="search" aria-label="Search files" placeholder="Search files"
            value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        <label className="control">
          <Icon name="filter" />
          <select aria-label="Filter by status" value={status} onChange={event => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="processing">Processing</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
          </select>
          <Icon name="chevron" size={15}/>
        </label>
      </div>
      <div className="table-shell">
        <table aria-label="Job history">
          <thead><tr>
            <th>File name</th><th>Type</th><th>Status</th>
            <th>Created</th><th>Result</th><th>Action</th>
          </tr></thead>
          <tbody>
            {visible?.map(job => <JobRow job={job} key={job.jobId} onRetry={onRetry} />)}
          </tbody>
        </table>
        {!visible?.length && <div className="empty">
          {!jobs ? <Icon name="processing" size={24} /> : jobs.length === 0
            ? <><Icon name="tray" size={26} /><strong>No jobs yet</strong><p>Upload a file to see its progress here.</p></>
            : <><Icon name="search" size={26} /><strong>No matching jobs</strong>
              <button type="button" onClick={() => { setSearch(''); setStatus('') }}>Clear filters</button></>}
        </div>}
      </div>
    </section>
  )
}
