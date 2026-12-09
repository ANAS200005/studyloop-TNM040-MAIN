import { createServer, IncomingMessage, ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { db, type UserRow } from './db.ts'
import { hashPassword, verifyPassword, verifyAgainstDummy, createSessionToken, verifySessionToken, createResetToken, SESSION_TTL_MS } from './auth.ts'
import { isValidEmail, isPasswordStrongEnough, checkPassword, parseJsonObject } from './validation.ts'
import { consumeRateLimit, RAG_INDEX_LIMIT, RAG_INDEX_BURST_LIMIT } from './rateLimit.ts'
import { answerRagQuestion, deleteRagDocument, getAdminClient, RagError } from './rag.ts'
import { enqueueRagDocument, getRagDocumentStatus, startRagIndexWorker } from './ragQueue.ts'
import { verifySupabaseAccessToken } from './supabaseAuth.ts'
import { cloudPrincipal, saveCloudIdentity } from './cloudIdentity.ts'
import { storedDocumentJob,readStoredExercise } from './cloudDocuments.ts'
import { reserveCloudUsage } from './cloudQuota.ts'
import {saveCloudProfile} from './profile.ts'
import {requestAccountDeletion} from './accountDeletion.ts'
import {workerReadiness} from './readiness.ts'
import {hardeningEnabled} from './hardening.ts'
import { analyzeVisualPage, getVisionProviderInfo, type VisionPageInput } from './vision.ts'

const PORT = Number(process.env.PORT) || 4000
const NODE_ENV = process.env.NODE_ENV ?? 'development'
const isProduction = NODE_ENV === 'production'
const cloudMode = process.env.CLOUD_STORAGE_ENABLED === 'true'
if(isProduction&&(!cloudMode||!hardeningEnabled))throw new Error('Produktion kräver verifierad molnlagring och CLOUD_HARDENING_ENABLED=true.')
const verifiedCloudRequests = new WeakMap<IncomingMessage, {user: UserRow; sid: string}>()
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000 // En timme
const MAX_BODY_BYTES = 1024 * 1024 // Begränsar storleken på JSON-anrop.

// Produktion måste ange vilka webbplatser som får anropa API:t.
if (isProduction && !process.env.CORS_ORIGIN) {
  console.error('CORS_ORIGIN saknas. I produktion (NODE_ENV=production) måste tillåtna origin(s) sättas explicit — servern startar inte utan den.')
  process.exit(1)
}
const ALLOWED_ORIGINS = (process.env.CORS_ORIGIN ?? 'http://localhost:5183,http://127.0.0.1:5183')
  .split(',').map((s) => s.trim()).filter(Boolean)
if(isProduction&&ALLOWED_ORIGINS.some((origin)=>{try{return new URL(origin).protocol!=='https:'}catch{return true}}))throw new Error('Produktion kräver giltiga HTTPS-origins i CORS_ORIGIN.')

// Kända fel kan visas för användaren. Oväntade fel loggas privat och får ett
// neutralt felmeddelande så att intern information inte läcker ut.
class HttpError extends Error {
  status: number
  retryAfterSeconds?: number
  passwordChecks?: ReturnType<typeof checkPassword>
  constructor(status: number, message: string, passwordChecks?: ReturnType<typeof checkPassword>) {
    super(message)
    this.status = status
    this.passwordChecks = passwordChecks
  }
}

// Små hjälpfunktioner för HTTP-anrop.

function toPublicUser(row: UserRow) { // Väljer uppgifter som får visas
  return { id: row.id, authUserId:row.supabase_user_id??null, name: row.name, email: row.email, education: row.education, university: row.university, programYear: row.program_year }
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> { // Läser och storlekskontrollerar JSON
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let tooLarge = false
    req.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        // Sluta spara data över gränsen men läs klart anropet innan 413-svaret.
        tooLarge = true
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (tooLarge) return reject(new HttpError(413, 'Förfrågan är för stor.'))
      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw) return resolve({})
      try {
        resolve(parseJsonObject(raw))
      } catch {
        reject(new HttpError(400, 'Ogiltig JSON i förfrågan.'))
      }
    })
    req.on('error', () => reject(new HttpError(400, 'Kunde inte läsa förfrågan.')))
  })
}

