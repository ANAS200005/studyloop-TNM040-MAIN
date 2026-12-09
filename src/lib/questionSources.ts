import {exerciseNumber} from './exerciseReference' // Väljer källor till en fråga

/** Readiness is required only for an explicit material request, not ordinary conversation. */
export function sourcePolicy(question:string,studioRequest=false):'none'|'ready'|'wait' {
  // Studio's source selection is explicit UI state. A conditional fallback in
  // a generated prompt must never be interpreted as deselecting those files.
  if(studioRequest)return 'wait'
  const text=question.trim()
  const sourceRequest=text.replace(/\beller\s+(?:vårt\s+)?(?:senaste|tidigare)\s+samtalsämnet?\s+utan\s+(?:källor|dokument)\b/gi,'')
  if(/\b(utan (?:mina |några )?(?:källor|dokument))\b/i.test(sourceRequest))return 'none'
  if(exerciseNumber(text)!==null)return 'wait'
  if(/\b(?:innehåll|sidantal|sidor|filen|filerna|läsa|avläsa)\b|\b(?:ur|från|utav)\s+(?:den|det|mina|materialet)\b/i.test(text))return 'wait'
  if(/\b(pdf\w*|kursmaterial\w*|käll\w*|dokument\w*|föreläsning\w*|uppgift\s*\d|tenta\w*|sammanfatta)\b/i.test(text))return 'wait'
  if(/^(hej|hejsan|hallå|hello|hi|tack|vem är du|vad kan du hjälpa mig med|vad kan du göra)[!.?\s]*$/i.test(text)||/\ballmän kunskap\b/i.test(text))return 'none'
  return 'ready'
}

