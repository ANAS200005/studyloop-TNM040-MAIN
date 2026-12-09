import { lazy, Suspense, type ReactNode } from 'react'
import type { RagCitation } from '../lib/rag'
import { ChatCodeBlock } from './ChatCodeBlock'
import { parseMarkdownTableRow } from '../lib/markdownTable'
import { normalizeMathDelimiters } from '../lib/mathDelimiters'

// KaTeX hämtas först när svaret innehåller en formel.
const MathFormula = lazy(() => import('./MathFormula').then(({ MathFormula }) => ({ default: MathFormula })))

function renderInline(text: string, citations: RagCitation[], onCitation: (citation: RagCitation) => void, prefix: string): ReactNode[] {
  const pattern = /`([^`]+)`|(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$\n]+\$)|\[(\d+)\]|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|\*(.+?)\*|_([^_]+)_|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g
  const nodes: ReactNode[] = []
  let cursor = 0
  let match: RegExpExecArray | null
  let index = 0
  while ((match = pattern.exec(text))) {
    if (match.index > cursor) nodes.push(text.slice(cursor, match.index))
    const key = `${prefix}-${index++}`
    if (match[1]) nodes.push(<code className="ai-inline-code" key={key}>{match[1]}</code>)
    else if (match[2]) {
      const token = match[2]
      const display = token.startsWith('$$') || token.startsWith('\\[')
      const expression = display
        ? token.startsWith('$$') ? token.slice(2, -2) : token.slice(2, -2)
        : token.startsWith('\\(') ? token.slice(2, -2) : token.slice(1, -1)
      nodes.push(renderMath(expression, display, key))
    } else if (match[3]) {
      const citation = citations[Number(match[3]) - 1]
      nodes.push(citation
        ? <button type="button" className="ai-inline-citation" key={key} onClick={() => onCitation(citation)} aria-label={`Visa källa ${match[3]}: ${citation.fileName}, sida ${citation.pageNumber}`} title={`${citation.fileName}, s. ${citation.pageNumber}`}>[{match[3]}]</button>
        : match[0])
    } else if (match[4] || match[5]) nodes.push(<strong key={key}>{renderInline(match[4] ?? match[5], citations, onCitation, key)}</strong>)
    else if (match[6]) nodes.push(<del key={key}>{renderInline(match[6], citations, onCitation, key)}</del>)
    else if (match[7] || match[8]) nodes.push(<em key={key}>{renderInline(match[7] ?? match[8], citations, onCitation, key)}</em>)
    else if (match[9] && match[10]) nodes.push(<a key={key} href={match[10]} target="_blank" rel="noreferrer">{match[9]}</a>)
    cursor = pattern.lastIndex
  }
  if (cursor < text.length) nodes.push(text.slice(cursor))
  return nodes
}

function renderMath(expression: string, display: boolean, key: string): ReactNode {
  if (expression.length > 4_000) return <code className="ai-math-fallback" key={key}>{expression}</code>
  return <Suspense key={key} fallback={<code className="ai-math-fallback">{expression}</code>}>
    <MathFormula expression={expression} display={display} />
  </Suspense>
}

function renderInlineWithBreaks(text: string, citations: RagCitation[], onCitation: (citation: RagCitation) => void, prefix: string): ReactNode[] {
  return text.split('\n').flatMap((line, index) => [
    ...(index ? [<br key={`${prefix}-br-${index}`} />] : []),
    ...renderInline(line, citations, onCitation, `${prefix}-${index}`),
  ])
}

export function AssistantMarkdown({ text, citations, onCitation, streaming = false }: { text: string; citations: RagCitation[]; onCitation: (citation: RagCitation) => void; streaming?: boolean }) { // Visar formaterad text från AI
  const lines = normalizeMathDelimiters(text).replace(/\r\n?/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  let blockId = 0
  const displayMathPattern = /^\s{0,3}(\$\$|\\\[|\\begin\{(equation\*?|align\*?|gather\*?)\})(.*)$/
  const isBlockStart = (line: string) => displayMathPattern.test(line) || /^\s{0,3}(?:#{1,6}\s|```|~~~|[-*+]\s+|\d+[.)]\s+|>\s?|\|.*\|\s*$|---+\s*$)/.test(line)

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i += 1; continue }
    const key = `answer-${blockId++}`
    const fence = line.match(/^\s{0,3}(```+|~~~+)\s*([\w.+-]*)\s*$/)
    if (fence) {
      const codeLines: string[] = []
      const marker = fence[1][0]
      const markerLength = fence[1].length
      i += 1
      while (i < lines.length && !new RegExp(`^\\s{0,3}${marker}{${markerLength},}\\s*$`).test(lines[i])) codeLines.push(lines[i++])
      if (i < lines.length) i += 1
      blocks.push(<ChatCodeBlock key={key} language={fence[2]} code={codeLines.join('\n')} hasDocumentSources={citations.length > 0} streaming={streaming} />)
      continue
    }
    const displayMathStart = line.match(displayMathPattern)
    if (displayMathStart) {
      const startLine = i
      const opener = displayMathStart[1]
      const closer = opener === '$$' ? '$$' : opener === '\\[' ? '\\]' : `\\end{${displayMathStart[2]}}`
      let expression = displayMathStart[3]
      let trailing = ''
      const sameLineClose = expression.indexOf(closer)
      if (sameLineClose >= 0) {
        trailing = expression.slice(sameLineClose + closer.length).trim()
        expression = expression.slice(0, sameLineClose)
        i += 1
      } else {
        const contentLines = expression.trim() ? [expression] : []
        let foundClose = false
        i += 1
        while (i < lines.length) {
          const closeAt = lines[i].indexOf(closer)
          if (closeAt >= 0) {
            contentLines.push(lines[i].slice(0, closeAt))
            trailing = lines[i].slice(closeAt + closer.length).trim()
            foundClose = true
            i += 1
            break
          }
          contentLines.push(lines[i])
          i += 1
        }
        expression = contentLines.join('\n')
        if (!foundClose) {
          i = startLine + 1
          blocks.push(<p key={key}>{renderInline(line, citations, onCitation, key)}</p>)
          continue
        }
      }
      blocks.push(renderMath(expression, true, key))
      if (trailing) blocks.push(<p key={`${key}-tail`}>{renderInline(trailing, citations, onCitation, `${key}-tail`)}</p>)
      continue
    }
    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/)
    if (heading) {
      const level = Math.min(heading[1].length, 4)
      const content = renderInline(heading[2], citations, onCitation, key)
      if (level === 1) blocks.push(<h2 key={key}>{content}</h2>)
      else if (level === 2) blocks.push(<h3 key={key}>{content}</h3>)
      else blocks.push(<h4 key={key}>{content}</h4>)
      i += 1
      continue
    }
    if (/^\s{0,3}---+\s*$/.test(line)) { blocks.push(<hr key={key} />); i += 1; continue }
    const listMatch = line.match(/^\s{0,3}([-*+]|\d+[.)])\s+(.+)$/)
    if (listMatch) {
      const ordered = /^\d/.test(listMatch[1])
      const items: string[] = []
      while (i < lines.length) {
        const item = lines[i].match(/^\s{0,3}([-*+]|\d+[.)])\s+(.+)$/)
        if (!item || /^\d/.test(item[1]) !== ordered) break
        items.push(item[2])
        i += 1
      }
      const listItems = items.map((item, itemIndex) => <li key={`${key}-${itemIndex}`}>{renderInlineWithBreaks(item, citations, onCitation, `${key}-${itemIndex}`)}</li>)
      blocks.push(ordered ? <ol key={key} start={Number.parseInt(listMatch[1], 10)}>{listItems}</ol> : <ul key={key}>{listItems}</ul>)
      continue
    }
    if (/^\s{0,3}>\s?/.test(line)) {
      const quoteLines: string[] = []
      while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i])) quoteLines.push(lines[i++].replace(/^\s{0,3}>\s?/, ''))
      blocks.push(<blockquote key={key}>{renderInlineWithBreaks(quoteLines.join('\n'), citations, onCitation, key)}</blockquote>)
      continue
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) {
      const parseRow = parseMarkdownTableRow
      const headers = parseRow(lines[i])
      i += 2
      const rows: string[][] = []
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(parseRow(lines[i++]))
      blocks.push(<div className="ai-answer-table-wrap" key={key}><table><thead><tr>{headers.map((cell, cellIndex) => <th key={cellIndex}>{renderInline(cell, citations, onCitation, `${key}-h${cellIndex}`)}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>{headers.map((_, cellIndex) => <td key={cellIndex}>{renderInline(row[cellIndex] ?? '', citations, onCitation, `${key}-${rowIndex}-${cellIndex}`)}</td>)}</tr>)}</tbody></table></div>)
      continue
    }
    const paragraph: string[] = [line]
    i += 1
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) paragraph.push(lines[i++])
    blocks.push(<p key={key}>{renderInlineWithBreaks(paragraph.join('\n'), citations, onCitation, key)}</p>)
  }

  return <div className="ai-answer">{blocks}</div>
}

