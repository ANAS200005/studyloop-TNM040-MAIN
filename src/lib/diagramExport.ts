function download(blob: Blob, name: string) { // Export av diagram
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function prepareSvgExport(svg: string) {
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const root = parsed.documentElement
  if (root.localName !== 'svg' || parsed.querySelector('parsererror')) throw new Error('Diagrammet kunde inte exporteras.')
  const viewBox = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  const width = viewBox.length === 4 && viewBox[2] > 0 && Number.isFinite(viewBox[2]) ? viewBox[2] : 1000
  const height = viewBox.length === 4 && viewBox[3] > 0 && Number.isFinite(viewBox[3]) ? viewBox[3] : 700
  root.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  root.setAttribute('width', String(width))
  root.setAttribute('height', String(height))
  root.removeAttribute('style')
  return { svg: new XMLSerializer().serializeToString(root), width, height }
}

export async function downloadDiagram(svg: string, format: 'svg' | 'png') {
  const prepared = prepareSvgExport(svg)
  const blob = new Blob([prepared.svg], { type: 'image/svg+xml;charset=utf-8' })
  if (format === 'svg') { download(blob, 'studyloop-diagram.svg'); return }
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('PNG-exporten misslyckades. Prova att spara som SVG.'))
      image.src = url
    })
    const scale = Math.min(2, 4096 / prepared.width, 4096 / prepared.height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.ceil(prepared.width * scale))
    canvas.height = Math.max(1, Math.ceil(prepared.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Webbläsaren kunde inte skapa PNG-bilden. Prova SVG.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error('PNG-exporten misslyckades.')), 'image/png'))
    download(png, 'studyloop-diagram.png')
  } finally { URL.revokeObjectURL(url) }
}
