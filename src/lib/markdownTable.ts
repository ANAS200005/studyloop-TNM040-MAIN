/** A pipe in inline code or a formula is content, not a column separator. */
export function parseMarkdownTableRow(row: string): string[] { // Läser tabeller ur Markdown
  let text = row.trim()
  if (text.startsWith('|')) text = text.slice(1)
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1)
  const cells: string[] = []
  let cell = ''
  let codeFence = ''
  let mathFence = ''
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === '`' && !mathFence) {
      const fence = text.slice(index).match(/^`+/)![0]
      if (!codeFence) codeFence = fence
      else if (codeFence === fence) codeFence = ''
      cell += fence; index += fence.length - 1; continue
    }
    if (!codeFence && char === '$' && text[index - 1] !== '\\') mathFence = mathFence === '$' ? '' : mathFence || '$'
    if (!codeFence && char === '\\' && text[index + 1] === '(' && !mathFence) mathFence = '\\('
    else if (!codeFence && char === '\\' && text[index + 1] === ')' && mathFence === '\\(') mathFence = ''
    if (char === '\\' && text[index + 1] === '|' && !codeFence && !mathFence) { cell += '|'; index += 1; continue }
    if (char === '|' && !codeFence && !mathFence) { cells.push(cell.trim()); cell = '' }
    else cell += char
  }
  cells.push(cell.trim())
  return cells
}
