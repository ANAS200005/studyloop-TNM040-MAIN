export type DiagramSize = { width: number; height: number }

export function readDiagramSize(svg: string): DiagramSize { // Styr diagrammets layout
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
  const parts = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  return parts.length === 4 && parts[2] > 0 && parts[3] > 0 && parts.every(Number.isFinite)
    ? { width: parts[2], height: parts[3] } : { width: 800, height: 500 }
}

export function diagramScale(size: DiagramSize, available: DiagramSize, mode: 'fit' | 'readable' | 'manual', manualPercent: number) {
  const fit = Math.min(2, Math.max(1, available.width) / size.width, Math.max(1, available.height) / size.height)
  if (mode === 'fit') return fit
  if (mode === 'readable') return Math.max(1, Math.min(1.25, fit))
  return Math.max(0.25, Math.min(4, manualPercent / 100))
}
