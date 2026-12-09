import type {ChatMessage} from './notebooks' // Hanterar fortsättning av AI-svar
import type {RagConversationTurn} from './rag'
export const CONTINUE_ANSWER='Fortsätt det föregående svaret där det avbröts. Slutför uppgiften utan att upprepa redan färdiga delar.'
export function questionHistory(messages:ChatMessage[],continuation=false):RagConversationTurn[]{
 return messages.filter(message=>message.id!=='welcome').slice(-10).map(message=>({
  role:message.role,
  content:message.role==='assistant'
   ? continuation?message.text.replace(/\[\d+\]/g,'').slice(-20000):message.text.replace(/\[\d+\]/g,'').slice(0,4000)
   :message.text.slice(0,2000),
  ...(message.role==='assistant'&&message.citations?.length?{citations:message.citations.slice(0,6).map(({id,sourceId,fileName,pageNumber})=>({id,sourceId,fileName,pageNumber}))}:{})
 }))
}
