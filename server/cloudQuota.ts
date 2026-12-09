import {getAdminClient,RagError} from './rag.ts'
import {hardeningEnabled} from './hardening.ts'
import {randomUUID} from 'node:crypto'

export async function withAiSlot<T>(owner:string,task:()=>Promise<T>):Promise<T>{ // Begränsar samtidiga AI-anrop
  if(!hardeningEnabled)return task()
  const lease=randomUUID(),client=getAdminClient()
  const admitted=await client.rpc('acquire_studyloop_ai_slot',{p_owner:owner,p_lease:lease})
  if(admitted.error)throw new RagError(503,'AI-kapaciteten kunde inte kontrolleras.')
  if(admitted.data!==true)throw new RagError(429,'För många samtidiga AI-frågor. Vänta tills ett pågående svar är klart.')
  try{return await task()}finally{await client.from('studyloop_ai_leases').delete().eq('owner_id',owner).eq('lease_id',lease).then(()=>{},()=>{})}
}

/** Conservative reservation, not a currency estimate. Never refunded on provider failure. */
export function chatBudgetUnits(input:{system:string;messages:Array<{content:string}>;maxTokens:number}):number { // Beräknar reserverad AI-budget
  // Preserve the existing character-based unit scale; include a conservative output allowance.
  return Math.max(1,input.system.length+input.messages.reduce((sum,message)=>sum+message.content.length,0)+input.maxTokens*4)
}

export async function reserveAiBudget(owner:string,units:number) { // Reserverar AI-budget
  if(!hardeningEnabled)return
  const maximum=Number(process.env.AI_DAILY_BUDGET_UNITS??300000)
  if(!Number.isSafeInteger(maximum)||maximum<1)throw new RagError(503,'AI-budgeten är felkonfigurerad.')
  const {data,error}=await getAdminClient().rpc('reserve_studyloop_ai_budget',{p_owner:owner,p_units:units,p_max:maximum})
  if(error)throw new RagError(503,'AI-budgeten kunde inte kontrolleras.')
  if(data!==true)throw new RagError(429,'StudyLoops dagliga AI-budget är förbrukad. Den återställs kl. 00:00 UTC. Det beror inte på ditt PDF-val. Kontakta administratören om du behöver en högre gräns.')
}

/** Shared database counter: independent of the number of API/worker instances. */
export async function reserveCloudUsage(owner: string,category: string,max: number,seconds: number) { // Begränsar användningen i molnet
  const {data,error} = await getAdminClient().rpc('reserve_studyloop_usage',{p_owner:owner,p_category:category,p_max:max,p_window_seconds:seconds})
  if (error) throw new RagError(503,'Den gemensamma användarkvoten kunde inte kontrolleras.')
  if (data !== true) throw new RagError(429,'Din användningskvot är nådd. Försök igen efter att kvotperioden återställts.')
}
