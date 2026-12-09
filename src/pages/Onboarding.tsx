import { useState } from 'react'
import { useStudyLoop } from '../study-loop-context'
import { Icon } from '../components/Icon'

type Interval = '45-15' | '25-5' | 'custom'

// Shown once, right after an account's first login, to set a daily goal and
// a focus/break rhythm. Purely local settings — nothing here talks to the server.
export function Onboarding() { // Visar grundinställningar för nya konton
  const { completeOnboarding } = useStudyLoop()
  const [goalHours, setGoalHours] = useState<1 | 2 | 3>(2)
  const [interval, setInterval] = useState<Interval>('45-15')
  const [customFocus, setCustomFocus] = useState('30')
  const [customBreak, setCustomBreak] = useState('10')

  const finish = () => { // Sparar de valda inställningarna
    const [focusMinutes, breakMinutes] = interval === '45-15' ? [45, 15] : interval === '25-5' ? [25, 5]
      : [Math.max(5, Math.round(Number(customFocus)) || 30), Math.max(5, Math.round(Number(customBreak)) || 10)]
    completeOnboarding({ dailyGoalMinutes: goalHours * 60, focusMinutes, breakMinutes })
  }

  const skip = () => completeOnboarding({ dailyGoalMinutes: 120, focusMinutes: 45, breakMinutes: 15 })

  return (
    <div className="welcome-shell">
      <div className="welcome-art">
        <div className="brand"><span className="brand-mark"><Icon name="book" size={20} /></span><span>StudyLoop</span></div>
        <div className="welcome-art-copy">
          <div className="welcome-kicker">Ditt material. Ditt tempo.</div>
          <div className="welcome-title">Allt du behöver för att plugga smartare.</div>
          <div className="welcome-orbit">
            <div className="orbit-ring ring-one" />
            <div className="orbit-ring ring-two" />
            <span className="orbit-card card-a"><Icon name="file" /></span>
            <span className="orbit-card card-b"><Icon name="cards" /></span>
            <span className="orbit-card card-c"><Icon name="sparkle" /></span>
            <span className="orbit-core"><Icon name="book" size={26} /></span>
          </div>
        </div>
        <div className="welcome-foot">Samla · Förstå · Plugga</div>
      </div>

      <div className="welcome-form-wrap">
        <div className="welcome-mobile-brand">
          <div className="brand"><span className="brand-mark"><Icon name="book" size={18} /></span><span>StudyLoop</span></div>
        </div>
        <div className="welcome-step-label">
          <span>Sista steget</span>
          <button type="button" className="welcome-skip" onClick={skip}>Hoppa över</button>
        </div>
        <div className="welcome-icon"><Icon name="clock" size={24} /></div>
        <h1>Hur vill du lägga upp dina studier?</h1>
        <p className="muted">Vi anpassar din timer och ditt dagliga mål. Du kan ändra allt senare i Inställningar.</p>
        <div className="setting-block">
          <div className="field-title">Ditt dagliga studiemål</div>
          <div className="choice-row">
            {([1, 2, 3] as const).map((hours) => (
              <button type="button" key={hours} className={goalHours === hours ? 'choice selected' : 'choice'} onClick={() => setGoalHours(hours)}>
                {goalHours === hours && <span className="choice-check"><Icon name="check" size={11} /></span>}
                <strong>{hours}{hours === 3 ? '+' : ''}</strong>
                <span>{hours === 1 ? 'timme' : 'timmar'}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="setting-block">
          <div className="field-title">Studie- och rastintervall</div>
          <div className="radio-list">
            <button type="button" className={interval === '45-15' ? 'radio-row selected' : 'radio-row'} onClick={() => setInterval('45-15')}>
              <span className="radio-dot" /><div><strong>45 min fokus</strong><span>15 min rast</span></div><span className="recommended">Rekommenderad</span>
            </button>
            <button type="button" className={interval === '25-5' ? 'radio-row selected' : 'radio-row'} onClick={() => setInterval('25-5')}>
              <span className="radio-dot" /><div><strong>25 min fokus</strong><span>5 min rast</span></div>
            </button>
            <button type="button" className={interval === 'custom' ? 'radio-row selected' : 'radio-row'} onClick={() => setInterval('custom')}>
              <span className="radio-dot" /><div><strong>Eget intervall</strong><span>Anpassa efter din rutin</span></div>
            </button>
          </div>
          {interval === 'custom' && <div className="choice-row" style={{ marginTop: 8 }}>
            <label className="field" style={{ marginBottom: 0 }}>
              <span>Fokus (min)</span>
              <input className="field-input" type="number" min={5} value={customFocus} onChange={(e) => setCustomFocus(e.target.value)} />
            </label>
            <label className="field" style={{ marginBottom: 0 }}>
              <span>Rast (min)</span>
              <input className="field-input" type="number" min={5} value={customBreak} onChange={(e) => setCustomBreak(e.target.value)} />
            </label>
          </div>}
        </div>
        <div className="welcome-actions">
          <span />
          <button type="button" className="primary" onClick={finish}>Klar <span aria-hidden="true">→</span></button>
        </div>
      </div>
    </div>
  )
}
