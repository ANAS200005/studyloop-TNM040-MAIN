export type StateUpdate<T> = T | ((current: T) => T)

/** Utgår från senast sparade tillstånd även vid flera samtidiga åtgärder. */
export function createStateStore<T>(initial: T, persist: (next: T) => boolean, publish: (next: T) => void) { // Skapar gemensam tillståndslagring
  let current = initial
  return {
    getSnapshot: () => current,
    receive(next: T) {
      current = next
      publish(next)
    },
    commit(update: StateUpdate<T>): boolean { // Publicerar först efter godkänd lagring
      const next = typeof update === 'function' ? (update as (current: T) => T)(current) : update
      if (!persist(next)) return false
      current = next
      publish(next)
      return true
    },
  }
}
