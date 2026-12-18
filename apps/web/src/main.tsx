import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Job } from '@fileproc/shared'
import { listJobs } from './api'
import { Icon } from './Icon'
import { Uploader } from './Uploader'
import { Jobs } from './Jobs'
import './style.css'

function Header({ connected }: { connected: boolean | null }) {
  const dialog = useRef<HTMLDialogElement>(null)
  return (
    <header>
      <div className="container">
        <div className="brand"><img src="/logo.svg" width="34" height="34" alt="" /> Fileflow</div>
        <div className={connected ? 'live' : 'offline'} role="status">
          {connected === null ? 'Connecting' : connected ? 'Live updates' : 'Reconnecting'}
        </div>
        <button type="button" className="help" onClick={() => dialog.current?.showModal()}>
          <Icon name="help" size={18} /> How it works
        </button>
      </div>
      <dialog ref={dialog} aria-labelledby="help-title">
        <div className="toolbar">
          <h2 id="help-title">How it works</h2>
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}>
            <Icon name="close" size={21} />
          </button>
        </div>
        <h3>1. Choose one file</h3>
        <p>Drop a file or browse your device. Uploading starts as soon as you choose a file.</p>
        <h3>2. Follow its progress</h3>
        <p>The 50 most recent jobs refresh every 3 seconds. If a job fails, retry it or upload a corrected file.</p>
        <h3>3. Download the result</h3>
        <p>Images produce a PNG thumbnail 256 pixels wide. PDFs produce a JSON file with the page count and document metadata.</p>
      </dialog>
    </header>
  )
}

function App() {
  const [jobs, setJobs] = useState<Job[]>()
  const [connected, setConnected] = useState<boolean | null>(null)
  const [uploads, setUploads] = useState(0)
  const [retries, setRetries] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let polling = false
    async function poll() {
      if (polling) return
      polling = true
      try {
        const result = await listJobs(controller.signal)
        if (!controller.signal.aborted) {
          setJobs(result.jobs)
          setConnected(true)
        }
      } catch {
        if (!controller.signal.aborted) setConnected(false)
      } finally {
        polling = false
      }
    }
    void poll()
    const timer = setInterval(poll, 3000)
    return () => {
      clearInterval(timer)
      controller.abort()
    }
  }, [uploads, retries])

  return (
    <>
      <Header connected={connected} />
      <main className="container">
        <h1>File processing</h1>
        <p className="intro">Generate thumbnails for images and extract metadata from PDFs.</p>
        <Uploader onUpload={() => setUploads(count => count + 1)} />
        {connected === false && <p role="alert">Unable to refresh jobs. Trying again in 3 seconds.</p>}
        <Jobs key={uploads} jobs={jobs} onRetry={() => setRetries(count => count + 1)} />
      </main>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
