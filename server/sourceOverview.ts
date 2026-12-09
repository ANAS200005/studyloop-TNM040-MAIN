export type OverviewChunk={chunk_id:string;source_id:string;content:string}
/** One excerpt per available source before spending the remaining context budget. */
export function balancedOverview<T extends OverviewChunk>(chunks:T[],sourceIds:string[],maxChars=50000):T[]{ // Fördelar utrymmet mellan valda källor
 const unique=[...new Map(chunks.map(chunk=>[chunk.chunk_id,chunk])).values()]
 const first=sourceIds.flatMap(id=>unique.find(chunk=>chunk.source_id===id)??[])
 const ids=new Set(first.map(chunk=>chunk.chunk_id))
 const ordered=[...first,...unique.filter(chunk=>!ids.has(chunk.chunk_id))]
 const result:T[]=[];let remaining=maxChars
 for(const chunk of ordered){
  if(remaining<=0||result.length>=100)break
  const content=chunk.content.slice(0,Math.min(1000,remaining))
  if(!content.trim())continue
  result.push({...chunk,content});remaining-=content.length
 }
 return result
}
