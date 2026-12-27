import { applyQuerySpec, cloneValue, resolveUpdate } from './driver_utils.js'
import type {
  LocalDriver,
  LocalObservation,
  LocalSchema,
  LocalStore,
  LocalStoreSchema
} from './types.js'

const primaryKeyOf = (schema: LocalStoreSchema) => schema.primaryKey ?? 'id'

export class MemoryDriver implements LocalDriver {
  private schema?: LocalSchema
  private stores = new Map<string, Map<string | number, any>>()
  private nextIds = new Map<string, number>()
  private listeners = new Map<string, Set<() => void>>()
  private globalListeners = new Set<() => void>()
  private ready: Promise<void> = Promise.resolve()
  private queue: Promise<void> = Promise.resolve()

  open(schema: LocalSchema) {
    this.schema = schema
    this.stores = new Map()
    this.listeners = new Map()
    this.globalListeners = new Set()
    for (const name of Object.keys(schema.stores)) {
      this.stores.set(name, new Map())
      this.listeners.set(name, new Set())
    }
    return Promise.resolve()
  }

  store<T = any, K = string>(name: string): LocalStore<T, K> {
    const driver = this
    const map = () => {
      const store = driver.stores.get(name)
      if (!store) throw new Error(`Unknown local store: ${name}`)
      return store
    }
    const schema = () => {
      const spec = driver.schema?.stores[name]
      if (!spec) throw new Error(`Unknown local store schema: ${name}`)
      return spec
    }
    const keyOf = (value: any): K => value[primaryKeyOf(schema())] as K
    const notify = () => {
      for (const listener of driver.listeners.get(name) ?? []) listener()
      for (const listener of driver.globalListeners) listener()
    }

    const store: LocalStore<T, K> = {
      async get(key) {
        await driver.ready
        const value = map().get(key as string | number)
        return value === undefined ? undefined : cloneValue(value)
      },
      async bulkGet(keys) {
        await driver.ready
        return keys.map((key) => {
          const value = map().get(key as string | number)
          return value === undefined ? undefined : cloneValue(value)
        })
      },
      async put(value) {
        await driver.ready
        const spec = schema()
        const keyField = primaryKeyOf(spec)
        const record = value as Record<string, unknown> & { id?: any }
        let key = record[keyField] as K | undefined
        if (key === undefined && spec.autoIncrement) {
          const next = (driver.nextIds.get(name) ?? 0) + 1
          driver.nextIds.set(name, next)
          record[keyField] = next
          key = next as K
        }
        if (key === undefined)
          throw new Error(`${name} record requires ${keyField}`)
        map().set(key as string | number, cloneValue(record))
        notify()
        return key
      },
      async bulkPut(values) {
        await driver.ready
        const keys: K[] = []
        for (const value of values) keys.push(await store.put(value))
        return keys
      },
      async update(key, patch) {
        await driver.ready
        const normalizedKey = key as string | number
        const current = map().get(normalizedKey)
        if (current === undefined) return
        const next = { ...current, ...resolveUpdate(current, patch) }
        map().set(normalizedKey, cloneValue(next))
        notify()
      },
      async bulkUpdate(updates) {
        await driver.ready
        for (const { key, changes } of updates) {
          const normalizedKey = key as string | number
          const current = map().get(normalizedKey)
          if (current === undefined) continue
          map().set(normalizedKey, cloneValue({ ...current, ...changes }))
        }
        notify()
      },
      async delete(key) {
        await driver.ready
        map().delete(key as string | number)
        notify()
      },
      async bulkDelete(keys) {
        await driver.ready
        for (const key of keys) map().delete(key as string | number)
        notify()
      },
      async clear() {
        await driver.ready
        map().clear()
        notify()
      },
      async query(spec) {
        await driver.ready
        const rows = Array.from(map().values()).map((row) => cloneValue(row))
        return applyQuerySpec(rows, spec) as T[]
      },
      async updateWhere(spec, patch) {
        await driver.ready
        const rows = applyQuerySpec(Array.from(map().values()), spec)
        for (const row of rows) {
          const key = keyOf(row) as string | number
          const current = map().get(key)
          if (current === undefined) continue
          map().set(
            key,
            cloneValue({ ...current, ...resolveUpdate(current, patch) })
          )
        }
        if (rows.length) notify()
      }
    }
    return store
  }

  transaction<T>(stores: string[], fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      await this.ready
      const snapshots = new Map<string, Map<string | number, any>>()
      for (const name of stores) {
        const store = this.stores.get(name)
        if (store)
          snapshots.set(
            name,
            new Map(
              Array.from(store.entries()).map(([k, v]) => [k, cloneValue(v)])
            )
          )
      }
      try {
        const result = await fn()
        for (const name of stores) {
          for (const listener of this.listeners.get(name) ?? []) listener()
        }
        return result
      } catch (error) {
        for (const [name, snapshot] of snapshots) {
          this.stores.set(name, snapshot)
        }
        throw error
      }
    })
    this.queue = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  observe<T>(
    query: () => T | Promise<T>,
    stores?: string[]
  ): LocalObservation<T> {
    return {
      subscribe: (handlers) => {
        let active = true
        const run = async () => {
          try {
            const value = await query()
            if (active) handlers.next(value)
          } catch (error) {
            if (active) handlers.error?.(error)
          }
        }
        const listener = () => void run()
        if (stores?.length) {
          for (const name of stores) {
            let set = this.listeners.get(name)
            if (!set) {
              set = new Set()
              this.listeners.set(name, set)
            }
            set.add(listener)
          }
        } else {
          this.globalListeners.add(listener)
        }
        void run()
        return {
          unsubscribe: () => {
            active = false
            if (stores?.length) {
              for (const name of stores)
                this.listeners.get(name)?.delete(listener)
            } else {
              this.globalListeners.delete(listener)
            }
          }
        }
      }
    }
  }

  async close() {
    await this.ready
  }
}
