import { useEffect, useRef, useState } from 'react'
import { useStudyLoop } from '../study-loop-context'
import { useAuth } from '../auth-context'
import { ApiError } from '../lib/api'
import { Icon } from '../components/Icon'
import {Modal} from '../components/Modal'

type Tab = 'profile' | 'routine' | 'ai' | 'notifications'

const TABS: { id: Tab; label: string; icon: 'user' | 'clock' | 'sparkle' | 'settings' }[] = [
  { id: 'profile', label: 'Profil', icon: 'user' },
  { id: 'routine', label: 'Studierutin', icon: 'clock' },
  { id: 'ai', label: 'AI & svar', icon: 'sparkle' },
  { id: 'notifications', label: 'Notiser', icon: 'settings' },
]

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

// One small, truthful status readout shared by every tab's save button, so
// "saved" always means persistence actually succeeded, never just that a
// click happened. SaveStatus starts over at 'idle' a few seconds after
// 'saved'/'error' so it doesn't linger as stale information.
function useSaveStatus() { // Håller reda på sparstatus
  const [status, setStatus] = useState<SaveStatus>('idle')
  useEffect(() => {
    if (status !== 'saved' && status !== 'error') return
    const timeout = window.setTimeout(() => setStatus('idle'), 4000)
    return () => window.clearTimeout(timeout)
  }, [status])
  return [status, setStatus] as const
}

function SaveStatusText({ status, savedLabel }: { status: SaveStatus; savedLabel: string }) { // Visar resultat av sparandet
  if (status === 'saved') return <span className="save-status saved" role="status">{savedLabel}</span>
  if (status === 'error') return <span className="save-status error" role="alert">Det gick inte att spara. Kontrollera lagringsutrymmet och försök igen.</span>
  return null
}

