import { Dexie, liveQuery, type Table } from 'dexie'
import type {
  LocalDriver,
  LocalObservation,
  LocalSchema,
  LocalStore
} from '#/types.js'
import { applyQuerySpec, resolveUpdate } from '#/drivers/utils.js'

const buildDexieSchema = (schema: LocalSchema) => {
  const stores: Record<string, string> = {}
  for (const [name, spec] of Object.entries(schema.stores)) {
    const primaryKey = spec.primaryKey ?? 'id'
    const indices = [
      spec.autoIncrement ? `++${primaryKey}` : primaryKey,
      ...(spec.indexes ?? []),
      ...(spec.unique ?? []).map((field) => `&${field}`),
      ...(spec.compound ?? []).map((fields) => `[${fields.join('+')}]`)
    ]
    stores[name] = indices.join(', ')
  }
  return stores
}

export class DexieDriver implements LocalDriver {
  private db?: Dexie
  private ready: Promise<void> = Promise.resolve()

  constructor(private readonly databaseName = 'sq_admin') {}

  open(schema: LocalSchema): Promise<void> {
    const db = new Dexie(this.databaseName)
    db.version(schema.version).stores(buildDexieSchema(schema))
    this.db = db
    this.ready = db.open().then(() => undefined)
    return this.ready
  }

  private get database() {
    if (!this.db) throw new Error('DexieDriver has not been opened')
    return this.db
  }

  private table<T>(name: string) {
    return this.database.table(name) as Table<T, any>
  }

  store<T = any, K = string>(name: string): LocalStore<T, K> {
    const table = () => this.table<T>(name)
    return {
      get: (key) => table().get(key),
      bulkGet: (keys) => table().bulkGet(keys),
      put: (value) => table().put(value) as Promise<K>,
      bulkPut: (values) => table().bulkPut(values) as Promise<K[]>,
      update: (key, patch) =>
        table()
          .get(key)
          .then((current) => {
            if (current === undefined) return
            const changes = resolveUpdate<T>(current, patch)
            return table()
              .update(key, changes as any)
              .then(() => undefined)
          }),
      bulkUpdate: (updates) =>
        table()
          .bulkUpdate(
            updates.map(({ key, changes }) => ({ key, changes })) as any
          )
          .then(() => undefined),
      delete: (key) =>
        table()
          .delete(key)
          .then(() => undefined),
      bulkDelete: (keys) => table().bulkDelete(keys),
      clear: () => table().clear(),
      query: (spec) => {
        const collection = spec?.where
          ? spec.where.op === '>='
            ? table()
                .where(spec.where.field)
                .aboveOrEqual(spec.where.value as any)
            : table()
                .where(spec.where.field)
                .equals(spec.where.value as any)
          : table().toCollection()
        return Promise.resolve(collection.toArray()).then((rows) =>
          applyQuerySpec(rows, spec)
        )
      },
      updateWhere: (spec, patch) => {
        const store = this.store<T, K>(name)
        return store.query(spec).then(async (rows) => {
          for (const row of rows) {
            const key = (row as Record<string, unknown>).id as K
            if (key === undefined) continue
            const current = await table().get(key)
            if (current === undefined) continue
            const changes = resolveUpdate<T>(current, patch)
            await table().update(key, changes as any)
          }
        })
      }
    }
  }

  async transaction<T>(stores: string[], fn: () => Promise<T>): Promise<T> {
    await this.ready
    return this.database.transaction(
      'rw',
      stores.map((name) => this.table(name)),
      fn
    )
  }

  observe<T>(
    query: () => T | Promise<T>,
    _stores?: string[]
  ): LocalObservation<T> {
    const observable = liveQuery(query)
    return {
      subscribe: (handlers) => {
        const subscription = observable.subscribe({
          next: handlers.next,
          error: handlers.error
        })
        return { unsubscribe: () => subscription.unsubscribe() }
      }
    }
  }

  async close() {
    await this.ready
    this.database.close()
  }
}
