import { FormEvent, type ReactNode, useId, useState } from 'react' // Inloggning och registrering
import { Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth-context'
import { ApiError, resetPassword } from '../lib/api'
import { checkPassword } from '../lib/password'
import { Icon } from '../components/Icon'

// Password field with a live requirements checklist and a text show/hide
// toggle (not just an icon), per the project's accessibility rules.
function PasswordField({ label, value, onChange, showChecklist }: { label: string; value: string; onChange: (v: string) => void; showChecklist?: boolean }) { // Visar lösenordsfält och krav
  const inputId = useId()
  const [visible, setVisible] = useState(false)
  const checks = checkPassword(value)
  return (
    <div className="field">
      <label htmlFor={inputId}>{label}</label>
      <div className="password-row">
        <input
          id={inputId}
          className="field-input"
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
          autoComplete={showChecklist ? 'new-password' : 'current-password'}
        />
        <button type="button" className="password-toggle" onClick={() => setVisible((v) => !v)} aria-pressed={visible}>
          {visible ? 'Dölj' : 'Visa'}
        </button>
      </div>
      {showChecklist && value.length > 0 && (
        <ul className="password-checklist">
          {checks.map((check) => (
            <li key={check.id} className={check.met ? 'met' : ''}>
              <Icon name={check.met ? 'check' : 'plus'} size={12} />
              {check.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function GoogleButton() { // Visar Google-inloggning
  const { loginWithGoogle } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const click = async () => {
    setBusy(true); setError('')
    try { await loginWithGoogle() }
    catch (err) { setError(err instanceof ApiError ? err.message : 'Google-inloggningen misslyckades. Försök igen.') }
    finally { setBusy(false) }
  }
  return <>
    <button type="button" className="secondary auth-google" onClick={() => void click()} disabled={busy}>
      {busy ? 'Ansluter till Google…' : 'Fortsätt med Google'}
    </button>
    {error && <p className="field-error" role="alert">{error}</p>}
  </>
}

function AuthShell({ children }: { children: ReactNode }) { // Gemensam ram för kontosidor
  return (
    <main className="welcome-shell">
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
        {children}
      </div>
    </main>
  )
}

function LoginScreen() { // Visar inloggningsformulär
  const { login, authError } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const info = (location.state as { info?: string } | null)?.info ?? ''

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(''); setBusy(true)
    try {
      await login(email.trim().toLowerCase(), password)
      navigate('/', { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Något gick fel. Försök igen.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <p className="eyebrow">Välkommen tillbaka</p>
    <h1>Logga in</h1>
    <p className="muted" style={{ marginBottom: 22 }}>Fortsätt där du slutade.</p>
    <GoogleButton />
    <div className="auth-divider"><span>eller med e-post</span></div>
    {info && <p className="success-banner center" role="status" style={{ marginBottom: 16 }}><span>{info}</span></p>}
    <form onSubmit={(e) => void submit(e)} noValidate>
      <label className="field"><span>E-postadress</span><input className="field-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
      <PasswordField label="Lösenord" value={password} onChange={setPassword} />
      <button type="button" className="auth-link" onClick={() => navigate('/forgot-password')}>Glömt lösenord?</button>
      {authError && <p className="field-error" role="alert">{authError}</p>}
      {error && <p className="field-error">{error}</p>}
      <button type="submit" className="primary" style={{ width: '100%', marginTop: 8 }} disabled={busy}>{busy ? 'Loggar in…' : 'Logga in'}</button>
    </form>
    <p className="auth-switch">Ny här? <button type="button" className="auth-link" onClick={() => navigate('/register')}>Skapa konto</button></p>
  </>
}

function RegisterScreen() { // Visar registreringsformulär
  const { register } = useAuth()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [education, setEducation] = useState('')
  const [university, setUniversity] = useState('')
  const [programYear, setProgramYear] = useState('')
  const [error, setError] = useState('')
  const [passwordChecks, setPasswordChecks] = useState<ReturnType<typeof checkPassword> | null>(null)
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(''); setInfo(''); setPasswordChecks(null); setBusy(true)
    try {
      const signedIn = await register({ name: name.trim(), email: email.trim().toLowerCase(), password, education: education.trim() || undefined, university: university.trim() || undefined, programYear: programYear.trim() || undefined })
      if (signedIn) navigate('/', { replace: true })
      else setInfo('Om registreringen kunde genomföras får du en bekräftelselänk via e-post. Följ länken innan du loggar in.')
    } catch (err) {
      if (err instanceof ApiError) { setError(err.message); setPasswordChecks(err.passwordChecks ?? null) }
      else setError('Något gick fel. Försök igen.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <p className="eyebrow">Kom igång</p>
    <h1>Skapa konto</h1>
    <p className="muted" style={{ marginBottom: 22 }}>Dina uppgifter sparas på ett riktigt konto så att du kan logga in igen senare.</p>
    <GoogleButton />
    <div className="auth-divider"><span>eller med e-post</span></div>
    {info && <p className="success-banner center" role="status" style={{ marginBottom: 16 }}><span>{info}</span></p>}
    <form onSubmit={(e) => void submit(e)} noValidate>
      <label className="field"><span>Namn</span><input className="field-input" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" /></label>
      <label className="field"><span>E-postadress</span><input className="field-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
      <PasswordField label="Lösenord" value={password} onChange={setPassword} showChecklist />
      <label className="field"><span>Vad läser du? (valfritt)</span><input className="field-input" value={education} onChange={(e) => setEducation(e.target.value)} placeholder="T.ex. Medieteknik" /></label>
      <label className="field"><span>Universitet (valfritt)</span><input className="field-input" value={university} onChange={(e) => setUniversity(e.target.value)} placeholder="T.ex. Linköpings universitet" /></label>
      <label className="field"><span>År (valfritt)</span><input className="field-input" value={programYear} onChange={(e) => setProgramYear(e.target.value)} placeholder="T.ex. Årskurs 2 eller 2026" /></label>
      <p className="auth-privacy-note">Namn och e-post används för inloggning. Utbildning, universitet och år är valfria och används bara för att visa rätt sammanhang i appen – vi frågar aldrig efter känslig eller privat information.</p>
      {error && <p className="field-error">{error}{passwordChecks && <span className="visually-hidden"> Lösenordskraven som inte är uppfyllda visas i listan ovan.</span>}</p>}
      <button type="submit" className="primary" style={{ width: '100%', marginTop: 8 }} disabled={busy}>{busy ? 'Skapar konto…' : 'Skapa konto'}</button>
    </form>
    <p className="auth-switch">Har du redan ett konto? <button type="button" className="auth-link" onClick={() => navigate('/login')}>Logga in</button></p>
  </>
}

function ForgotPasswordScreen() { // Begär återställning av lösenord
  const { requestPasswordReset } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(''); setInfo(''); setBusy(true)
    try {
      await requestPasswordReset(email.trim().toLowerCase())
      setInfo('Om kontot finns har en återställningslänk skickats. Kontrollera din e-post.')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Något gick fel. Försök igen.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <p className="eyebrow">Återställ lösenord</p>
    <h1>Glömt lösenord?</h1>
    <p className="muted" style={{ marginBottom: 22 }}>Ange din e-postadress så skickar vi en återställningslänk.</p>
    <form onSubmit={(e) => void submit(e)} noValidate>
      <label className="field"><span>E-postadress</span><input className="field-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
      {error && <p className="field-error">{error}</p>}
      {info && <p className="success-banner center" role="status" style={{ marginTop: 0 }}><span>{info}</span></p>}
      <button type="submit" className="primary" style={{ width: '100%', marginTop: 8 }} disabled={busy}>{busy ? 'Skickar…' : 'Skicka återställningslänk'}</button>
    </form>
    <p className="auth-switch"><button type="button" className="auth-link" onClick={() => navigate('/login')}>Tillbaka till inloggning</button></p>
  </>
}

function ResetPasswordScreen() { // Visar formulär för nytt lösenord
  const { user, updatePassword, logout } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token') ?? ''
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [passwordChecks, setPasswordChecks] = useState<ReturnType<typeof checkPassword> | null>(null)
  const [busy, setBusy] = useState(false)

  if (!token && !user) {
    return <>
      <p className="eyebrow">Återställ lösenord</p>
      <h1>Länken saknar en kod</h1>
      <p className="muted" style={{ marginBottom: 22 }}>Den här sidan nås via länken du fick vid "Glömt lösenord?". Be om en ny länk om du hamnade här direkt.</p>
      <button type="button" className="primary" style={{ width: '100%' }} onClick={() => navigate('/forgot-password')}>Begär en ny länk</button>
      <p className="auth-switch"><button type="button" className="auth-link" onClick={() => navigate('/login')}>Tillbaka till inloggning</button></p>
    </>
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(''); setPasswordChecks(null); setBusy(true)
    try {
      if (token) await resetPassword({ token, password })
      else await updatePassword(password)
      if (user) await logout()
      navigate('/login', { replace: true, state: { info: 'Lösenordet är uppdaterat. Du kan nu logga in.' } })
    } catch (err) {
      if (err instanceof ApiError) { setError(err.message); setPasswordChecks(err.passwordChecks ?? null) }
      else setError('Något gick fel. Försök igen.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <p className="eyebrow">Återställ lösenord</p>
    <h1>Välj ett nytt lösenord</h1>
    <form onSubmit={(e) => void submit(e)} noValidate>
      <PasswordField label="Nytt lösenord" value={password} onChange={setPassword} showChecklist />
      {error && <p className="field-error">{error}{passwordChecks && <span className="visually-hidden"> Lösenordskraven som inte är uppfyllda visas i listan ovan.</span>}</p>}
      <button type="submit" className="primary" style={{ width: '100%', marginTop: 8 }} disabled={busy}>{busy ? 'Sparar…' : 'Spara nytt lösenord'}</button>
    </form>
    <p className="auth-switch"><button type="button" className="auth-link" onClick={() => navigate('/login')}>Tillbaka till inloggning</button></p>
  </>
}

export function Auth() { // Visar kontots inloggningsformulär
  return (
    <AuthShell>
      <Routes>
        <Route path="/login" element={<LoginScreen />} />
        <Route path="/register" element={<RegisterScreen />} />
        <Route path="/forgot-password" element={<ForgotPasswordScreen />} />
        <Route path="/reset-password" element={<ResetPasswordScreen />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </AuthShell>
  )
}
