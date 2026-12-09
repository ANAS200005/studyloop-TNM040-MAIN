/** Keep code and maths byte-for-byte intact while cleaning citation markers in prose. */
export function mapAnswerProse(answer: string, transform: (prose: string) => string): string { // Bearbetar svarstext utan kodblock
  const inlineProtected = /(`+)[^\n]*?\1|\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^$\n]+\$/g
  const transformChunk = (chunk: string) => {
    let result = ''
    let position = 0
    for (const match of chunk.matchAll(inlineProtected)) {
      result += transform(chunk.slice(position, match.index)) + match[0]
      position = match.index + match[0].length
    }
    return result + transform(chunk.slice(position))
  }
  let output = ''
  let prose = ''
  let fence: { marker: string; length: number } | null = null
  for (const line of answer.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    if (fence) {
      output += line
      if (new RegExp(`^ {0,3}${fence.marker}{${fence.length},}[ \\t]*(?:\\n)?$`).test(line)) fence = null
    } else {
      const opening = line.match(/^ {0,3}(`{3,}|~{3,})/)
      if (opening) {
        output += transformChunk(prose) + line
        prose = ''
        fence = { marker: opening[1][0], length: opening[1].length }
      } else prose += line
    }
  }
  return output + transformChunk(prose)
}

/** Labels follow validated references, never the model's unverified source claim. */
export function labelAnswerProvenance(answer: string, cited: boolean, social = false): string { // Märker svarets källunderlag
  const heading = /^\s*(?:#{1,6}\s*)?(?:\*\*)?(Från ditt kursmaterial|Allmän kunskap|Kompletterande kunskap)(?:\*\*)?\s*:?\s*$/gim
  let claimsMaterial = false
  mapAnswerProse(answer, (prose) => {
    if (/från ditt kursmaterial|enligt (?:din |ditt )?(?:pdf|kursmaterial)/i.test(prose)) claimsMaterial = true
    return prose
  })
  if (!cited && claimsMaterial) {
    const body = mapAnswerProse(answer, (prose) => prose.replace(heading, '')).trim()
    return '**Källhänvisning saknas**\n\nJag kunde inte koppla svaret till en verifierad källa. Kontrollera uppgifterna i originalfilen.\n\n' + body
  }
  if (cited && claimsMaterial) return answer.replace(/^\s*(?:#{1,6}\s*)?(?:\*\*)?Allmän kunskap(?:\*\*)?\s*\n+/i, '').trim()
  if (!cited && !social && !/^\s*(?:#{1,6}\s*)?(?:\*\*)?Allmän kunskap/i.test(answer)) return '**Allmän kunskap**\n\n' + answer
  return answer
}