function send(res: ServerResponse, status: number, body: unknown) { // Skickar JSON-svar
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

function clientKey(req: IncomingMessage): string { // Identifierar anslutningen
  // Använd anslutningens adress; X-Forwarded-For kan förfalskas utan en
  // uttryckligen betrodd proxy.
  return req.socket.remoteAddress ?? 'unknown'
}

function enforceRateLimit(req: IncomingMessage, bucket: string, max: number, windowMs: number) { // Begränsar antal anrop
  const limit = consumeRateLimit(`${bucket}:${clientKey(req)}`, max, windowMs)
  if (limit.limited) {
    const error = new HttpError(429, 'För många försök. Vänta en stund och försök igen.')
    error.retryAfterSeconds = limit.retryAfterSeconds
    throw error
  }
}

function getUserByEmail(email: string): UserRow | undefined { // Söker konto via e-post
  return db.prepare('SELECT * FROM users WHERE email = ?').get(email.trim().toLowerCase()) as UserRow | undefined
}

function getUserById(id: string): UserRow | undefined { // Söker konto via ID
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined
}

function createSession(userId: string): string { // Sparar ny session
  const sid = randomUUID()
  const now = new Date()
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS)
  db.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(sid, userId, now.toISOString(), expiresAt.toISOString())
  return createSessionToken(userId, sid)
}

// Kontrollera signatur, giltighetstid och att sessionen inte har återkallats.
function authenticate(req: IncomingMessage): { user: UserRow; sid: string } | null { // Kontrollerar lokal session
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) return null
  const verified = verifySessionToken(header.slice('Bearer '.length))
  if (!verified) return null
  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(verified.sid) as { id: string; user_id: string; expires_at: string } | undefined
  if (!session || new Date(session.expires_at).getTime() < Date.now()) return null
  const user = getUserById(verified.userId)
  if (!user) return null
  return { user, sid: verified.sid }
}

function requireAuth(req: IncomingMessage): { user: UserRow; sid: string } { // Kräver en giltig inloggning
  const cloud = verifiedCloudRequests.get(req)
  if (cloud) return cloud
  if (cloudMode) throw new HttpError(401,'Logga in med Supabase igen.')
  const session = authenticate(req)
  if (!session) throw new HttpError(401, 'Inte inloggad.')
  return session
}

// Hanterare för appens API-adresser.

