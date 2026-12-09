import hljs from 'highlight.js/lib/core' // Syntaxmarkering av kod
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import sql from 'highlight.js/lib/languages/sql'
import java from 'highlight.js/lib/languages/java'
import cpp from 'highlight.js/lib/languages/cpp'
import css from 'highlight.js/lib/languages/css'
import json from 'highlight.js/lib/languages/json'
import bash from 'highlight.js/lib/languages/bash'
import xml from 'highlight.js/lib/languages/xml'
import 'highlight.js/styles/github-dark.css'

for (const [name, grammar] of Object.entries({ javascript, typescript, python, sql, java, cpp, css, json, bash, xml })) hljs.registerLanguage(name, grammar)

export function highlightCode(code: string, language: string): string | null {
  if (code.length > 40_000 || !language || !hljs.getLanguage(language)) return null
  return hljs.highlight(code, { language, ignoreIllegals: true }).value
}
