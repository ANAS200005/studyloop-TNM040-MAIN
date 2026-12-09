// Convenience runner for local development: starts the API server and the
// Vite dev server together, in one terminal, and tears both down cleanly on
// Ctrl+C. Pure Node child_process — no extra dependency — so it behaves the
// same on macOS, Linux, and Windows.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')

const isWindows = process.platform === 'win32'
const npmCmd = isWindows ? 'npm.cmd' : 'npm'

function run(name, args, color) {
  // Windows .cmd files must be launched through cmd.exe. Invoking npm.cmd
  // directly with shell:false fails with EINVAL on Windows.
  const child = isWindows
    ? spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `${npmCmd} ${args.join(' ')}`], { stdio: 'pipe' })
    : spawn(npmCmd, args, { stdio: 'pipe' })
  const prefix = `\x1b[${color}m[${name}]\x1b[0m `
  const pipe = (stream, out) => stream.on('data', (chunk) => {
    for (const line of chunk.toString().split('\n')) if (line.trim()) out.write(prefix + line + '\n')
  })
  pipe(child.stdout, process.stdout)
  pipe(child.stderr, process.stderr)
  return child
}

const server = run('server', ['run', 'server'], '32')
const web = run('web', ['run', 'dev'], '36')
const worker = process.env.RAG_WORKER_MODE === 'external' ? run('worker',['run','worker'],'35') : null

let shuttingDown = false
function shutdown() {
  if (shuttingDown) return
  shuttingDown = true
  server.kill()
  web.kill()
  worker?.kill()
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
server.on('exit', (code) => { if (!shuttingDown) { console.error(`[server] exited unexpectedly (code ${code})`); shutdown(); process.exit(code ?? 1) } })
web.on('exit', (code) => { if (!shuttingDown) { console.error(`[web] exited unexpectedly (code ${code})`); shutdown(); process.exit(code ?? 1) } })
worker?.on('exit',(code)=>{if(!shuttingDown){console.error(`[worker] exited unexpectedly (code ${code})`);shutdown();process.exit(code??1)}})
