import type { ReactNode } from 'react' // Visar förklaring när innehåll saknas

// Rubriknivån är normalt h2. Paneler under en egen h2 använder nivå 3.
export function EmptyState({ title, text, action, level = 2 }: { title: string; text: string; action?: ReactNode; level?: 1 | 2 | 3 }) { // Visar tomt läge
  const Heading = level === 1 ? 'h1' : level === 3 ? 'h3' : 'h2'
  return <div className="empty-state"><Heading>{title}</Heading><p>{text}</p>{action}</div>
}
