import {RagError} from './rag.ts'
import {readEventStream} from '../src/lib/eventStream.ts'
export function chatConfigured(){ // Kontrollerar AI-inställningarna
 const provider=process.env.AI_CHAT_PROVIDER??'anthropic'
 return Boolean((process.env.AI_CHAT_MODEL || (provider==='anthropic'?process.env.ANTHROPIC_MODEL:provider==='gemini'?process.env.GEMINI_MODEL:'')) && (process.env.AI_CHAT_API_KEY || (provider==='anthropic'?process.env.ANTHROPIC_API_KEY:provider==='gemini'?process.env.GEMINI_API_KEY:provider==='openai-compatible'?process.env.OPENAI_API_KEY:'')))
}
export type ChatInput={system:string;messages:Array<{role:'user'|'assistant';content:string}>;maxTokens:number;signal?:AbortSignal;onText?:(text:string)=>void}
export type ChatResult={text:string;inputTokens?:number;outputTokens?:number;provider:string;model:string;truncated:boolean}
const requestTimeout=(input:ChatInput)=>input.maxTokens>3200?120000:60000
async function anthropic(input:ChatInput):Promise<ChatResult>{ // Skickar frågor till Claude
 const apiKey=process.env.AI_CHAT_API_KEY?.trim()||process.env.ANTHROPIC_API_KEY?.trim(),model=process.env.AI_CHAT_MODEL?.trim()||process.env.ANTHROPIC_MODEL?.trim()
 if(!apiKey||!model)throw new RagError(503,'Claude saknar konfiguration.')
 const {signal,onText}=input
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': process.env.ANTHROPIC_API_VERSION?.trim() || '2026-10-21',
    },
    body: JSON.stringify({
      model,
      max_tokens: input.maxTokens,
      system: input.system,
      messages: input.messages,
      ...(onText ? { stream: true } : {}),
    }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(requestTimeout(input))]) : AbortSignal.timeout(requestTimeout(input)),
  }).catch((error) => {
    if (signal?.aborted) throw error
    throw new RagError(502, 'Kunde inte nå Claude. Försök igen senare.')
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new RagError(response.status === 429 ? 429 : 502,
      response.status === 429
        ? 'Claudes användningsgräns nåddes. Vänta och försök igen.'
        : `Claude avvisade begäran (HTTP ${response.status}). Kontrollera serverns modellkonfiguration.`)
  }
  if (onText) {
    if (!response.body) throw new RagError(502, 'AI-svaret saknar innehåll.')
    let text = ''
    let inputTokens = 0
    let outputTokens = 0
    let complete = false
    let truncated=false
    await readEventStream(response.body, (data) => {
      const event = JSON.parse(data)
      if (event.type === 'error') throw new RagError(502, 'AI-tjänsten avbröt svaret. Försök igen.')
      if (event.type === 'message_start') inputTokens = event.message?.usage?.input_tokens ?? 0
      if (event.type === 'message_delta') outputTokens = event.usage?.output_tokens ?? outputTokens
      if(event.type==='message_delta')truncated ||= event.delta?.stop_reason==='max_tokens'
      if (event.type === 'message_stop') complete = true
      if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
        text += event.delta.text
        onText(text)
      }
    }, signal)
    if (!complete || !text.trim()) throw new RagError(502, 'AI-svaret avbröts innan det var färdigt.')
    return { text, inputTokens, outputTokens, provider: 'anthropic', model,truncated }
  }
  const payload = await response.json() as {
    content?: Array<{ type: string; text?: string }>
    usage?: { input_tokens?: number; output_tokens?: number }
    stop_reason?:string
  }
  const text = payload.content?.filter((item) => item.type === 'text').map((item) => item.text ?? '').join('') ?? ''
  if (!text.trim()) throw new RagError(502, 'AI-modellen returnerade inget användbart svar.')
  return { text, inputTokens: payload.usage?.input_tokens, outputTokens: payload.usage?.output_tokens, provider: 'anthropic', model,truncated:payload.stop_reason==='max_tokens' }
}

