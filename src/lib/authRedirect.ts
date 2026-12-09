/** Canonical same-origin redirect, including the root slash required by preview allowlists. */
export function authRedirectUrl(origin: string, path = '/'): string { // Kontrollerar inloggningens omdirigering
  const base = new URL(origin)
  const target = new URL(path,base)
  if(target.origin!==base.origin)throw new Error('Inloggningen måste återvända till StudyLoop.')
  return target.href
}
