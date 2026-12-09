import {recordKey,type CloudChange} from './cloudRecords' // Lagrar väntande synkjobb

/** Each operation has its own durable key: one tab cannot erase another tab's outbox. */
export class CloudQueueStorage {
  private owned = new Set<string>()
  constructor(private prefix: string,private storage: Pick<Storage,'getItem'|'setItem'|'removeItem'|'length'|'key'>) {
    const legacy=storage.getItem(prefix)
    if(legacy){
      for(const row of JSON.parse(legacy) as CloudChange[])storage.setItem(`${prefix}:${row.operation}`,JSON.stringify(row))
      storage.removeItem(prefix)
    }
  }
  take(): CloudChange[] {
    const selected=new Map<string,CloudChange>()
    for(let i=0;i<this.storage.length;i++){
      const key=this.storage.key(i)
      if(!key?.startsWith(`${this.prefix}:`))continue
      const row=JSON.parse(this.storage.getItem(key)!) as CloudChange
      // Conflicting versions of the same record are replayed separately, never discarded.
      if(!selected.has(recordKey(row))){selected.set(recordKey(row),row);this.owned.add(row.operation)}
      if(selected.size>=50)break
    }
    return [...selected.values()]
  }
  hasPending() {
    for(let i=0;i<this.storage.length;i++)if(this.storage.key(i)?.startsWith(`${this.prefix}:`))return true
    return false
  }
  persist(changes: CloudChange[]) {
    const next=new Set(changes.map((row)=>row.operation))
    // Write before removing superseded versions. A failed write retains the prior operation.
    for(const row of changes)this.storage.setItem(`${this.prefix}:${row.operation}`,JSON.stringify(row))
    for(const operation of this.owned)if(!next.has(operation))this.storage.removeItem(`${this.prefix}:${operation}`)
    this.owned=next
  }
}