function handleRegister(req: IncomingMessage, body: Record<string, unknown>, res: ServerResponse) { // Skapar lokalt konto
  enforceRateLimit(req, 'register', 5, 15 * 60 * 1000)
  const name = String(body.name ?? '').trim()
  const email = String(body.email ?? '').trim().toLowerCase()
  const password = String(body.password ?? '')
  const education = body.education ? String(body.education).trim().slice(0, 200) : null
  const university = body.university ? String(body.university).trim().slice(0, 200) : null
  const programYear = body.programYear ? String(body.programYear).trim().slice(0, 50) : null

  if (!name || name.length > 120) throw new HttpError(400, 'Ange ditt namn.')
  if (!isValidEmail(email) || email.length > 200) throw new HttpError(400, 'Ange en giltig e-postadress.')
  if (!isPasswordStrongEnough(password)) {
    throw new HttpError(400, 'Lösenordet uppfyller inte kraven.', checkPassword(password))
  }
  if (getUserByEmail(email)) throw new HttpError(409, 'E-postadressen används redan.')

  const { hash, salt } = hashPassword(password)
  const user: UserRow = {
    id: randomUUID(), name, email, education, university, program_year: programYear,
    password_hash: hash, password_salt: salt, created_at: new Date().toISOString(),
  }
  db.prepare('INSERT INTO users (id, name, email, education, university, program_year, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(user.id, user.name, user.email, user.education, user.university, user.program_year, user.password_hash, user.password_salt, user.created_at)

  send(res, 201, { token: createSession(user.id), user: toPublicUser(user) })
}

function handleLogin(req: IncomingMessage, body: Record<string, unknown>, res: ServerResponse) { // Loggar in lokalt konto
  enforceRateLimit(req, 'login', 10, 5 * 60 * 1000)
  const email = String(body.email ?? '').trim().toLowerCase()
  const password = String(body.password ?? '')
  const user = getUserByEmail(email)
  // Kontrollera även ett fast hash när kontot saknas så att svarstiden blir
  // liknande för okänt konto och fel lösenord.
  const valid = user ? verifyPassword(password, user.password_hash, user.password_salt) : (verifyAgainstDummy(password), false)
  if (!user || !valid) throw new HttpError(401, 'Fel e-postadress eller lösenord.')
  send(res, 200, { token: createSession(user.id), user: toPublicUser(user) })
}

function handleLogout(req: IncomingMessage, res: ServerResponse) { // Avslutar sessionen
  const header = req.headers.authorization
  if (header?.startsWith('Bearer ')) {
    const verified = verifySessionToken(header.slice('Bearer '.length))
    if (verified) db.prepare('DELETE FROM sessions WHERE id = ?').run(verified.sid)
  }
  send(res, 200, { message: 'Utloggad.' })
}

function handleForgotPassword(req: IncomingMessage, body: Record<string, unknown>, res: ServerResponse) { // Startar lösenordsåterställning
  enforceRateLimit(req, 'forgot-password', 5, 15 * 60 * 1000)
  const email = String(body.email ?? '').trim().toLowerCase()
  const user = getUserByEmail(email)
  // Rensa gamla återställningslänkar oavsett om adressen har ett konto.
  db.prepare('DELETE FROM password_resets WHERE expires_at < ?').run(new Date().toISOString())
  // Samma svar hindrar någon från att ta reda på vilka adresser som har konto.
  if (user) {
    // En ny begäran gör tidigare återställningslänkar ogiltiga.
    db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(user.id)
    const token = createResetToken()
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString()
    db.prepare('INSERT INTO password_resets (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, user.id, expiresAt)
    // Endast lokal utveckling: länken skrivs i serverloggen utan e-posttjänst.
    // Använd aldrig den här reservlösningen i produktion.
    if (!isProduction) {
      const origin = process.env.APP_ORIGIN ?? 'http://localhost:5183'
      console.log(`[password reset] ${user.email} -> ${origin}/reset-password?token=${token} (giltig 1 timme)`)
    } else {
      console.warn('[password reset] Inget e-postutskick är konfigurerat i produktion — länken kunde inte levereras.')
    }
  }
  send(res, 200, { message: 'Om kontot finns har en återställningslänk skickats.' })
}

function handleResetPassword(body: Record<string, unknown>, res: ServerResponse) { // Byter lösenord
  const token = String(body.token ?? '')
  const password = String(body.password ?? '')
  const reset = db.prepare('SELECT * FROM password_resets WHERE token = ?').get(token) as { token: string; user_id: string; expires_at: string } | undefined
  if (!reset || new Date(reset.expires_at).getTime() < Date.now()) {
    throw new HttpError(400, 'Länken är ogiltig eller har gått ut.')
  }
  if (!isPasswordStrongEnough(password)) {
    throw new HttpError(400, 'Lösenordet uppfyller inte kraven.', checkPassword(password))
  }
  const { hash, salt } = hashPassword(password)
  db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?').run(hash, salt, reset.user_id)
  db.prepare('DELETE FROM password_resets WHERE token = ?').run(token)
  // Lösenordsbyte avslutar alla sessioner för kontot.
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(reset.user_id)
  send(res, 200, { message: 'Lösenordet har uppdaterats.' })
}

async function handleSupabaseExchange(req: IncomingMessage, res: ServerResponse) { // Kopplar Supabase-sessionen till API:t
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) throw new HttpError(401, 'Supabase-inloggningen saknas.')
  if (!process.env.SUPABASE_URL?.trim() || !process.env.SUPABASE_SECRET_KEY?.trim()) {
    throw new HttpError(503, 'Supabase Auth saknar serverkonfiguration.')
  }
  const authUser = await verifySupabaseAccessToken(header.slice('Bearer '.length))
  if (!authUser) throw new HttpError(401, 'Supabase-sessionen har gått ut. Logga in igen.')
  const email = authUser.email?.trim().toLowerCase()
  if (!email || !isValidEmail(email)) throw new HttpError(403, 'Supabase-kontot saknar en giltig e-postadress.')
  if (!authUser.email_confirmed_at) throw new HttpError(403, 'Bekräfta din e-postadress innan du fortsätter.')
  if (cloudMode) {
    const linked = await cloudPrincipal(authUser)
    const existing = db.prepare('SELECT * FROM users WHERE supabase_user_id = ?').get(authUser.id) as UserRow | undefined
    const legacy = existing ?? getUserByEmail(email)
    if (legacy?.supabase_user_id && legacy.supabase_user_id !== authUser.id) throw new HttpError(409,'E-postadressen är kopplad till ett annat konto.')
    const account = linked.id !== authUser.id ? linked : legacy ?? linked
    await saveCloudIdentity(authUser.id,account.id)
    if(legacy && !legacy.supabase_user_id)db.prepare('UPDATE users SET supabase_user_id = ? WHERE id = ?').run(authUser.id,legacy.id)
    return send(res,200,{token:header.slice('Bearer '.length),user:toPublicUser({...account,supabase_user_id:authUser.id})})
  }

  let user = db.prepare('SELECT * FROM users WHERE supabase_user_id = ?').get(authUser.id) as UserRow | undefined
  if (!user) {
    user = getUserByEmail(email)
    if (user?.supabase_user_id && user.supabase_user_id !== authUser.id) {
      throw new HttpError(409, 'E-postadressen är redan kopplad till ett annat Supabase-konto.')
    }
    if (user) {
      db.prepare('UPDATE users SET supabase_user_id = ? WHERE id = ?').run(authUser.id, user.id)
      user = { ...user, supabase_user_id: authUser.id }
    } else {
      const metadata = authUser.user_metadata ?? {}
      const metadataString = (key: string) => typeof metadata[key] === 'string' ? String(metadata[key]).trim().slice(0, 200) || null : null
      const name = metadataString('full_name') ?? metadataString('name') ?? email.split('@')[0]
      const { hash, salt } = hashPassword(randomUUID())
      user = {
        id: randomUUID(), name: name.slice(0, 120), email, education: metadataString('education'),
        university: metadataString('university'), program_year: metadataString('program_year'),
        password_hash: hash, password_salt: salt, created_at: new Date().toISOString(), supabase_user_id: authUser.id,
      }
      db.prepare('INSERT INTO users (id, name, email, education, university, program_year, password_hash, password_salt, created_at, supabase_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(user.id, user.name, user.email, user.education, user.university, user.program_year, user.password_hash, user.password_salt, user.created_at, authUser.id)
    }
  }
  send(res, 200, { token: createSession(user.id), user: toPublicUser(user) })
}
function handleMe(req: IncomingMessage, res: ServerResponse) { // Hämtar användarprofil
  const { user } = requireAuth(req)
  send(res, 200, { user: toPublicUser(user) })
}

// Den här adressen ändrar bara profilfält. E-post och lösenord har egna flöden.
async function handleUpdateMe(req: IncomingMessage, body: Record<string, unknown>, res: ServerResponse) { // Uppdaterar användarprofil
  const { user } = requireAuth(req)
  const name = body.name !== undefined ? String(body.name).trim().slice(0, 120) : user.name
  if (!name) throw new HttpError(400, 'Ange ditt namn.')
  const education = body.education !== undefined ? (String(body.education).trim().slice(0, 200) || null) : user.education
  const university = body.university !== undefined ? (String(body.university).trim().slice(0, 200) || null) : user.university
  const programYear = body.programYear !== undefined ? (String(body.programYear).trim().slice(0, 50) || null) : user.program_year
  if (cloudMode) {
    if(!user.supabase_user_id)throw new HttpError(401,'Logga in med Supabase igen.')
    await saveCloudProfile(user.supabase_user_id,{name,education,university,program_year:programYear})
    return send(res,200,{user:toPublicUser({...user,name,education,university,program_year:programYear})})
  }
  db.prepare('UPDATE users SET name = ?, education = ?, university = ?, program_year = ? WHERE id = ?')
    .run(name, education, university, programYear, user.id)
  send(res, 200, { user: toPublicUser({ ...user, name, education, university, program_year: programYear }) })
}

// Koppla API-adresser till rätt hanterare.

const server = createServer((req, res) => {
  const requestId = randomUUID()
  const requestStarted = Date.now()
  res.setHeader('X-Request-Id',requestId)
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Cache-Control','no-store')
  if(isProduction)res.setHeader('Strict-Transport-Security','max-age=31536000')
  res.once('finish',()=>{
    if(cloudMode)console.info(JSON.stringify({event:'http',requestId,method:req.method,path:(req.url??'').split('?')[0],status:res.statusCode,durationMs:Date.now()-requestStarted}))
  })
  const origin = req.headers.origin
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
  }
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
  res.setHeader('Access-Control-Expose-Headers', 'Retry-After')
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }

  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`)

  void (async () => {
    try {
      if (req.method==='GET' && url.pathname==='/healthz') return send(res,200,{status:'ok'})
      if (req.method==='GET' && url.pathname==='/readyz') {
        if (!cloudMode) return send(res,200,{status:'ok',storage:'legacy'})
        const client=getAdminClient()
        const checks=await Promise.all([client.from('studyloop_records').select('id').limit(0),client.from('studyloop_account_links').select('auth_user_id').limit(0),client.storage.getBucket('studyloop-documents')])
        const failed=checks.some((check)=>check.error)
        const worker=await workerReadiness()
        return send(res,failed||!worker.ready?503:200,{status:failed||!worker.ready?'not-ready':'ok',storage:'supabase',worker:worker.reason})
      }
      if (cloudMode && ['/api/auth/register','/api/auth/login','/api/auth/forgot-password','/api/auth/reset-password'].includes(url.pathname)) throw new HttpError(410,'Använd Supabase Auth för kontohantering.')
      if (cloudMode && url.pathname !== '/api/auth/supabase/exchange') {
        const bearer = req.headers.authorization
        if (bearer?.startsWith('Bearer ')) {
          const authUser = await verifySupabaseAccessToken(bearer.slice(7))
          if (!authUser?.email_confirmed_at) throw new HttpError(401,'Supabase-sessionen är ogiltig eller har gått ut.')
          verifiedCloudRequests.set(req,{user:await cloudPrincipal(authUser,req.method==='DELETE'&&url.pathname==='/api/auth/me'),sid:'supabase'})
        }
      }
      if (req.method === 'POST' && url.pathname === '/api/auth/register') return handleRegister(req, await readJsonBody(req), res)
      if (req.method === 'POST' && url.pathname === '/api/auth/login') return handleLogin(req, await readJsonBody(req), res)
      if (req.method === 'POST' && url.pathname === '/api/auth/logout') return handleLogout(req, res)
      if (req.method === 'POST' && url.pathname === '/api/auth/forgot-password') return handleForgotPassword(req, await readJsonBody(req), res)
      if (req.method === 'POST' && url.pathname === '/api/auth/reset-password') return handleResetPassword(await readJsonBody(req), res)
      if (req.method === 'POST' && url.pathname === '/api/auth/supabase/exchange') return await handleSupabaseExchange(req, res)
      if (req.method === 'GET' && url.pathname === '/api/auth/me') return handleMe(req, res)
      if (req.method === 'PATCH' && url.pathname === '/api/auth/me') return await handleUpdateMe(req, await readJsonBody(req), res)
      if(req.method==='DELETE' && url.pathname==='/api/auth/me') {
        const {user}=requireAuth(req)
        if(!cloudMode || !user.supabase_user_id)throw new HttpError(403,'Supabase-inloggning krävs.')
        const body=await readJsonBody(req)
        await requestAccountDeletion(user.supabase_user_id,user.id,req.headers.authorization!.slice(7),body.confirmation)
        // Rensa den äldre databasen innan Auth-kontot tas bort.
        db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(user.id)
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id)
        db.prepare('DELETE FROM users WHERE id = ? AND supabase_user_id = ?').run(user.id,user.supabase_user_id)
        const acknowledged=await getAdminClient().from('studyloop_deletion_requests').update({legacy_cleanup_done:true}).eq('auth_owner',user.supabase_user_id)
        if(acknowledged.error)throw new HttpError(503,'Raderingen är spärrad i väntan på bekräftad kontostädning. Försök igen.')
        return send(res,202,{message:'Kontoraderingen har startats och fortsätter i bakgrunden.'})
      }
      if (req.method === 'POST' && url.pathname === '/api/rag/documents/index') {
        const { user } = requireAuth(req)
        if(cloudMode)throw new HttpError(410,'Använd privat dokumentuppladdning och /api/documents/process i molnläget.')
        if(user.supabase_user_id)await reserveCloudUsage(user.supabase_user_id,'document-index',120,3600)
        enforceRateLimit(req, `rag-index-burst:${user.id}`, RAG_INDEX_BURST_LIMIT.max, RAG_INDEX_BURST_LIMIT.windowMs)
        enforceRateLimit(req, `rag-index:${user.id}`, RAG_INDEX_LIMIT.max, RAG_INDEX_LIMIT.windowMs)
        res.setHeader('Cache-Control', 'no-store')
        const body = await readJsonBody(req)
        if (body.storedPath !== undefined || body.authOwner !== undefined) throw new HttpError(400,'Ogiltigt indexeringsunderlag.')
        return send(res, 202, await enqueueRagDocument(user.id, body))
      }
      if (req.method === 'POST' && url.pathname === '/api/documents/process') {
        const {user} = requireAuth(req)
        if (!cloudMode || !user.supabase_user_id) throw new HttpError(403,'Molnlagring och Supabase-inloggning krävs.')
        await reserveCloudUsage(user.supabase_user_id,'document-index',120,3600)
        enforceRateLimit(req,`cloud-index:${user.id}`,120,60*60*1000)
        const body = await readJsonBody(req)
        if (typeof body.sourceId !== 'string' || body.sourceId.length > 180) throw new HttpError(400,'Ogiltigt dokument-ID.')
        const payload = await storedDocumentJob(user.supabase_user_id,body.sourceId,body.analyzeVisual === true)
        return send(res,202,await enqueueRagDocument(user.id,payload))
      }
      if (req.method === 'GET' && url.pathname === '/api/rag/visual/config') {
        requireAuth(req)
        res.setHeader('Cache-Control', 'no-store')
        return send(res, 200, getVisionProviderInfo())
      }
      if (req.method === 'POST' && url.pathname === '/api/rag/visual/analyze') {
        const { user } = requireAuth(req)
        enforceRateLimit(req, `rag-visual:${user.id}`, 420, 60 * 60 * 1000)
        const body = await readJsonBody(req)
        const pageNumber = Number(body.pageNumber)
        if(cloudMode && user.supabase_user_id){
          if(typeof body.sourceId!=='string'||!Number.isInteger(pageNumber)||pageNumber<1||pageNumber>400)throw new HttpError(400,'Välj en sparad PDF och ett giltigt sidnummer.')
          const controller=new AbortController()
          res.once('close',()=>{if(!res.writableEnded)controller.abort()})
          return send(res,200,await readStoredExercise(user.supabase_user_id,body.sourceId,pageNumber,controller.signal))
        }
        await reserveCloudUsage(user.id,'vision-pages',200,86400)
        const mimeType = body.mimeType
        const imageBase64 = body.imageBase64
        const extractedText = body.extractedText
        if (body.mode !== undefined && body.mode !== 'exercise') throw new HttpError(400, 'Ogiltigt läsläge.')
        if (!Number.isInteger(pageNumber) || pageNumber < 1 || typeof imageBase64 !== 'string' || imageBase64.length < 100 || imageBase64.length > 820_000) {
          throw new HttpError(400, 'Ogiltig eller för stor sidbild.')
        }
        if (mimeType !== 'image/jpeg' || (typeof extractedText !== 'string' && extractedText !== undefined)) {
          throw new HttpError(400, 'Sidbilden måste vara JPEG och texten giltig.')
        }
        res.setHeader('Cache-Control', 'no-store')
        const controller = new AbortController()
        res.once('close', () => { if (!res.writableEnded) controller.abort() })
        const result = await analyzeVisualPage({
          pageNumber,
          mimeType,
          imageBase64,
          extractedText: typeof extractedText === 'string' ? extractedText.slice(0, 8_000) : '',
          ...(body.mode === 'exercise' ? { mode: 'exercise' as const } : {}),
        } satisfies VisionPageInput, controller.signal)
        return send(res, 200, result)
      }
      if (req.method === 'POST' && url.pathname === '/api/rag/chat') {
        const { user } = requireAuth(req)
        if (cloudMode && user.supabase_user_id) await reserveCloudUsage(user.supabase_user_id,'chat',20,300)
        enforceRateLimit(req, `rag-chat:${user.id}`, 20, 5 * 60 * 1000)
        res.setHeader('Cache-Control', 'no-store')
        const controller = new AbortController()
        res.once('close', () => { if (!res.writableEnded) controller.abort() })
        const body = await readJsonBody(req)
        if (body.stream !== true) return send(res, 200, await answerRagQuestion(user.id, body, controller.signal,undefined,user.supabase_user_id??undefined))
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' })
        res.flushHeaders()
        const emit = (event: unknown) => {
          if (!res.destroyed && !res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`)
        }
        const heartbeat = setInterval(() => { if (!res.destroyed) res.write(': keep-alive\n\n') }, 10_000)
        try {
          const result = await answerRagQuestion(user.id, body, controller.signal, (update) => emit({ type: 'update', ...update }),user.supabase_user_id??undefined)
          emit({ type: 'done', ...result })
        } catch (error) {
          if (!controller.signal.aborted) emit({ type: 'error', error: error instanceof RagError ? error.message : 'Svaret avbröts. Försök igen.' })
        } finally {
          clearInterval(heartbeat)
          res.end()
        }
        return
      }
      if (req.method === 'GET' && url.pathname.startsWith('/api/rag/documents/') && url.pathname.endsWith('/status')) {
        const { user } = requireAuth(req)
        const sourceId = decodeURIComponent(url.pathname.slice('/api/rag/documents/'.length, -'/status'.length))
        res.setHeader('Cache-Control', 'no-store')
        return send(res, 200, await getRagDocumentStatus(user.id, sourceId))
      }
      if (req.method === 'DELETE' && url.pathname.startsWith('/api/rag/documents/')) {
        const { user } = requireAuth(req)
        const sourceId = decodeURIComponent(url.pathname.slice('/api/rag/documents/'.length))
        await deleteRagDocument(user.id, sourceId, user.supabase_user_id ?? undefined)
        res.setHeader('Cache-Control', 'no-store')
        return send(res, 200, { deleted: true })
      }
      send(res, 404, { error: 'Hittades inte.' })
    } catch (err) {
      if (res.destroyed || res.writableEnded) return
      if (err instanceof HttpError) {
        if (err.retryAfterSeconds) res.setHeader('Retry-After', String(err.retryAfterSeconds))
        send(res, err.status, { error: err.message, ...(err.retryAfterSeconds ? { retryAfterSeconds: err.retryAfterSeconds } : {}), ...(err.passwordChecks ? { passwordChecks: err.passwordChecks } : {}) })
        return
      }
      if (err instanceof RagError) {
        send(res, err.status, { error: err.message })
        return
      }
      // Logga oväntade fel på servern utan att visa detaljer för användaren.
      console.error('Oväntat serverfel:', err)
      send(res, 500, { error: 'Något oväntat gick fel. Försök igen senare.' })
    }
  })()
})

server.listen(PORT, () => {
  console.log(`StudyLoop-servern körs på http://localhost:${PORT} (${NODE_ENV})`)
  if (!isProduction) console.log(`Tillåtna origins: ${ALLOWED_ORIGINS.join(', ')}`)
  if (process.env.RAG_WORKER_MODE !== 'external') startRagIndexWorker()
})
