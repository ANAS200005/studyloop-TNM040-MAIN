const diagramTypes: Record<string, string> = {
  flowchart: 'Flödesschema', graph: 'Flödesschema', classDiagram: 'Klassdiagram',
  sequenceDiagram: 'Sekvensdiagram', 'stateDiagram-v2': 'Tillståndsdiagram', stateDiagram: 'Tillståndsdiagram',
  erDiagram: 'Databasdiagram', mindmap: 'Mindmap', timeline: 'Tidslinje', gantt: 'Tidsplan',
  pie: 'Cirkeldiagram', 'xychart-beta': 'Dataillustration', xychart: 'Dataillustration',
  'usecase-beta': 'Use case-diagram',
}

export function getDiagramType(source: string) { // Förbereder diagramkod
  const firstLine = source.trim().split('\n').find((line) => line.trim() && !line.trim().startsWith('%%')) ?? ''
  return diagramTypes[firstLine.trim().split(/\s/)[0]] ?? null
}

export function prepareDiagramSource(source: string) {
  let text = source.replace(/\r\n?/g, '\n').trim()
  if (!text || text.length > 16_000) throw new Error('Diagrammet är tomt eller för stort. Be om ett mindre diagram.')
  if (!getDiagramType(text)) throw new Error('Diagramtypen stöds inte. Be om ett flödes-, klass-, sekvens- eller tillståndsdiagram.')
  if (/%%\s*\{|^\s*---|^\s*(?:click|link|style|classDef|linkStyle)\b|<\s*\/?\s*(?:script|iframe|foreignObject|img|a)\b|(?:^|[^\w-])(?:javascript:|data:|https?:\/\/)/im.test(text)) {
    throw new Error('Diagrammet innehåller inställningar eller länkar som inte kan visas. Be om en enkel Mermaid-version utan dessa.')
  }
  // Mermaid mindmap labels do not interpret literal backslash-n as a break.
  // Keep them readable without adding HTML or changing diagram structure.
  // Preserve common TeX commands which happen to start with backslash-n.
  if(getDiagramType(text)==='Mindmap')text=text.split('\n').map(line=>line.trimStart().startsWith('%%')?line:line.replace(/\\+n(?!abla\b|eq\b|otin\b|ot\b|u\b|ewcommand\b|ewline\b)/g,' ')).join('\n')
  return text
}
