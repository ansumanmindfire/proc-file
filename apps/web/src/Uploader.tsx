import { useRef, useState } from 'react'
import { maxSize, upload } from './api'
import { Icon } from './Icon'

export function Uploader({ onUpload }: { onUpload: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(files: FileList | null) {
    if (busy || !files?.length) return
    if (files.length !== 1 || !files[0]) return setError('Choose one file at a time.')
    setBusy(true)
    setError('')
    try {
      await upload(files[0])
      onUpload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label="Upload a file">
      <div className={dragging ? 'dropzone dragging' : 'dropzone'}
        onDragOver={event => {
          event.preventDefault()
          if (!busy) setDragging(true)
        }}
        onDragLeave={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
        }}
        onDrop={event => {
          event.preventDefault()
          setDragging(false)
          void submit(event.dataTransfer.files)
        }}>
        <img src="/files.svg" alt="" width="184" height="117" />
        <div aria-live="polite">
          <h2>{busy ? 'Uploading…' : dragging ? 'Drop to upload' : 'Drag and drop a file here'}</h2>
          <p>PDF, PNG or JPG <span>·</span> Up to {maxSize}</p>
        </div>
        <input hidden ref={input} type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={event => {
          void submit(event.target.files)
          event.target.value = ''
        }} />
        <button className="primary" type="button" disabled={busy} onClick={() => input.current?.click()}>
          <Icon name={busy ? 'processing' : 'upload'} size={18} /> Browse files
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
