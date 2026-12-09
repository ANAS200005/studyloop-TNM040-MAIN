/** Repair double-escaped math delimiters in prose, preserving code verbatim. */
export function normalizeMathDelimiters(text: string): string { // Hittar gränser för matematiska uttryck
  return text.split(/(`{3,}[\s\S]*?(?:`{3,}|$)|~{3,}[\s\S]*?(?:~{3,}|$)|`[^`\n]*`)/g)
    .map((part, index) => index % 2 ? part : part
      .replace(/\\\\\(([\s\S]*?)\\\\\)/g, '\\($1\\)')
      .replace(/\\\\\[([\s\S]*?)\\\\\]/g, '\\[$1\\]'))
    .join('')
}
