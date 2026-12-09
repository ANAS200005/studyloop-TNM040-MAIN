export function exerciseNumber(question: string): number | null { // Känner igen uppgiftsnummer och källor
  const match = question.normalize('NFC').match(/\b(?:uppgift(?:en)?|fråga(?:n)?|problem|exercise|task|question)\s*(?:nummer|nr\.?|#)?\s*(\d{1,3})(?!\d)/i)
  return match ? Number(match[1]) : null
}

export function namedExerciseSources<T extends { fileName: string; title: string }>(question: string, sources: T[]): T[] {
  const normalized = question.toLocaleLowerCase()
  const matches = (name: string) => {
    const escaped = name.toLocaleLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return name.length >= 3 && new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(normalized)
  }
  return sources.filter((source) => matches(source.fileName) || matches(source.fileName.replace(/\.pdf$/i, '')) || matches(source.title))
}

export function containsExercise(text: string, number: number): boolean {
  return new RegExp(`(?:^|\\s)(?:(?:uppgift(?:en)?|fråga(?:n)?|problem|exercise|task|question)\\s*(?:nummer|nr\\.?|#)?\\s*${number}\\b|${number}\\s*[.)](?=\\s|[\\p{L}∫∑∂\\\\]))`, 'iu').test(text.normalize('NFC'))
}
