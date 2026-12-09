import {useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {readAppCache} from '../lib/cloudCache'
import {normalizeNotebooks,type Notebook} from '../lib/notebooks'
import {formatDateTime} from '../lib/format'
import type {Lecture} from '../types'

export function CourseChats({userId,courseId,lectures,newChatUrl}:{userId:string;courseId:string;lectures:Lecture[];newChatUrl:string}){ // Visar notebookar som hör till kursen
  const [notebooks,setNotebooks]=useState<Notebook[]>([])
  useEffect(()=>{
    const key=`studyloop-ai-notebooks:${userId}`
    const refresh=()=>{
      try {
        const deleted=new Set<string>(JSON.parse(readAppCache(`${key}:deleted`)??'[]'))
        setNotebooks(normalizeNotebooks(JSON.parse(readAppCache(key)??'[]')).filter(n=>!deleted.has(n.id)))
      } catch { setNotebooks([]) }
    }
    refresh()
    window.addEventListener('storage',refresh)
    window.addEventListener('focus',refresh)
    return()=>{window.removeEventListener('storage',refresh);window.removeEventListener('focus',refresh)}
  },[userId])
  const ids=new Set(lectures.filter(l=>l.courseId===courseId).map(l=>l.id))
  const chats=notebooks.filter(n=>n.courseIds.includes(courseId)||n.sourceScopes?.some(s=>s.courseId===courseId)||n.sourceIds.some(id=>ids.has(id))).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))
  return <div className="course-chats">
    <div className="page-header split"><div><h2>Studera med AI</h2><p>Få hjälp att förstå kursen, öva och repetera. Fortsätt en chatt nedan eller börja med ett nytt ämne.</p></div><Link className="primary" to={newChatUrl}>Ny AI-chatt</Link></div>
    {!chats.length && <ol className="course-study-steps"><li><strong>Välj material</strong><span>Kursens PDF:er är förvalda. Behåll dem du vill studera.</span></li><li><strong>Välj vad du behöver</strong><span>Få en överblick, förstå ett begrepp eller öva på frågor.</span></li><li><strong>Fortsätt när det passar</strong><span>Samtalet sparas här och finns också i AI Center.</span></li></ol>}
    {chats.length ? <div className="course-chat-list">{chats.map(chat=><Link className="course-chat-card" to={`/ai-center?notebook=${encodeURIComponent(chat.id)}&course=${encodeURIComponent(courseId)}`} key={chat.id}><strong>{chat.name}</strong><span>Senast uppdaterad {formatDateTime(chat.updatedAt)}</span><span>{chat.sourceIds.length} källor{chat.courseIds.length>1?' · Flera kurser':''}</span><span className="course-chat-open">Fortsätt chatten →</span></Link>)}</div> : <div className="info-banner"><strong>Inga AI-chattar i kursen ännu</strong><span>Välj Ny AI-chatt för att börja. Du kan välja kursmaterial och ge samtalet ett namn innan det skapas.</span></div>}
  </div>
}