async function compatible(input:ChatInput,provider:string):Promise<ChatResult>{ // Använder ett OpenAI-kompatibelt API
 const model=process.env.AI_CHAT_MODEL?.trim(),key=process.env.AI_CHAT_API_KEY?.trim() || (provider==='openai-compatible'?process.env.OPENAI_API_KEY?.trim():undefined)
 const endpoint=process.env.AI_CHAT_API_URL?.trim() || (provider==='openai-compatible'?'https://api.openai.com/v1/chat/completions':'')
 if(!model||!key||!endpoint)throw new RagError(503,'Chattleverantören saknar modell, nyckel eller URL.')
 const url=new URL(endpoint)
 if(url.protocol!=='https:')throw new RagError(503,'Chattleverantören måste använda HTTPS.')
 const tokenField=process.env.AI_CHAT_TOKEN_FIELD || (provider==='nvidia'?'max_tokens':'max_completion_tokens')
 if(!['max_tokens','max_completion_tokens'].includes(tokenField))throw new RagError(503,'Ogiltigt tokenfält för chattleverantören.')
 const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},body:JSON.stringify({model,[tokenField]:input.maxTokens,messages:[{role:'system',content:input.system},...input.messages],stream:Boolean(input.onText)}),signal:input.signal?AbortSignal.any([input.signal,AbortSignal.timeout(requestTimeout(input))]):AbortSignal.timeout(requestTimeout(input))})
 if(!response.ok)throw new RagError(response.status===429?429:502,`AI-tjänsten svarade med HTTP ${response.status}.`)
 let text='',inputTokens:number|undefined,outputTokens:number|undefined,truncated=false
 if(input.onText){
  if(!response.body)throw new RagError(502,'AI-svaret saknar innehåll.')
  let complete=false
  await readEventStream(response.body,(data)=>{
   if(data==='[DONE]'){complete=true;return}
   const event=JSON.parse(data)
   if(event.error)throw new RagError(502,'AI-tjänsten avbröt svaret.')
   const delta=event.choices?.[0]?.delta?.content
   if(typeof delta==='string'){text+=delta;input.onText!(text)}
   if(event.choices?.[0]?.finish_reason)complete=true
   if(event.choices?.[0]?.finish_reason==='length')truncated=true
   inputTokens=event.usage?.prompt_tokens??inputTokens;outputTokens=event.usage?.completion_tokens??outputTokens
  },input.signal)
  if(!complete)throw new RagError(502,'AI-svaret avbröts innan det var färdigt.')
 }else{
  const result=await response.json() as {choices?:Array<{message?:{content?:string};finish_reason?:string}>;usage?:{prompt_tokens?:number;completion_tokens?:number}}
  text=result.choices?.[0]?.message?.content??'';inputTokens=result.usage?.prompt_tokens;outputTokens=result.usage?.completion_tokens
  truncated=result.choices?.[0]?.finish_reason==='length'
 }
 if(!text.trim())throw new RagError(502,'AI-tjänsten returnerade inget användbart svar.')
 return {text,inputTokens,outputTokens,provider,model,truncated}
}

async function gemini(input:ChatInput):Promise<ChatResult>{ // Skickar frågor till Gemini
 const model=process.env.AI_CHAT_MODEL?.trim()||process.env.GEMINI_MODEL?.trim(),key=process.env.AI_CHAT_API_KEY?.trim()||process.env.GEMINI_API_KEY?.trim()
 if(!model||!key)throw new RagError(503,'Gemini-chatten saknar konfiguration.')
 const response=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:${input.onText?'streamGenerateContent?alt=sse':'generateContent'}`,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},body:JSON.stringify({system_instruction:{parts:[{text:input.system}]},contents:input.messages.map((message)=>({role:message.role==='assistant'?'model':'user',parts:[{text:message.content}]})),generationConfig:{maxOutputTokens:input.maxTokens}}),signal:input.signal?AbortSignal.any([input.signal,AbortSignal.timeout(requestTimeout(input))]):AbortSignal.timeout(requestTimeout(input))})
 if(!response.ok)throw new RagError(response.status===429?429:502,`Gemini svarade med HTTP ${response.status}.`)
 let text='',inputTokens:number|undefined,outputTokens:number|undefined,complete=false,truncated=false
 const consume=(result:{candidates?:Array<{content?:{parts?:Array<{text?:string}>};finishReason?:string}>;usageMetadata?:{promptTokenCount?:number;candidatesTokenCount?:number}})=>{
  const delta=result.candidates?.[0]?.content?.parts?.map((part)=>part.text??'').join('')??''
  text+=delta;if(delta)input.onText?.(text)
  complete ||= Boolean(result.candidates?.[0]?.finishReason)
  truncated ||= result.candidates?.[0]?.finishReason==='MAX_TOKENS'
  inputTokens=result.usageMetadata?.promptTokenCount??inputTokens;outputTokens=result.usageMetadata?.candidatesTokenCount??outputTokens
 }
 if(input.onText){if(!response.body)throw new RagError(502,'AI-svaret saknar innehåll.');await readEventStream(response.body,(data)=>consume(JSON.parse(data)),input.signal)}else{consume(await response.json() as Parameters<typeof consume>[0]);complete=true}
 if(!complete||!text.trim())throw new RagError(502,'Gemini-svaret blev inte färdigt.')
 return {text,inputTokens,outputTokens,provider:'gemini',model,truncated}
}

export async function generateChat(input:ChatInput):Promise<ChatResult>{ // Väljer AI-leverantör för chatten
 const provider=process.env.AI_CHAT_PROVIDER?.trim()||'anthropic'
 try{
  if(provider==='anthropic')return await anthropic(input)
  if(provider==='openai-compatible'||provider==='nvidia')return await compatible(input,provider)
  if(provider==='gemini')return await gemini(input)
  throw new RagError(503,'Chattleverantören stöds inte.')
 }catch(error){if(input.signal?.aborted||error instanceof RagError)throw error;throw new RagError(502,'AI-tjänsten kunde inte nås. Försök igen senare.')}
}
