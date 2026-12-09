import { useState } from 'react' // Import av tidigare lokala data
import { Modal } from './Modal'
import type { AppState } from '../types'

// Shown once per account when StudyLoop finds real course data saved before
// accounts existed, and this account's own data is still empty. Importing is
// always an explicit choice — nothing is copied or deleted automatically.
export function LegacyImportPrompt({ legacyState, onImport, onDecline }: { // Frågar om äldre data ska importeras
  legacyState: AppState
  onImport: () => Promise<void>
  onDecline: () => void
}) {
  const [busy, setBusy] = useState(false)
  const courseCount = legacyState.courses.length
  const lectureCount = legacyState.lectures.length

  return (
    <Modal title="Vi hittade gammalt kursmaterial" subtitle="Sparat i den här webbläsaren innan konton fanns." onClose={onDecline}>
      <p className="muted" style={{ marginBottom: 14 }}>
        {courseCount} {courseCount === 1 ? 'kurs' : 'kurser'} och {lectureCount} {lectureCount === 1 ? 'föreläsning' : 'föreläsningar'} hittades
        som inte hör till något konto än. Vill du föra över det till det här kontot ({`${legacyState.courses.map((c) => c.name).slice(0, 3).join(', ')}${courseCount > 3 ? '…' : ''}`})?
      </p>
      <p className="muted" style={{ marginBottom: 20 }}>
        Materialet tas inte bort om du tackar nej — du kan ta ställning igen senare genom att kontakta support, eller låta det vara kvar oanvänt.
      </p>
      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onDecline} disabled={busy}>Nej tack</button>
        <button type="button" className="primary" onClick={() => { setBusy(true); void onImport() }} disabled={busy}>
          {busy ? 'För över…' : 'Ja, för över till mitt konto'}
        </button>
      </div>
    </Modal>
  )
}
