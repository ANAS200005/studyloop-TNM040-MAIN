import {createId} from './format.ts' // Hittar begrepp i dokumenttext
import type {Concept} from '../types.ts'

const STOP_WORDS = new Set([
  'och','att','det','som','för','med','den','till','på','är','av','en','ett','de','i','från','kan','har','inte','om','så','eller',
  'the','and','of','to','in','is','for','with','that','this','are','as','an','be','on','by','from','or','it','was','were','which'
])

const MIN_SENTENCE_LENGTH = 45
const MIN_MATH_LENGTH = 3

// Känner igen matematiska symboler så att korta formler inte filtreras bort som brus.
const MATH_SYMBOL_PATTERN = /[=√∑∫∂∞±×÷≈≤≥≠²³¹⁰⁴-⁹₀-₉Ͱ-Ͽ\u{1D400}-\u{1D7FF}]/u

export function isMathCandidate(text: string): boolean { // Känner igen matematik
  return MATH_SYMBOL_PATTERN.test(text)
}

// Punkter i förkortningar ska inte dela en mening.
const ABBREVIATIONS = ['t\\.ex\\.', 'dvs\\.', 'bl\\.a\\.', 'm\\.m\\.', 'o\\.s\\.v\\.']
// Ett mellanslag före ! kan bero på en felavkodad matematisk symbol i PDF-text.
// Därför delas meningen bara vid ! direkt efter ett ord; se erfarenheten från geometrisk optik.
const SENTENCE_BOUNDARY = new RegExp(`(?<=[.?]|[^\\s]!)${ABBREVIATIONS.map((a) => `(?<!${a})`).join('')}\\s+`, 'i')

// Filtrerar figurreferenser som inte ger förklarande innehåll innan meningar poängsätts.
const FIGURE_CAPTION_PATTERN = /\bFig\.?\s*\d+(?:[.-]\d+){1,3}\s*\(\s*[\d.-]+\s*\)/gi

// Upprepade skiljetecken kan vara felavkodade PDF-symboler. Vanliga matematiska operatorer behålls.
const GARBAGE_RUN_PATTERN = /(?:[!"#$%&]\s?){2,}/

export function isGarbageCandidate(text: string): boolean { // Filtrerar olämpliga textfragment
  return GARBAGE_RUN_PATTERN.test(text)
}

function splitSentences(text: string): string[] { // Delar text i användbara meningar
  return text.replace(FIGURE_CAPTION_PATTERN, ' ').replace(/\s+/g, ' ').split(SENTENCE_BOUNDARY).map((s) => s.trim())
    .filter((s) => s.length >= MIN_SENTENCE_LENGTH || (s.length >= MIN_MATH_LENGTH && isMathCandidate(s)))
}

function wordScore(sentence: string, frequencies: Map<string, number>): number { // Räknar genomsnittlig ordfrekvens
  const words = sentence.toLowerCase().match(/[a-zåäöéü]{4,}/g) ?? []
  const useful = [...new Set(words)].filter((word) => !STOP_WORDS.has(word))
  return useful.reduce((sum, word) => sum + (frequencies.get(word) ?? 0), 0) / Math.max(useful.length, 1)
}

// Formler får minst en andel av den högsta meningspoängen så att de inte missgynnas av få ord.
const MATH_BOOST_FACTOR = 0.75

export function makeConcepts(text: string): Concept[] { // Tar fram viktiga begrepp
  const words = text.toLowerCase().match(/[a-zåäöéü]{4,}/g) ?? []
  const frequencies = new Map<string, number>()
  for (const word of words) if (!STOP_WORDS.has(word)) frequencies.set(word, (frequencies.get(word) ?? 0) + 1)

  const sentences = splitSentences(text).filter((sentence) => !isGarbageCandidate(sentence))
  const baseScores = sentences.map((sentence) => wordScore(sentence, frequencies))
  const maxBaseScore = baseScores.length ? Math.max(...baseScores) : 0
  const mathBoost = maxBaseScore * MATH_BOOST_FACTOR

  const candidates = sentences
    .map((sentence, i) => ({ sentence, score: isMathCandidate(sentence) ? Math.max(baseScores[i], mathBoost) : baseScores[i] }))
    .sort((a, b) => b.score - a.score)

  const selected: string[] = []
  for (const item of candidates) {
    const normalized = item.sentence.toLowerCase()
    if (selected.some((existing) => similarity(existing.toLowerCase(), normalized) > 0.65)) continue
    selected.push(item.sentence)
    if (selected.length === 5) break
  }

  return selected.map((sentence, index) => ({
    id: createId(),
    title: `Viktigt koncept ${index + 1}`,
    explanation: sentence,
    status: 'new',
    nextReviewAt: null,
    reviewCount: 0,
  }))
}

function similarity(a: string, b: string): number { // Jaccard-likhet mellan ordmängder
  const A = new Set(a.split(/\W+/).filter(Boolean))
  const B = new Set(b.split(/\W+/).filter(Boolean))
  const intersection = [...A].filter((word) => B.has(word)).length
  return intersection / Math.max(new Set([...A, ...B]).size, 1)
}

