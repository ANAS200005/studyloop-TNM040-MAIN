import { useEffect, useState,useRef } from 'react' // Gemensam navigation och sidram
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useStudyLoop } from '../study-loop-context'
import { useAuth } from '../auth-context'
import {cloudEnabled} from '../lib/cloudRuntime'
import { Icon } from './Icon'
import { StudyTimer } from './StudyTimer'
import { PageHelp } from './PageHelp'
import { TopSearch } from './TopSearch'
import {useViewportHeight} from '../lib/useViewportHeight'

const PAGE_TITLES: Record<string, string> = {
  '/': 'StudyLoop \u2013 Start',
  '/courses': 'StudyLoop \u2013 Kurser',
  '/ai-center': 'StudyLoop \u2013 AI Center',
  '/schedule': 'StudyLoop \u2013 Schema',
  '/progress': 'StudyLoop \u2013 Progression',
  '/settings': 'StudyLoop \u2013 Inst\u00E4llningar',
}

function titleForPath(pathname: string): string {
  if (pathname.startsWith('/courses/')) return 'StudyLoop \u2013 Kurs'
  if (pathname.startsWith('/mindmap/')) return 'StudyLoop \u2013 Mindmap'
  return PAGE_TITLES[pathname] ?? 'StudyLoop'
}

export function Layout() { // Visar sidmeny och toppfält
  useViewportHeight()
  const { toast, dismissToast } = useStudyLoop()
  const { user, logout } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const [aiSidebarOpen, setAiSidebarOpen] = useState(false)
  const navigation=useRef<HTMLElement>(null)
  const navigationOpen=menuOpen||aiSidebarOpen
  const closeNavigation=()=>{setMenuOpen(false);setAiSidebarOpen(false)}
  const location = useLocation()
  const isAiCenter = location.pathname === '/ai-center'
  const isNotebook = isAiCenter && new URLSearchParams(location.search).has('notebook')
  const name = user?.name ?? 'Student'
  const initials = name.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()

  useEffect(() => { setMenuOpen(false); setAiSidebarOpen(false) }, [location.pathname, location.search])
  useEffect(() => { document.title = titleForPath(location.pathname) }, [location.pathname])
  useEffect(()=>{
    document.body.classList.toggle('ai-workspace-page',isAiCenter)
    return()=>document.body.classList.remove('ai-workspace-page')
  },[isAiCenter])
  useEffect(()=>{
    if(!navigationOpen)return
    const previous=document.activeElement as HTMLElement|null
    const oldOverflow=document.body.style.overflow
    document.body.style.overflow='hidden'
    navigation.current?.querySelector<HTMLButtonElement>('.navigation-close')?.focus()
    const onKey=(event:globalThis.KeyboardEvent)=>{
      if(event.key==='Escape'){setMenuOpen(false);setAiSidebarOpen(false);return}
      if(event.key!=='Tab')return
      const items=Array.from(navigation.current?.querySelectorAll<HTMLElement>('a[href],button:not([disabled])')??[]).filter(item=>item.getClientRects().length)
      const first=items[0],last=items.at(-1)
      if(!first||!last)return
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
    }
    document.addEventListener('keydown',onKey)
    return()=>{document.body.style.overflow=oldOverflow;document.removeEventListener('keydown',onKey);if(previous?.isConnected)previous.focus()}
  },[navigationOpen])

  const navItems = [
    { to: '/', label: '\u00D6versikt', icon: 'grid' as const },
    { to: '/courses', label: 'Mina kurser', icon: 'folder' as const },
    { to: '/ai-center', label: 'AI Center', icon: 'sparkle' as const },
    { to: '/schedule', label: 'Schema', icon: 'calendar' as const },
    { to: '/progress', label: 'Progression', icon: 'sparkle' as const },
    { to: '/settings', label: 'Inst\u00E4llningar', icon: 'settings' as const },
  ]

  return <div className={(isAiCenter ? `app-shell ai-center-shell ${isNotebook ? 'ai-notebook-shell' : 'ai-center-home-shell'}` : 'app-shell')+(navigationOpen?' sidebar-open':'')}>
    <a className="skip-link" href="#main-content">Hoppa till huvudinneh&aring;ll</a>
    <nav id="studyloop-navigation" ref={navigation} className="sidebar" aria-label="Huvudnavigation" role={navigationOpen?'dialog':undefined} aria-modal={navigationOpen?true:undefined}>
      <div className="sidebar-brand-row">
        <button type="button" className="navigation-close" onClick={closeNavigation} aria-label="Stäng StudyLoop-menyn">×</button>
        <NavLink className="brand" to="/" onClick={closeNavigation}><span className="brand-mark"><Icon name="book" size={18} /></span><span>StudyLoop</span></NavLink>
      </div>
      <div className="sidebar-nav">
        {navItems.map((item) => (
            <NavLink key={item.to} className={({ isActive }) => isActive ? 'sidebar-link active' : 'sidebar-link'} to={item.to} end={item.to === '/'} onClick={closeNavigation}>
            <Icon name={item.icon} size={17} />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </div>
      <div className="sidebar-foot">
        <NavLink className="sidebar-user" to="/settings" onClick={closeNavigation}>
          <span className="avatar">{user?.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initials}</span>
          <div><strong>{name}</strong><span>{user?.email}</span></div>
        </NavLink>
        <button type="button" className="sidebar-logout" onClick={logout}>Logga ut</button>
      </div>
    </nav>
    {navigationOpen && <button type="button" className="ai-sidebar-backdrop" onClick={closeNavigation} aria-label="Stäng navigationsbakgrunden" tabIndex={-1} />}
    <div className="app-main" inert={navigationOpen}>
      <header className="topbar">
        <button
          type="button"
          className="menu-toggle"
          aria-expanded={navigationOpen}
          aria-controls="studyloop-navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span aria-hidden="true">{menuOpen ? '\u00D7' : '\u2630'}</span>
          <span className="visually-hidden">{menuOpen ? 'St\u00E4ng meny' : '\u00D6ppna meny'}</span>

        </button>
        <NavLink className="brand" to="/"><span className="brand-mark"><Icon name="book" size={16} /></span><span>StudyLoop</span></NavLink>
        <TopSearch />
        <div className="topbar-spacer" />
        <StudyTimer />
        {!isAiCenter && <PageHelp key={location.pathname} />}

      </header>
      <main className={isAiCenter ? 'main ai-center-main' : 'main'} id="main-content">
        <Outlet context={{ aiSidebarOpen, toggleAiSidebar: () => setAiSidebarOpen((open) => !open) }} />
      </main>
      {!isAiCenter && <footer className="footer">StudyLoop <span aria-hidden="true">&middot;</span> TNM040-prototyp <span aria-hidden="true">&middot;</span> {cloudEnabled?'Material sparas privat i ditt Supabase-konto':'Material lagras i den här webbläsaren'}</footer>}
    </div>
    {toast && <div className={`toast toast-${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
      <span>{toast.message}</span>
      <button type="button" onClick={dismissToast} aria-label="St&auml;ng meddelande">&times;</button>
    </div>}
  </div>
}
