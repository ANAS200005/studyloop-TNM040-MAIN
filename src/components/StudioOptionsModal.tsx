import {useState,type FormEvent} from 'react' // Inställningar för studieverktyg
import {Modal} from './Modal'
import {defaultStudioOptions,parseStudioOptions,studioTool,type StudioOptions,type StudioToolId} from '../lib/studio'

export function StudioOptionsModal({toolId,onClose,onStart}:{toolId:StudioToolId;onClose:()=>void;onStart:(options:StudioOptions)=>void}){ // Visar alternativ för studieverkyget
 const [options,setOptions]=useState<StudioOptions>({...defaultStudioOptions})
 const [error,setError]=useState('')
 const tool=studioTool(toolId)!
 const submit=(event:FormEvent)=>{event.preventDefault();try{onStart(parseStudioOptions(options))}catch(error){setError(error instanceof Error?error.message:'Kontrollera dina val.')}}
 const numbered=toolId==='flashcards'||(toolId==='quiz'&&options.quizMode!=='interactive')
 return <Modal title={tool.title} subtitle="Välj hur du vill studera. Resultatet visas i chatten." onClose={onClose}>
  <form onSubmit={submit} className="studio-options-form">
   {['summary','mindmap','guide','table'].includes(toolId)&&<label className="modal-field"><span>Omfattning</span><select className="field-input" value={options.detail} onChange={event=>setOptions({...options,detail:event.target.value as StudioOptions['detail']})}>
    <option value="brief">{toolId==='summary'?'Kortfattad sammanfattning':'Enkel och tydlig'}</option><option value="detailed">Utförlig och nyanserad</option>
   </select></label>}
   {toolId==='quiz'&&<label className="modal-field"><span>Quizformat</span><select className="field-input" value={options.quizMode} onChange={event=>setOptions({...options,quizMode:event.target.value as StudioOptions['quizMode']})}>
    <option value="interactive">En fråga i taget – återkoppling efter mitt svar</option><option value="withAnswers">Alla frågor med separat facit</option><option value="withoutAnswers">Alla frågor utan facit</option>
   </select></label>}
   {numbered&&<label className="modal-field"><span>{toolId==='flashcards'?'Antal flashcards':'Antal frågor'}</span><input className="field-input" type="number" min={4} max={40} step={1} required value={Number.isNaN(options.count)?'':options.count} onChange={event=>setOptions({...options,count:event.target.valueAsNumber})}/><small className="muted">Välj mellan 4 och 40.</small></label>}
   {toolId==='guide'&&<>
    <label className="modal-field"><span>Mål</span><select className="field-input" value={options.goal} onChange={event=>setOptions({...options,goal:event.target.value as StudioOptions['goal']})}><option value="exam">Förbereda mig inför prov eller tenta</option><option value="general">Förstå ämnet och lära mig långsiktigt</option></select></label>
    <label className="modal-field"><span>Antal studiedagar</span><input className="field-input" type="number" min={1} max={60} step={1} required value={Number.isNaN(options.days)?'':options.days} onChange={event=>setOptions({...options,days:event.target.valueAsNumber})}/><small className="muted">Planen fördelas över 1–60 dagar.</small></label>
   </>}
   {error&&<p className="field-error" role="alert">{error}</p>}
   <div className="modal-actions"><button className="secondary" type="button" onClick={onClose}>Avbryt</button><button className="primary" type="submit">{toolId==='quiz'?'Starta quiz':`Skapa ${tool.title.toLocaleLowerCase('sv-SE')}`}</button></div>
  </form>
 </Modal>
}
