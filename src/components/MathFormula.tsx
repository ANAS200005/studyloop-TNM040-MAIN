import { useEffect, useRef, useState } from 'react' // Visar matematik med KaTeX
import katex from 'katex'
import 'katex/dist/katex.min.css'

// Formatera och visa en formel med KaTeX när den dynamiska modulen har laddats.
export function MathFormula({ expression, display }: { expression: string; display: boolean }) { // Renderar matematisk formel
  let html: string
  try {
    html = katex.renderToString(expression.trim(), {
      displayMode: display,
      output: 'htmlAndMathml',
      strict: 'ignore',
      throwOnError: false,
      trust: false,
    })
  } catch {
    return <code className="ai-math-fallback" title="Formeln kunde inte formateras">{expression}</code>
  }

  return <MathMarkup html={html} display={display} />
}

function MathMarkup({ html, display }: { html: string; display: boolean }) {
  const element = useRef<HTMLSpanElement>(null)
  const [overflowing, setOverflowing] = useState(false)
  useEffect(() => {
    const host = element.current
    if (!host) return
    let active = true
    const measure = () => {
      if (active) setOverflowing(host.scrollWidth > host.clientWidth + 2)
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(host)
    if (host.parentElement) observer?.observe(host.parentElement)
    void document.fonts?.ready.then(measure)
    return () => { active = false; observer?.disconnect() }
  }, [html])

  return <>
    <span
      ref={element}
      tabIndex={overflowing ? 0 : undefined}
      role={overflowing ? 'group' : undefined}
      aria-label={overflowing ? 'Formel, skrolla i sidled för att se hela' : undefined}
      className={`${display ? 'ai-math-display' : 'ai-math-inline'}${overflowing ? ' is-overflowing' : ''}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
    {display && overflowing && <small className="ai-math-scroll-hint">Svep i sidled på formeln för att se hela.</small>}
  </>
}
