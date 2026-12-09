import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react' // Visar diagram från AI-svar
import { Modal } from './Modal'
import { getDiagramType } from '../lib/diagramSource'
import { downloadDiagram } from '../lib/diagramExport'
import { changeChartType, chartOriginLabel, getChartInfo } from '../lib/chartInfo'
import { diagramScale, readDiagramSize } from '../lib/diagramLayout'

export default function DiagramBlock({ code, hasDocumentSources = false }: { code: string; hasDocumentSources?: boolean }) {
  const id = `studyloop-diagram-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const [rendered, setRendered] = useState<{ code: string; svg: string; hasDocumentSources: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [showCode, setShowCode] = useState(false)
  const [copied, setCopied] = useState(false)
  const [chartView, setChartView] = useState<'original' | 'line' | 'bar'>('original')
  const [zoom, setZoom] = useState(100)
  const [zoomMode, setZoomMode] = useState<'fit' | 'readable' | 'manual'>('readable')
  const [available, setAvailable] = useState({ width: 800, height: 500 })
  const [showValues, setShowValues] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const zoomAnchor = useRef<{ left: number; top: number; scale: number } | null>(null)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const displayCode = useMemo(() => chartView === 'original' ? code : changeChartType(code, chartView) ?? code, [code, chartView])
  const canSwitchType = useMemo(() => changeChartType(code, 'line') !== null, [code])
  const svg = rendered?.code === displayCode && rendered.hasDocumentSources === hasDocumentSources ? rendered.svg : null
  const chart = useMemo(() => getChartInfo(displayCode), [displayCode])
  const title = chart?.typeLabel ?? getDiagramType(code) ?? 'Diagram'
  const size = useMemo(() => svg ? readDiagramSize(svg) : { width: 800, height: 500 }, [svg])
  const scale = diagramScale(size, available, zoomMode, zoom)
  const zoomPercent = Math.round(scale * 100)
  const originLabel = chart ? chartOriginLabel(chart.origin, hasDocumentSources) : ''

  useEffect(() => setChartView('original'), [code])

  useEffect(() => {
    let cancelled = false
    setError(null)
    setExportError('')
    setZoom(100)
    setZoomMode('readable')
    setShowValues(false)
    void import('../lib/diagramRuntime').then(({ renderDiagram }) => renderDiagram(id, displayCode, { hasDocumentSources })).then((result) => {
      if (!cancelled) setRendered({ code: displayCode, svg: result, hasDocumentSources })
    }).catch((problem) => {
      if (!cancelled) setError(problem instanceof Error && !/parse error|syntax error/i.test(problem.message)
        ? problem.message : 'Diagramkoden kunde inte tolkas. Be AI:n att rätta diagrammet; koden finns nedan.')
    })
    return () => { cancelled = true }
  }, [displayCode, id, hasDocumentSources])

  useEffect(() => {
    const element = viewport.current
    if (!expanded || !svg || !element) return
    const measure = () => {
      const styles = getComputedStyle(element)
      const width = element.clientWidth - (Number.parseFloat(styles.paddingLeft) || 0) - (Number.parseFloat(styles.paddingRight) || 0)
      const height = element.clientHeight - (Number.parseFloat(styles.paddingTop) || 0) - (Number.parseFloat(styles.paddingBottom) || 0)
      if (width > 0 && height > 0) setAvailable({ width, height })
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(element)
    window.addEventListener('resize', measure)
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure) }
  }, [expanded, svg])

  useLayoutEffect(() => {
    const anchor = zoomAnchor.current
    const element = viewport.current
    if (!anchor || !element) return
    element.scrollLeft = Math.max(0, (anchor.left + element.clientWidth / 2) * scale / anchor.scale - element.clientWidth / 2)
    element.scrollTop = Math.max(0, (anchor.top + element.clientHeight / 2) * scale / anchor.scale - element.clientHeight / 2)
    zoomAnchor.current = null
  }, [scale])

  const adjustZoom = (delta: number) => {
    if (viewport.current) zoomAnchor.current = { left: viewport.current.scrollLeft, top: viewport.current.scrollTop, scale }
    setZoom(Math.max(25, Math.min(400, zoomPercent + delta)))
    setZoomMode('manual')
  }
  const chooseZoomMode = (mode: 'fit' | 'readable') => {
    zoomAnchor.current = null
    setZoomMode(mode)
    if (viewport.current) { viewport.current.scrollLeft = 0; viewport.current.scrollTop = 0 }
  }

  const save = async (format: 'svg' | 'png') => {
    if (!svg || exporting) return
    setExporting(true); setExportError('')
    try { await downloadDiagram(svg, format) }
    catch (problem) { setExportError(problem instanceof Error ? problem.message : 'Diagrammet kunde inte sparas.') }
    finally { setExporting(false) }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(displayCode); setCopied(true); window.setTimeout(() => setCopied(false), 1600) }
    catch { setExportError('Koden kunde inte kopieras. Markera och kopiera den manuellt.') }
  }
  const controls = <div className="ai-diagram-export">
    <button type="button" onClick={() => void save('svg')} disabled={!svg || exporting} aria-label="Ladda ned diagram som SVG">SVG</button>
    <button type="button" onClick={() => void save('png')} disabled={!svg || exporting} aria-label="Ladda ned diagram som PNG">PNG</button>
  </div>
  const valueButton = chart?.series.length ? <button type="button" onClick={() => setShowValues((value) => !value)} aria-expanded={showValues}>{showValues ? 'Dölj värden' : 'Visa värden'}</button> : null
  const typePicker = canSwitchType && <select className="ai-chart-type" aria-label="Diagramtyp" value={chartView} onChange={(event) => setChartView(event.target.value as 'original' | 'line' | 'bar')}><option value="original">Originalvisning</option><option value="line">Enbart linje</option><option value="bar">Enbart staplar</option></select>
  const provenance = chart && <div className={`ai-chart-origin ${chart.origin === 'document' && !hasDocumentSources ? 'unknown' : chart.origin}`} role="note"><strong>{originLabel}</strong>{chart.notes.length > 0 && <ul>{chart.notes.map((note) => <li key={note}>{note}</li>)}</ul>}</div>
  const pointCount = chart ? Math.max(chart.categories.length, ...chart.series.map((series) => series.values.length)) : 0
  const valuesTable = chart && showValues && <div className="ai-chart-values"><strong>Diagramvärden</strong>{chart.valueLabel && <p>Y-axel: {chart.valueLabel}</p>}{pointCount > 200 && <p>Tabellen visar de första 200 av {pointCount} punkterna.</p>}<div className="ai-answer-table-wrap"><table><thead><tr><th scope="col">Kategori</th>{chart.series.map((series, index) => <th scope="col" key={index}>{series.name}</th>)}</tr></thead><tbody>{Array.from({ length: Math.min(200, pointCount) }, (_, index) => <tr key={index}><th scope="row">{chart.categories[index] ?? `Punkt ${index + 1}`}</th>{chart.series.map((series, seriesIndex) => <td key={seriesIndex}>{series.values[index] === undefined ? '—' : String(series.values[index])}</td>)}</tr>)}</tbody></table></div></div>

  return <figure className="ai-diagram-block" aria-label={title}>
    <figcaption className="ai-diagram-toolbar"><strong>{title}</strong><div>
      <button type="button" onClick={() => { chooseZoomMode('readable'); setExpanded(true) }} disabled={!svg}>Förstora</button>
      {controls}
      {valueButton}
      {typePicker}
      <button type="button" onClick={() => setShowCode((value) => !value)} aria-expanded={showCode}>{showCode ? 'Dölj kod' : 'Visa kod'}</button>
    </div></figcaption>
    {provenance}
    {error ? <p className="ai-diagram-error" role="alert">{error}</p>
      : !svg ? <p className="ai-diagram-loading" role="status">Ritar diagram…</p>
        : !expanded && <div className="ai-diagram-viewport"><div className="ai-diagram-svg" dangerouslySetInnerHTML={{ __html: svg }} /></div>}
    {exportError && <p className="ai-diagram-error" role="alert">{exportError}</p>}
    {!expanded && valuesTable}
    {(showCode || error) && <div className="ai-code-block"><div className="ai-code-toolbar"><span>Mermaid</span><button type="button" onClick={() => void copy()}>{copied ? 'Kopierad' : 'Kopiera kod'}</button></div><pre><code>{displayCode}</code></pre></div>}
    {expanded && svg && <Modal title={title} subtitle="Läsbar storlek ger tydlig text. Anpassa till fönstret för att se hela diagrammet." className="ai-diagram-modal" onClose={() => setExpanded(false)}>
      <div className="ai-diagram-zoom"><div>
        <button type="button" onClick={() => adjustZoom(-25)} disabled={zoomPercent <= 25} aria-label="Zooma ut">−</button>
        <span aria-live="polite">{zoomPercent}%</span>
        <button type="button" onClick={() => adjustZoom(25)} disabled={zoomPercent >= 400} aria-label="Zooma in">+</button>
        <button type="button" onClick={() => chooseZoomMode('fit')} aria-pressed={zoomMode === 'fit'}>Anpassa till fönstret</button>
        <button type="button" onClick={() => chooseZoomMode('readable')} aria-pressed={zoomMode === 'readable'}>Läsbar storlek</button>
      </div><div>{typePicker}{valueButton}{controls}</div></div>
      {provenance}
      {exportError && <p role="alert" className="ai-diagram-error">{exportError}</p>}
      <div ref={viewport} className="ai-diagram-viewport expanded" tabIndex={0} aria-label="Diagramyta, skrolla för att se detaljer"><div className="ai-diagram-svg" style={{ width: `${size.width * scale}px`, height: `${size.height * scale}px` }} dangerouslySetInnerHTML={{ __html: svg }} /></div>
      {valuesTable}
    </Modal>}
  </figure>
}
