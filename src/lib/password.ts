// Visar lösenordskraven direkt i gränssnittet. Servern gör alltid en egen kontroll.

export interface PasswordCheck {
  id: string
  label: string
  met: boolean
}

export function checkPassword(password: string): PasswordCheck[] { // Kontrollerar lösenordets krav
  return [
    { id: 'length', label: 'Minst 12 tecken', met: password.length >= 12 },
    { id: 'upper', label: 'En stor bokstav', met: /[A-ZÅÄÖ]/.test(password) },
    { id: 'lower', label: 'En liten bokstav', met: /[a-zåäö]/.test(password) },
    { id: 'digit', label: 'En siffra', met: /[0-9]/.test(password) },
    { id: 'special', label: 'Ett specialtecken', met: /[^A-Za-zÅÄÖåäö0-9]/.test(password) },
  ]
}
