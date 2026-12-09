// Serverns validering gäller oavsett vilka kontroller webbläsaren gör.

export interface PasswordCheck {
  id: string
  label: string
  met: boolean
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isValidEmail(email: string): boolean { // Kontrollerar e-postformat
  return EMAIL_PATTERN.test(email.trim())
}

// Minst 12 tecken, stor bokstav, liten bokstav, siffra och specialtecken.
export function checkPassword(password: string): PasswordCheck[] { // Kontrollerar lösenordskraven
  return [
    { id: 'length', label: 'Minst 12 tecken', met: password.length >= 12 },
    { id: 'upper', label: 'En stor bokstav', met: /[A-ZÅÄÖ]/.test(password) },
    { id: 'lower', label: 'En liten bokstav', met: /[a-zåäö]/.test(password) },
    { id: 'digit', label: 'En siffra', met: /[0-9]/.test(password) },
    { id: 'special', label: 'Ett specialtecken', met: /[^A-Za-zÅÄÖåäö0-9]/.test(password) },
  ]
}

export function isPasswordStrongEnough(password: string): boolean { // Avgör om lösenordet uppfyller kraven
  return checkPassword(password).every((rule) => rule.met)
}

// API:t tar emot JSON-objekt, inte listor eller enstaka värden.
export function parseJsonObject(raw: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(raw)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Förfrågan måste innehålla ett JSON-objekt.')
  }
  return parsed as Record<string, unknown>
}
