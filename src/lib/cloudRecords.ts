import type { AppState } from '../types' // Förbereder poster för molnlagring
import { emptyState } from './storage'
import type { Notebook } from './notebooks'

export const stateCollections = ['courses','folders','lectures','reviewEvents','studySessions','scheduleEvents','notes','flashcards','quizResults'] as const
export type CloudRecord = { kind: string; id: string; payload: Record<string, unknown>; revision: number; deleted: boolean }
export type CloudChange = Omit<CloudRecord, 'revision'> & { expectedRevision: number; operation: string }
export const recordKey = (row: {kind: string; id: string}) => `${row.kind}:${row.id}`
const canonical = (value: unknown): string => JSON.stringify(value, (_key,item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a],[b])=>a.localeCompare(b))) : item)
const equal = (a: unknown,b: unknown) => canonical(a) === canonical(b)

export function encodeCloudData(state: AppState, notebooks: Notebook[]): Array<Omit<CloudRecord, 'revision' | 'deleted'>> {
  const rows: Array<Omit<CloudRecord, 'revision' | 'deleted'>> = []
  for (const kind of stateCollections) for (const item of state[kind] ?? []) rows.push({ kind, id: item.id, payload: { ...item } })
  const settings = { ...state } as Record<string, unknown>
  for (const kind of stateCollections) delete settings[kind]
  rows.push({ kind: 'settings', id: 'preferences', payload: settings })
  for (const notebook of notebooks) {
    const { messages, ...metadata } = notebook
    rows.push({ kind: 'notebooks', id: notebook.id, payload: metadata })
    let nextPosition=0
    for (const message of messages) {
      const position=message.position??nextPosition
      rows.push({kind:'messages',id:`${notebook.id}/${message.id}`,payload:{...message,notebookId:notebook.id,position}})
      nextPosition=position+1
    }
  }
  return rows
}

export function decodeCloudData(rows: Iterable<CloudRecord>): {state: AppState; notebooks: Notebook[]} {
  const state = { ...emptyState, courses: [], folders: [], lectures: [], reviewEvents: [], studySessions: [], scheduleEvents: [] } as AppState
  const live = [...rows].filter((row) => !row.deleted)
  for (const kind of stateCollections) (state as unknown as Record<string, unknown>)[kind] = live.filter((row) => row.kind === kind).map((row) => row.payload)
  Object.assign(state, live.find((row) => row.kind === 'settings')?.payload ?? {})
  const messages=new Map<string,Record<string,unknown>[]>()
  for(const row of live)if(row.kind==='messages'){
    const key=String(row.payload.notebookId),items=messages.get(key)??[]
    items.push(row.payload);messages.set(key,items)
  }
  for(const items of messages.values())items.sort((a,b)=>Number(a.position??0)-Number(b.position??0)||Number(a.createdAt??0)-Number(b.createdAt??0))
  const notebooks = live.filter((row) => row.kind === 'notebooks').map((row) => ({ ...row.payload,messages:messages.get(row.id)??[] })) as unknown as Notebook[]
  return {state, notebooks}
}

/** Durable per-record outbox. Network retries reuse the operation id. Conflicts never overwrite silently. */
export class CloudOutbox {
  rows = new Map<string, CloudRecord>()
  pending = new Map<string, CloudChange>()
  conflicts = new Map<string, CloudRecord | null>()
  constructor(private persist: (changes: CloudChange[]) => void, restored: CloudChange[] = []) {
    restored.forEach((row) => this.pending.set(recordKey(row), row))
  }
  stage(desired: ReturnType<typeof encodeCloudData>) {
    const wanted = new Map(desired.map((row) => [recordKey(row), row]))
    const managed = new Set(['settings','notebooks','messages', ...stateCollections])
    for (const key of new Set([...wanted.keys(), ...this.rows.keys(), ...this.pending.keys()])) {
      const existing = this.rows.get(key)
      const next = wanted.get(key)
      if (!managed.has(next?.kind ?? existing?.kind ?? this.pending.get(key)?.kind ?? '')) continue
      const deleted = !next
      const payload = next?.payload ?? {}
      const previous = this.pending.get(key) ?? existing
      if (previous && previous.deleted === deleted && (deleted || equal(previous.payload,payload))) continue
      if (!next && !existing && !this.pending.has(key)) continue
      this.pending.set(key, { kind: next?.kind ?? previous!.kind, id: next?.id ?? previous!.id, payload, deleted,
        expectedRevision: this.pending.get(key)?.expectedRevision ?? existing?.revision ?? 0, operation: crypto.randomUUID() })
    }
    this.save()
  }
  receive(rows: CloudRecord[]) {
    for (const row of rows) if ((this.rows.get(recordKey(row))?.revision ?? 0) <= row.revision) this.rows.set(recordKey(row), row)
  }
  put(kind: string, id: string, payload: Record<string, unknown>, deleted = false) {
    const key = recordKey({kind,id})
    this.pending.set(key, {kind,id,payload,deleted,operation:crypto.randomUUID(),expectedRevision:this.pending.get(key)?.expectedRevision ?? this.rows.get(key)?.revision ?? 0})
    this.save()
  }
  importBatch(rows:ReturnType<typeof encodeCloudData>){
    for(const row of rows){
      const key=recordKey(row)
      if(this.rows.has(key)||this.pending.has(key))continue
      this.pending.set(key,{kind:row.kind,id:row.id,payload:row.payload,deleted:false,expectedRevision:0,operation:crypto.randomUUID()})
    }
    this.save()
  }
  acknowledge(sent: CloudChange[], results: Array<CloudRecord | {conflict: true; kind: string; id: string; current: CloudRecord | null}>) {
    for (const result of results) {
      const key = recordKey(result)
      if ('conflict' in result) {
        const local = this.pending.get(key)
        if (result.current && local && local.deleted === result.current.deleted && equal(local.payload,result.current.payload)) {
          this.receive([result.current]); this.pending.delete(key); continue
        }
        this.conflicts.set(key, result.current); continue
      }
      this.receive([result])
      const pending = this.pending.get(key)
      if (pending?.operation === sent.find((row) => recordKey(row) === key)?.operation) this.pending.delete(key)
      else if (pending) pending.expectedRevision = result.revision
    }
    this.save()
  }
  resolve(keepLocal: boolean) {
    for (const [key, remote] of this.conflicts) {
      if (remote) this.receive([remote])
      if (keepLocal) { const local = this.pending.get(key); if (local) { local.expectedRevision = remote?.revision ?? 0; local.operation = crypto.randomUUID() } }
      else this.pending.delete(key)
    }
    this.conflicts.clear(); this.save()
  }
  snapshot() {
    const merged = new Map(this.rows)
    for (const [key, row] of this.pending) merged.set(key, {...row, revision: row.expectedRevision})
    return decodeCloudData(merged.values())
  }
  private save() { this.persist([...this.pending.values()]) }
}
