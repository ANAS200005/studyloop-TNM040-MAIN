import { lazy, Suspense, useEffect, useState } from 'react'
import { getDiagramType } from '../lib/diagramSource'

const DiagramBlock = lazy(() => import('./DiagramBlock'))

export function ChatCodeBlock({ language, code, hasDocumentSources = false, streaming = false }: { language: string; code: string; hasDocumentSources?: boolean; streaming?: boolean }) { // Visar kod från AI-svar
  const [copied, setCopied] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [highlighted, setHighlighted] = useState<{ code: string; language: string; html: string } | null>(null)
  const isDiagram = language.toLowerCase() === 'mermaid' || ((!language || language === 'diagram') && Boolean(getDiagramType(code)))

  useEffect(() => {
    if (streaming || isDiagram || !language) return
    let cancelled = false
    void import('../lib/highlightCode').then(({ highlightCode }) => {
      const html = highlightCode(code, language.toLowerCase())
      if (!cancelled && html) setHighlighted({ code, language, html })
    }).catch(() => undefined)
    return () => { cancelled = true }
  }, [code, language, isDiagram,streaming])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch { setCopied(false) }
  }

  if (isDiagram && streaming) return <div className="ai-diagram-loading" role="status">Skriver diagrammet…</div>
  if (isDiagram) return <Suspense fallback={<div className="ai-diagram-loading" role="status">Förbereder diagram…</div>}><DiagramBlock code={code} hasDocumentSources={hasDocumentSources} /></Suspense>
  const html = !streaming && highlighted?.code === code && highlighted.language === language ? highlighted.html : null
  return <div className={`ai-code-block${expanded ? ' expanded' : ''}`}>
    <div className="ai-code-toolbar"><span>{language || 'Kod'}</span><div>
      {code.split('\n').length > 12 && <button type="button" onClick={() => setExpanded((value) => !value)}>{expanded ? 'Fäll ihop' : 'Visa hela koden'}</button>}
      <button type="button" disabled={streaming} onClick={() => void copy()} aria-label={language==='prompt'?'Kopiera prompt':'Kopiera kod'}>{copied ? 'Kopierad' : language==='prompt'?'Kopiera prompt':'Kopiera kod'}</button>
    </div></div>
    <pre>{html ? <code dangerouslySetInnerHTML={{ __html: html }} /> : <code>{code}</code>}</pre>
  </div>
}
