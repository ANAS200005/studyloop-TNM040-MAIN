export type ChartOrigin = 'document' | 'user' | 'example' | 'computed' | 'unknown'
export type ChartSeries = { name: string; kind: 'line' | 'bar' | 'pie'; values: number[] }
export type ChartInfo = {
  origin: ChartOrigin
  typeLabel: string
  categories: string[]
  series: ChartSeries[]
  notes: string[]
  valueLabel?: string
}

const numberPattern = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?'
const decodeLabel = (value: string) => { try { return JSON.parse(`"${value}"`) as string } catch { return value } }

export function getChartInfo(code: string): ChartInfo | null { // Bearbetar information för diagram
  const text = code.replace(/\r\n?/g, '\n')
  const type = text.split('\n').find((line) => line.trim() && !line.trim().startsWith('%%'))?.trim().split(/\s/)[0]
  if (type !== 'xychart' && type !== 'xychart-beta' && type !== 'pie') return null
  const declared = text.match(/^\s*%%\s*studyloop-data:\s*(document|user|example|computed)\s*$/im)?.[1]?.toLowerCase()
  const origin: ChartOrigin = declared === 'document' || declared === 'user' || declared === 'example' || declared === 'computed' ? declared : 'unknown'
  const series: ChartSeries[] = []
  let categories: string[] = []
  const notes: string[] = []
  const axisLabel = text.match(/^\s*y-axis\s+(?:"((?:\\.|[^"\\])*)"|([\p{L}_][^\s]*))/imu)
  const valueLabel = axisLabel ? decodeLabel(axisLabel[1] ?? axisLabel[2]) : undefined
  if (type === 'pie') {
    const entries = [...text.matchAll(new RegExp(`^\\s*"((?:\\\\.|[^"\\\\])*)"\\s*:\\s*(${numberPattern})\\s*$`, 'gm'))]
    categories = entries.map((entry) => decodeLabel(entry[1]))
    if (entries.length) series.push({ name: 'Värde', kind: 'pie', values: entries.map((entry) => Number(entry[2])) })
  } else {
    const categoryText = text.match(/^\s*x-axis(?:\s+(?:"(?:\\.|[^"\\])*"|[^\s[\]]+))?\s*\[([^\]]*)\]/im)?.[1]
    if (categoryText) categories = [...categoryText.matchAll(/(?:^|,)\s*(?:"((?:\\.|[^"\\])*)"|([^,]*))\s*/g)].map((match) => match[1] === undefined ? match[2].trim() : decodeLabel(match[1]))
    for (const match of text.matchAll(/^\s*(line|bar)(?:\s+"((?:\\.|[^"\\])*)")?\s*\[([^\]]+)\]\s*(?:%%.*)?$/gm)) {
      const values = match[3].split(',').map((value) => value.trim())
      if (!values.every((value) => new RegExp(`^${numberPattern}$`).test(value) && Number.isFinite(Number(value)))) continue
      const kind = match[1] as 'line' | 'bar'
      series.push({ kind, name: match[2] ? decodeLabel(match[2]) : `${kind === 'line' ? 'Linje' : 'Staplar'} ${series.length + 1}`, values: values.map(Number) })
    }
    const range = text.match(new RegExp(`^\\s*y-axis(?:\\s+"(?:\\\\.|[^"\\\\])*"|\\s+[\\p{L}_][^\\s]*)?\\s+(${numberPattern})\\s*-->\\s*(${numberPattern})`, 'imu'))
    if (range && Number(range[1]) !== 0) notes.push(series.some((item) => item.kind === 'bar')
      ? `Stapelskalan börjar vid ${range[1]}, inte noll. Det kan förstärka skillnaderna visuellt.`
      : `Y-axeln börjar vid ${range[1]}. Skalan är avkortad.`)
    else if (!range && series.some((item) => item.kind === 'bar')) notes.push('Stapelskalan väljs automatiskt. Kontrollera nollpunkten när du jämför storlekar.')
    if (series.some((item, index) => series.some((other, otherIndex) => otherIndex > index && item.kind !== other.kind && JSON.stringify(item.values) === JSON.stringify(other.values)))) {
      notes.push('Samma värden visas som både linje och staplar. För en tidsserie räcker vanligtvis en linje.')
    }
    const pointCount = Math.max(0, ...series.map((item) => item.values.length))
    if (categories.length && series.some((item) => item.values.length !== categories.length)) notes.push('Antalet kategorier och värden skiljer sig. Kontrollera underlaget.')
    if (!categories.length) categories = Array.from({ length: pointCount }, (_, index) => `Punkt ${index + 1}`)
  }
  if (!series.length) notes.push('Värdena kunde inte läsas till datatabellen.')
  const kinds = new Set(series.map((item) => item.kind))
  return { origin, categories, series, notes, valueLabel, typeLabel: type === 'pie' ? 'Cirkeldiagram' : kinds.size > 1 ? 'Kombinationsdiagram' : kinds.has('bar') ? 'Stapeldiagram' : 'Linjediagram' }
}

export function chartOriginLabel(origin: ChartOrigin, hasDocumentSources: boolean) {
  if (origin === 'document' && hasDocumentSources) return 'Datakälla: kursmaterial. Se källhänvisningarna i svaret.'
  if (origin === 'user') return 'Datakälla: studentens angivna värden.'
  if (origin === 'example') return 'Fiktiva exempelvärden – visar inte verifierade verkliga mätningar.'
  if (origin === 'computed') return 'Beräknade värden från en formel eller modell. Kontrollera antagandena i svaret.'
  return 'Datakälla saknas – värdena är inte verifierade.'
}

/** Switch presentation only when every plot contains the same values; never discard distinct data. */
export function changeChartType(code: string, kind: 'line' | 'bar'): string | null {
  const info = getChartInfo(code)
  if (!info?.series.length || info.series.some((series) => series.kind === 'pie' || JSON.stringify(series.values) !== JSON.stringify(info.series[0].values))) return null
  const pattern = /^[ \t]*(line|bar)(?:[ \t]+"((?:\\.|[^"\\])*)")?[ \t]*\[[^\]]+\][ \t]*(?:%%[^\n]*)?$/gm
  const matches = [...code.matchAll(pattern)]
  if (matches.length !== info.series.length) return null
  if (matches.length > 1 && new Set(matches.map((match) => match[2] === undefined ? null : decodeLabel(match[2]))).size > 1) return null
  const chosen = matches.find((match) => match[1] === kind) ?? matches[0]
  const replacement = chosen[0].replace(/^([ \t]*)(?:line|bar)/, `$1${kind}`)
  let inserted = false
  return code.replace(pattern, () => { if (inserted) return ''; inserted = true; return replacement })
}
