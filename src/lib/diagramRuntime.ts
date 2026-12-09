import mermaid from 'mermaid' // Laddar och kör Mermaid
import DOMPurify from 'dompurify'
import { prepareDiagramSource } from './diagramSource'
import { chartOriginLabel, getChartInfo } from './chartInfo'

mermaid.initialize({
  startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true,
  maxTextSize: 16_000, maxEdges: 150, htmlLabels: false,
  // Använd den lättare layoutmotorn; ELK behövs inte för diagrammen vi tillåter.
  layout: 'dagre',
  theme: 'base', fontFamily: 'Arial, sans-serif',
  themeVariables: {
    primaryColor: '#dcefe5', primaryTextColor: '#17251f', primaryBorderColor: '#176b4c',
    secondaryColor: '#edf4fa', tertiaryColor: '#f7f8f4', lineColor: '#536b5d',
    fontFamily: 'Arial, sans-serif', fontSize: '16px',
    xyChart: {
      backgroundColor: '#ffffff', titleColor: '#17251f', legendTextColor: '#17251f', dataLabelColor: '#17251f',
      xAxisLabelColor: '#334155', xAxisTitleColor: '#17251f', xAxisTickColor: '#536b5d', xAxisLineColor: '#536b5d',
      yAxisLabelColor: '#334155', yAxisTitleColor: '#17251f', yAxisTickColor: '#536b5d', yAxisLineColor: '#536b5d',
      plotColorPalette: '#176b4c,#1d4ed8,#b45309,#7e22ce,#b91c1c',
    },
  },
  flowchart: { htmlLabels: false, useMaxWidth: true, curve: 'basis' },
  xyChart: { width: 800, height: 460, showLegend: true, legendFontSize: 14, titleFontSize: 20, xAxis: { labelFontSize: 14 }, yAxis: { labelFontSize: 14 } },
})

export function sanitizeDiagramSvg(svg: string, captions: string[] = []): string {
  const safe = DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['foreignObject', 'script', 'a', 'image', 'use'],
    FORBID_ATTR: ['href', 'xlink:href', 'src'],
  })
  const document = new DOMParser().parseFromString(safe, 'image/svg+xml')
  const root = document.documentElement
  if (root.localName !== 'svg' || document.querySelector('parsererror')) throw new Error('Diagrammet kunde inte visas.')
  root.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  root.setAttribute('role', 'img')
  if (!root.getAttribute('aria-label') && !root.getAttribute('aria-labelledby')) root.setAttribute('aria-label', 'Studiediagram')
  root.querySelectorAll('[class*="line-plot-"] path').forEach((path) => { path.setAttribute('stroke-width', '3'); path.setAttribute('stroke-linejoin', 'round'); path.setAttribute('stroke-linecap', 'round') })
  const bounds = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  if (captions.length && bounds.length === 4 && bounds.every(Number.isFinite) && bounds[2] > 0 && bounds[3] > 0) {
    const [x, y, width, height] = bounds
    const maxChars = Math.max(24, Math.floor((width - 24) / 7))
    const lines: string[] = []
    for (const caption of captions) {
      let line = ''
      for (const word of caption.split(/\s+/)) {
        if (line && line.length + word.length + 1 > maxChars) { lines.push(line); line = '' }
        line += (line ? ' ' : '') + word
      }
      if (line) lines.push(line)
    }
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text')
    text.setAttribute('id', `${root.id || 'diagram'}-source-note`)
    text.setAttribute('x', String(x + 12)); text.setAttribute('y', String(y + height + 18))
    text.setAttribute('fill', '#334155'); text.setAttribute('font-size', '13'); text.setAttribute('font-family', 'Arial, sans-serif')
    lines.forEach((line, index) => {
      const span = document.createElementNS('http://www.w3.org/2000/svg', 'tspan')
      span.setAttribute('x', String(x + 12)); span.setAttribute('dy', index ? '18' : '0'); span.textContent = line; text.append(span)
    })
    root.append(text)
    root.setAttribute('viewBox', `${x} ${y} ${width} ${height + 18 * lines.length + 18}`)
    root.setAttribute('aria-describedby', [root.getAttribute('aria-describedby'), text.id].filter(Boolean).join(' '))
  }
  return new XMLSerializer().serializeToString(root)
}

let rendering: Promise<unknown> = Promise.resolve()

export function renderDiagram(id: string, source: string, options: { hasDocumentSources?: boolean } = {}): Promise<string> {
  const code = prepareDiagramSource(source)
  const task = rendering.catch(() => undefined).then(async () => {
    const container = document.createElement('div')
    container.setAttribute('aria-hidden', 'true')
    Object.assign(container.style, { position: 'fixed', left: '-20000px', top: '0', width: '1200px', pointerEvents: 'none' })
    document.body.append(container)
    try {
      const result = await mermaid.render(id, code, container)
      const chart = getChartInfo(code)
      const captions = chart ? [chartOriginLabel(chart.origin, options.hasDocumentSources === true), ...chart.notes] : []
      return sanitizeDiagramSvg(result.svg, captions)
    } finally {
      container.remove()
    }
  })
  rendering = task
  return task
}