export function Settings() { // Visar konto och studieinställningar
  const { state, updateSettings, requestNotifications } = useStudyLoop()
  const { user, updateProfile, updateAvatar, logout,deleteAccount } = useAuth()
  const [deletingAccount,setDeletingAccount]=useState(false)
  const [deleteConfirmation,setDeleteConfirmation]=useState('')
  const [deleteBusy,setDeleteBusy]=useState(false)
  const [deleteError,setDeleteError]=useState('')
  const avatarInput = useRef<HTMLInputElement>(null)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarError, setAvatarError] = useState('')
  const [tab, setTab] = useState<Tab>('profile')
  const [profileDraft, setProfileDraft] = useState(() => ({
    name: user?.name ?? '', education: user?.education ?? '', university: user?.university ?? '', programYear: user?.programYear ?? '',
  }))
  const [savedProfileDraft, setSavedProfileDraft] = useState(() => ({
    name: user?.name ?? '', education: user?.education ?? '', university: user?.university ?? '', programYear: user?.programYear ?? '',
  }))
  const [profileError, setProfileError] = useState('')
  const [profileStatus, setProfileStatus] = useSaveStatus()
  const profileDirty = user != null && (
    profileDraft.name !== savedProfileDraft.name || profileDraft.education !== savedProfileDraft.education ||
    profileDraft.university !== savedProfileDraft.university || profileDraft.programYear !== savedProfileDraft.programYear
  )

  const [routineDraft, setRoutineDraft] = useState(() => ({
    dailyGoalMinutes: state.dailyGoalMinutes, focusMinutes: state.focusMinutes, breakMinutes: state.breakMinutes,
  }))
  const [savedRoutineDraft, setSavedRoutineDraft] = useState(() => ({
    dailyGoalMinutes: state.dailyGoalMinutes, focusMinutes: state.focusMinutes, breakMinutes: state.breakMinutes,
  }))
  const [routineStatus, setRoutineStatus] = useSaveStatus()
  const routineDirty = routineDraft.dailyGoalMinutes !== savedRoutineDraft.dailyGoalMinutes ||
    routineDraft.focusMinutes !== savedRoutineDraft.focusMinutes || routineDraft.breakMinutes !== savedRoutineDraft.breakMinutes


  const notificationSupported = 'Notification' in window
  const anyUnsavedChanges = profileDirty || routineDirty

  const changeTab = (next: Tab) => { // Byter inställningsflik
    if (next === tab) return
    if (anyUnsavedChanges && !window.confirm('Du har osparade ändringar som försvinner om du byter flik. Byta flik utan att spara?')) return
    setTab(next)
  }

  const saveProfile = async () => { // Sparar profiluppgifter
    setProfileError('')
    setProfileStatus('saving')
    try {
      await updateProfile(profileDraft)
      setSavedProfileDraft({ ...profileDraft })
      setProfileStatus('saved')
    } catch (err) {
      setProfileStatus('error')
      setProfileError(err instanceof ApiError ? err.message : 'Det gick inte att spara profilen.')
    }
  }

  const saveRoutine = () => { // Sparar studierutin
    const saved = updateSettings(routineDraft)
    if (saved) setSavedRoutineDraft({ ...routineDraft })
    setRoutineStatus(saved ? 'saved' : 'error')
  }

  const handleAvatarFile = async (file: File | undefined) => { // Laddar upp profilbild
    if (!file) return
    setAvatarError('')
    setAvatarBusy(true)
    try { await updateAvatar(file) }
    catch (error) { setAvatarError(error instanceof ApiError ? error.message : 'Profilbilden kunde inte sparas.') }
    finally { setAvatarBusy(false); if (avatarInput.current) avatarInput.current.value = '' }
  }

  const removeCustomAvatar = async () => { // Tar bort egen profilbild
    setAvatarError('')
    setAvatarBusy(true)
    try { await updateAvatar(null) }
    catch (error) { setAvatarError(error instanceof ApiError ? error.message : 'Profilbilden kunde inte tas bort.') }
    finally { setAvatarBusy(false) }
  }

  return <section>
    <div className="page-header"><p className="eyebrow">PERSONLIGT</p><h1>Inställningar</h1><p>Anpassa StudyLoop efter hur du vill plugga.</p></div>
    <div className="settings-content">
      <nav className="settings-nav" aria-label="Inställningsflikar">
        {TABS.map((item) => (
          <button key={item.id} type="button" className={tab === item.id ? 'settings-nav-item active' : 'settings-nav-item'} onClick={() => changeTab(item.id)} aria-current={tab === item.id ? 'page' : undefined}>
            <Icon name={item.icon} size={16} /><span>{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="settings-panels">
        {tab === 'profile' && <section className="settings-card">
          <div className="settings-card-head">
            <div><strong>Profil</strong><span>Sparas på ditt konto. E-post och lösenord ändras inte här.</span></div>
            <span className="avatar large">{user?.avatarUrl ? <img src={user.avatarUrl} alt="" /> : (profileDraft.name.trim() || 'Student').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()}</span>
          </div>
          <div className="profile-avatar-controls">
            <div><strong>Profilbild</strong><span>{user?.customAvatarUrl ? 'Din uppladdade bild visas i sidofältet.' : user?.avatarUrl ? 'Din Google-bild visas. Du kan välja en egen bild.' : 'Välj en bild som visas bredvid ditt namn.'}</span></div>
            <input ref={avatarInput} className="visually-hidden" type="file" aria-label="Välj profilbild" accept="image/jpeg,image/png,image/webp" onChange={(event) => void handleAvatarFile(event.target.files?.[0])} />
            <div className="profile-avatar-actions"><button type="button" className="secondary" onClick={() => avatarInput.current?.click()} disabled={avatarBusy}>{avatarBusy ? 'Sparar bild…' : user?.avatarUrl ? 'Byt profilbild' : 'Ladda upp bild'}</button>{user?.customAvatarUrl && <button type="button" className="text-action" onClick={() => void removeCustomAvatar()} disabled={avatarBusy}>Återgå till Google-bild</button>}</div>
          </div>
          {avatarError && <p className="field-error" role="alert">{avatarError}</p>}
          <div className="settings-fields">
            <label className="field"><span>Namn</span><input className="field-input" value={profileDraft.name} onChange={(e) => setProfileDraft((d) => ({ ...d, name: e.target.value }))} maxLength={60} /></label>
            <label className="field"><span>E-post</span><input className="field-input" value={user?.email ?? ''} disabled /></label>
            <label className="field"><span>Vad läser du? (valfritt)</span><input className="field-input" value={profileDraft.education} onChange={(e) => setProfileDraft((d) => ({ ...d, education: e.target.value }))} placeholder="T.ex. Medieteknik" /></label>
            <label className="field"><span>Universitet (valfritt)</span><input className="field-input" value={profileDraft.university} onChange={(e) => setProfileDraft((d) => ({ ...d, university: e.target.value }))} placeholder="T.ex. Linköpings universitet" /></label>
            <label className="field field-full"><span>År (valfritt)</span><input className="field-input" value={profileDraft.programYear} onChange={(e) => setProfileDraft((d) => ({ ...d, programYear: e.target.value }))} placeholder="T.ex. Årskurs 2 eller 2026" /></label>
          </div>
          {profileError && <p className="field-error">{profileError}</p>}
          <div className="save-row">
            <button type="button" className="primary" onClick={() => void saveProfile()} disabled={profileStatus === 'saving'}>
              {profileStatus === 'saving' ? 'Sparar…' : 'Spara profil'}
            </button>
            <SaveStatusText status={profileStatus} savedLabel="Profilen har sparats." />
          </div>
          <div className="preference-row" style={{ marginTop: 20 }}>
            <div><strong>Utloggning</strong><span>Loggar ut dig från det här kontot på den här enheten.</span></div>
            <button type="button" className="secondary" onClick={logout}>Logga ut</button>
          </div>
          <div className="preference-row"><div><strong>Radera konto</strong><span>Tar bort kontot, dokument, chattar och studiedata. Kräver en ny inloggning och att dina ändringar har synkats.</span></div><button type="button" className="btn-danger" onClick={()=>setDeletingAccount(true)}>Radera konto</button></div>
        </section>}

        {tab === 'routine' && <section className="settings-card">
          <div className="settings-card-head"><div><strong>Studierutin</strong><span>Styr ditt dagliga mål och fokuspassens längd.</span></div></div>
          <div className="settings-fields">
            <label className="field">
              <span>Dagligt mål (minuter)</span>
              <input className="field-input" type="number" min={15} step={15} value={routineDraft.dailyGoalMinutes} onChange={(e) => setRoutineDraft((d) => ({ ...d, dailyGoalMinutes: Math.max(15, Number(e.target.value) || 0) }))} />
            </label>
            <label className="field">
              <span>Fokuslängd (minuter)</span>
              <input className="field-input" type="number" min={5} value={routineDraft.focusMinutes} onChange={(e) => setRoutineDraft((d) => ({ ...d, focusMinutes: Math.max(5, Number(e.target.value) || 0) }))} />
            </label>
            <label className="field">
              <span>Rastlängd (minuter)</span>
              <input className="field-input" type="number" min={5} value={routineDraft.breakMinutes} onChange={(e) => setRoutineDraft((d) => ({ ...d, breakMinutes: Math.max(5, Number(e.target.value) || 0) }))} />
            </label>
          </div>
          <p className="muted" style={{ marginTop: 14 }}>Fokus- och rastlängden styr när studietimern (i menyraden) föreslår en rast.</p>
          <div className="save-row">
            <button type="button" className="primary" onClick={saveRoutine} disabled={!routineDirty && routineStatus === 'idle'}>Spara studierutin</button>
            <SaveStatusText status={routineStatus} savedLabel="Studierutinen har sparats." />
          </div>
        </section>}

        {tab === 'ai' && <section className="settings-card">
          <div className="settings-card-head"><div><strong>AI &amp; svar</strong><span>Vad som är på och vad som planeras.</span></div></div>
          <div className="info-banner">
            <strong>Så används AI</strong>
            <span>AI Center använder externa AI-tjänster för svar. Relevanta dokumentutdrag skickas när du frågar. Bildanalys kan även skicka sidbilder för att läsa diagram, skannad text och matematik. Dokumentbaserade svar ska ha källhänvisning och sidnummer; kontrollera alltid viktiga uppgifter i originalet.</span>
          </div>
        </section>}

        {tab === 'notifications' && <section className="settings-card">
          <div className="settings-card-head"><div><strong>Fokuspass-påminnelser</strong><span>Webbläsaren kan påminna när ett fokuspass når rasttid. Du startar varje pass själv.</span></div></div>
          <div className="preference-row">
            <div><strong>Webbläsaraviseringar</strong><span>{notificationSupported ? 'Används för rastpåminnelser under fokuspass.' : 'Den här webbläsaren stödjer inte aviseringar.'}</span></div>
            <button type="button" className={state.notificationsEnabled ? 'toggle on' : 'toggle'} role="switch" aria-checked={state.notificationsEnabled} aria-label="Aviseringar för fokuspass" disabled={!notificationSupported} onClick={() => state.notificationsEnabled ? updateSettings({ notificationsEnabled: false }) : void requestNotifications()}><i /></button>
          </div>
          <div className="info-banner"><strong>Du styr när passet startar</strong><span>StudyLoop begär inte aviseringstillstånd automatiskt. Slå på aviseringar här om du vill få en påminnelse när fokustiden är slut.</span></div>
        </section>}
      </div>
    </div>
    {deletingAccount&&<Modal title="Radera ditt konto?" subtitle="Åtgärden går inte att ångra. Backupkopior följer den beslutade retentionstiden." onClose={()=>{if(!deleteBusy)setDeletingAccount(false)}}>
      <label className="field"><span>Skriv RADERA för att bekräfta</span><input className="field-input" value={deleteConfirmation} onChange={(event)=>setDeleteConfirmation(event.target.value)} autoComplete="off" /></label>
      {deleteError&&<p role="alert" className="field-error">{deleteError}</p>}
      <div className="modal-actions"><button className="secondary" disabled={deleteBusy} onClick={()=>setDeletingAccount(false)}>Avbryt</button><button className="btn-danger" disabled={deleteBusy||deleteConfirmation!=='RADERA'} onClick={()=>{setDeleteBusy(true);setDeleteError('');void deleteAccount(deleteConfirmation).catch((error)=>setDeleteError(error instanceof Error?error.message:'Kontot kunde inte raderas.')).finally(()=>setDeleteBusy(false))}}>{deleteBusy?'Startar säker radering…':'Radera permanent'}</button></div>
    </Modal>}
  </section>
}
