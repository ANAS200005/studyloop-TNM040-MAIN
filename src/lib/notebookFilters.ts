import type {Notebook} from './notebooks' // Filtrerar notebooklistan
import type {Course,Lecture} from '../types'

export function notebookCourseIds(notebook:Notebook,lectures:Lecture[]):string[]{
  const sources=new Set(notebook.sourceIds)
  return [...new Set([...notebook.courseIds,...(notebook.sourceScopes??[]).map(scope=>scope.courseId),...lectures.filter(l=>sources.has(l.id)).map(l=>l.courseId)])]
}
export function filterNotebooks(notebooks:Notebook[],courses:Course[],lectures:Lecture[],courseId:string,query:string,sort:string):Notebook[]{
  const search=query.trim().toLocaleLowerCase('sv-SE')
  const knownCourses=new Set(courses.map(c=>c.id))
  return notebooks.filter(n=>{
    const ids=notebookCourseIds(n,lectures)
    if(courseId==='unassigned'?ids.some(id=>knownCourses.has(id)):courseId&& !ids.includes(courseId))return false
    if(!search)return true
    const text=[n.name,...courses.filter(c=>ids.includes(c.id)).map(c=>c.name),...lectures.filter(l=>n.sourceIds.includes(l.id)).flatMap(l=>[l.title,l.fileName])].join(' ').toLocaleLowerCase('sv-SE')
    return text.includes(search)
  }).sort((a,b)=>sort==='name'?a.name.localeCompare(b.name,'sv-SE')||a.id.localeCompare(b.id):b.updatedAt.localeCompare(a.updatedAt)||a.id.localeCompare(b.id))
}
