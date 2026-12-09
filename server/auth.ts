import { randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const serverDir = dirname(fileURLToPath(import.meta.url))
const dataDir = join(serverDir, 'data')
mkdirSync(dataDir, { recursive: true })

const isProduction = process.env.NODE_ENV === 'production'

// Produktionshemligheten måste anges utanför koden. Lokalt sparas en hemlighet
// så att sessioner överlever omstart; filen checkas inte in.
const secretPath = join(dataDir, 'session-secret.txt')
function loadOrCreateSecret(): string { // Läser eller skapar sessionsnyckeln
  if (process.env.SESSION_SECRET) {
    if(isProduction&&process.env.SESSION_SECRET.length<32)throw new Error('SESSION_SECRET måste vara minst 32 tecken i produktion.')
    return process.env.SESSION_SECRET
  }
  if (isProduction) {
    console.error('SESSION_SECRET saknas. I produktion (NODE_ENV=production) måste den sättas som miljövariabel — servern startar inte utan den.')
    process.exit(1)
  }
  if (existsSync(secretPath)) return readFileSync(secretPath, 'utf8').trim()
  const secret = randomBytes(32).toString('hex')
  writeFileSync(secretPath, secret, 'utf8')
  try { chmodSync(secretPath, 0o600) } catch { /* unsupported on this platform; not fatal */ }
  return secret
}
const SESSION_SECRET = loadOrCreateSecret()
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days

export function hashPassword(password: string): { hash: string; salt: string } { // Hashar lösenord med salt
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, 64).toString('hex')
  return { hash, salt }
}

export function verifyPassword(password: string, hash: string, salt: string): boolean { // Kontrollerar lösenordets hash
  const candidate = scryptSync(password, salt, 64)
  const stored = Buffer.from(hash, 'hex')
  return candidate.length === stored.length && timingSafeEqual(candidate, stored)
}

// Ett fast kontrollhash gör att okända e-postadresser ändå tar ungefär samma
// lösenordstid att kontrollera. Det försvårar gissningar om vilka konton som finns.
const DUMMY_SALT = randomBytes(16).toString('hex')
const DUMMY_HASH = scryptSync('a-fixed-dummy-password-never-used-for-a-real-account', DUMMY_SALT, 64).toString('hex')
export function verifyAgainstDummy(password: string): void { // Jämnar ut svarstiden vid okänt konto
  verifyPassword(password, DUMMY_HASH, DUMMY_SALT)
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url')
}

// Signaturen skyddar tokeninnehållet. Servern kontrollerar också sessions-ID:t
// så att utloggning kan återkalla token innan den löper ut.
export function createSessionToken(userId: string, sid: string): string { // Skapar signerad session
  const payload = JSON.stringify({ sub: userId, sid, exp: Date.now() + SESSION_TTL_MS })
  const encodedPayload = base64url(payload)
  const signature = createHmac('sha256', SESSION_SECRET).update(encodedPayload).digest('base64url')
  return `${encodedPayload}.${signature}`
}

export function verifySessionToken(token: string): { userId: string; sid: string } | null { // Kontrollerar sessionens signatur
  const [encodedPayload, signature] = token.split('.')
  if (!encodedPayload || !signature) return null
  const expected = createHmac('sha256', SESSION_SECRET).update(encodedPayload).digest('base64url')
  const sigBuf = Buffer.from(signature)
  const expectedBuf = Buffer.from(expected)
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) return null
  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as { sub: string; sid: string; exp: number }
    if (payload.exp < Date.now()) return null
    return { userId: payload.sub, sid: payload.sid }
  } catch {
    return null
  }
}

export function createResetToken(): string { // Skapar återställningstoken
  return randomBytes(24).toString('hex')
}
