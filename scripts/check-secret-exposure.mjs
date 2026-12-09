import { readdir, readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

// Kontrollera kända nyckelformat och privata värden i den aktuella miljön.
const privateValues = Object.entries(process.env)
  .filter(([key, value]) => !key.startsWith('VITE_') && /SECRET|API_KEY|PASSWORD/i.test(key) && value?.length >= 16)
  .map(([, value]) => value)
const secretPattern = /sb_secret_[A-Za-z0-9_-]{24,}|sk-ant-api[A-Za-z0-9_-]{24,}|sk-proj-[A-Za-z0-9_-]{24,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/
const containsSecret = (content) => privateValues.some((value) => content.includes(value)) || secretPattern.test(content)
const violations = new Set()

async function walk(root) {
  const files = []
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) files.push(...await walk(path))
    else if (/\.(js|html|css|map)$/i.test(path)) files.push(path)
  }
  return files
}

// VITE_-variabler kan läsas i webbläsaren och får inte innehålla privata nycklar.
for (const [key, value] of Object.entries(process.env)) {
  if (key.startsWith('VITE_') && value && (/SECRET|PRIVATE_KEY|PASSWORD|SERVICE_ROLE/i.test(key) || containsSecret(value))) {
    violations.add('Miljövariabel: ' + key)
  }
}

for (const path of await walk('dist')) {
  if (containsSecret(await readFile(path, 'utf8'))) violations.add(path)
}

// Läs filnamn med nollavgränsning så att mellanslag och svenska tecken fungerar.
const tracked = spawnSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
if (tracked.status !== 0) throw new Error('Kunde inte läsa versionshanterade filer.')
for (const path of tracked.stdout.split('\0').filter(Boolean)) {
  if (/(^|\/)\.env(?:\..*)?$/.test(path) && !/(^|\/)\.env\.example$/.test(path)) violations.add(path)
  if (/\.(?:ts|tsx|js|mjs|cjs|jsx|json|md|txt|html|css|sql|ya?ml|toml|ini|sh|ps1)$/i.test(path) || /(^|\/)\.env\.example$/.test(path)) {
    if (containsSecret(await readFile(path, 'utf8'))) violations.add(path)
  }
}

if (violations.size) {
  console.error('Möjlig exponering av privata nycklar (värden visas inte):', [...violations])
  process.exitCode = 1
} else {
  console.log('Inga kända privata nyckelformat eller konfigurerade privata värden hittades i granskade filer. Inga privata miljöfiler är versionshanterade.')
}
