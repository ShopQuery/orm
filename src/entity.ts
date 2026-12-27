import type { BaseModel, ModelClass } from '~/base_model.js'
import type { LocalClient } from '~/client.js'
import type {
  ApiList,
  ApiListOptions,
  BulkUpdateOptions,
  LocalCustomOperation,
  LocalCustomRequest,
  UpdateOptions,
  WriteOptions
} from '~/types.js'
import {
  apiParams,
  buildApiPayload,
  fromApi,
  markSynced,
  toModel
} from '~/serialization.js'

export class LocalEntity<Model extends BaseModel> {
  constructor(
    readonly client: LocalClient,
    readonly model: ModelClass<Model>
  ) {}

  get entity() {
    return this.model.entity
  }

  private get store() {
    return this.client.entityStore<Model>(this.model)
  }

  private hydrate(row: Model | undefined): Model | null {
    if (!row) return null
    return row instanceof this.model
      ? row
      : Object.assign(new this.model(), row)
  }

  async get(id: string): Promise<Model | null> {
    return this.hydrate(await this.store.get(id))
  }

  async getMany(ids: string[]): Promise<Model[]> {
    const rows = await this.store.bulkGet(ids)
    return rows
      .map((row) => this.hydrate(row))
      .filter((row): row is Model => Boolean(row))
  }

  async all(): Promise<Model[]> {
    const rows = await this.store.query()
    return rows.map((row) => this.hydrate(row) as Model)
  }

  async locallyChangedAfter(since: string) {
    const store = this.store
    const outboxEntries = await this.client.outboxStore.query({
      where: { field: 'entity', op: '=', value: this.model.entity }
    })
    const [changed, dirty] = await Promise.all([
      store.query({ where: { field: 'updatedAt', op: '>=', value: since } }),
      store.query({ where: { field: 'syncState', op: '=', value: 'dirty' } })
    ])

    const pendingIds = new Set<string>()
    for (const entry of outboxEntries) {
      for (const id of entry.entityId.split('+')) pendingIds.add(id)
    }

    const rows = new Map<string, Model>()
    for (const row of dirty) {
      if (pendingIds.has(row.id)) rows.set(row.id, row)
    }
    for (const row of changed) rows.set(row.id, row)
    return rows
  }

  async fetchList(options?: ApiListOptions) {
    const { queryKey, ...params } = options ?? {}
    const requestStartedAt = this.client.now()
    const data = (await this.model.api.list(
      this.client.rest,
      apiParams(this.model, params)
    )) as ApiList<Model>
    const timestamp = this.client.now()
    const changed = await this.locallyChangedAfter(requestStartedAt)
    const localRows = await this.getMany(data.data.map((row) => row.id))
    const localById = new Map(localRows.map((row) => [row.id, row]))
    const pendingDeleted = await this.client.outbox.pendingDeletes(
      this.model.entity
    )

    const rows: Model[] = []
    const rowsToPut: Model[] = []
    const responseIds = new Set<string>()
    const deletedIds: string[] = []

    for (const payload of data.data) {
      if (pendingDeleted.has(payload.id)) {
        deletedIds.push(payload.id)
        continue
      }

      responseIds.add(payload.id)
      const existing = localById.get(payload.id)
      if (existing && changed.has(existing.id)) {
        rows.push(existing)
        continue
      }

      const row = fromApi(this.model, payload, timestamp)
      rows.push(row)
      rowsToPut.push(row)
    }

    const localOnly = Array.from(changed.values())
      .filter((row) => !responseIds.has(row.id) && !pendingDeleted.has(row.id))
      .map((row) => this.hydrate(row) as Model)

    if (localOnly.length) rows.unshift(...localOnly)
    if (rowsToPut.length) await this.store.bulkPut(rowsToPut)
    if (deletedIds.length) await this.store.bulkDelete(deletedIds)

    const meta = data.meta
    const pagination = meta
      ? {
          ...meta,
          total: Math.max(0, meta.total + localOnly.length - deletedIds.length)
        }
      : undefined

    if (queryKey) {
      await this.client.queryCache.saveMeta(this.model, queryKey, {
        ids: rows.map((row) => row.id),
        pagination
      })
    }

    void this.client.blobs.hydrateApiRows(data.data)

    return { ...data, data: rows, meta: pagination }
  }

  async localList(queryKey: string) {
    const query = await this.client.queryStore.get(queryKey)
    if (!query?.meta) return []

    let newRows: Model[] = []
    if (query.apiFetchedAt) {
      const lastFetchedAt = new Date(query.apiFetchedAt).getTime()
      if (!Number.isNaN(lastFetchedAt)) {
        const rows = await this.store.query({
          where: { field: 'createdAt', op: '>=', value: query.apiFetchedAt },
          filters: [(row) => new Date(row.createdAt).getTime() > lastFetchedAt],
          sortBy: 'createdAt',
          order: 'desc'
        })
        newRows = rows.map((row) => this.hydrate(row) as Model)
      }
    }

    const rows = await this.getMany(query.meta.ids)
    const seen = new Set<string>()
    return newRows.concat(rows).filter((row) => {
      if (seen.has(row.id)) return false
      seen.add(row.id)
      return true
    })
  }

  async fetchShow(id: string, params?: Record<string, unknown>) {
    const timestamp = this.client.now()
    const requestStartedAt = this.client.now()
    const row = (await this.model.api.show(
      this.client.rest,
      id,
      apiParams(this.model, params)
    )) as Model
    const storageRow = fromApi(this.model, row, timestamp)

    if (!storageRow.id) storageRow.id = id

    if (
      await this.client.outbox.isPendingDelete(this.model.entity, storageRow.id)
    ) {
      await this.store.delete(storageRow.id)
      void this.client.blobs.hydrateApiRows([row])
      return this.hydrate(row) as Model
    }

    const changed = await this.locallyChangedAfter(requestStartedAt)
    if (!changed.has(storageRow.id)) await this.store.put(storageRow)
    void this.client.blobs.hydrateApiRows([row])
    return this.hydrate(row) as Model
  }

  async localShow(id: string) {
    return this.get(id)
  }

  async create(payload: Partial<Model>, options?: WriteOptions) {
    const timestamp = this.client.now()
    const row = toModel(this.model, payload, timestamp)
    if (options?.mode === 'local') markSynced(row, timestamp)

    await this.store.put(row)
    await this.client.invalidateQueries(this.model.entity)

    if (options?.mode === 'local') return row

    await this.client.outbox.clearPendingDeletes(this.model.entity, row.id)
    await this.client.outbox.enqueue(
      this.model,
      'create',
      row.id,
      buildApiPayload(this.model, row, options?.serialize),
      timestamp
    )
    void this.client.outbox.syncPending(this.model.entity)
    return row
  }

  async bulkCreate(payloads: Partial<Model>[], options?: WriteOptions) {
    if (!payloads.length) return [] as Model[]
    const timestamp = this.client.now()
    const rows = payloads.map((payload) =>
      toModel(this.model, payload, timestamp)
    )
    if (options?.mode === 'local') {
      for (const row of rows) markSynced(row, timestamp)
    }

    const items = rows.map((row) =>
      buildApiPayload(this.model, row, options?.serialize)
    )
    const entityId = rows.map(({ id }) => id).join('+')

    await this.store.bulkPut(rows)
    await this.client.invalidateQueries(this.model.entity)

    if (options?.mode === 'local') return rows

    await this.client.outbox.enqueue(
      this.model,
      'bulk_create',
      entityId,
      { items },
      timestamp
    )
    void this.client.outbox.syncPending(this.model.entity)
    return rows
  }

  async update(id: string, patch: Partial<Model>, options?: UpdateOptions) {
    const current = await this.store.get(id)
    if (!current && options?.requireExisting !== false)
      throw new Error(`${this.model.entity} ${id} not found`)

    const timestamp = this.client.now()
    const row = toModel(
      this.model,
      { ...current, ...patch, id } as Partial<Model>,
      timestamp
    )
    if (options?.mode === 'local') markSynced(row, timestamp)

    await this.store.put(row)
    await this.client.invalidateQueries(this.model.entity)

    if (options?.mode === 'local') return row

    await this.client.outbox.enqueue(
      this.model,
      'update',
      id,
      buildApiPayload(this.model, row, options?.serialize),
      timestamp
    )
    void this.client.outbox.syncPending(this.model.entity)
    return row
  }

  async bulkUpdate(
    patches: (Partial<Model> & { id: string })[],
    options?: BulkUpdateOptions
  ) {
    if (!patches.length) return [] as Model[]
    const ids = patches.map(({ id }) => id)
    const currentRows = await this.store.bulkGet(ids)
    const timestamp = this.client.now()
    const rows = patches.map((patch, index) => {
      const current = currentRows[index]
      if (!current && options?.requireExisting !== false)
        throw new Error(`${this.model.entity} ${patch.id} not found`)

      return toModel(
        this.model,
        { ...current, ...patch, id: patch.id } as Partial<Model>,
        timestamp
      )
    })
    if (options?.mode === 'local') {
      for (const row of rows) markSynced(row, timestamp)
    }

    const items = rows.map((row) =>
      buildApiPayload(this.model, row, options?.serialize)
    )
    const entityId = rows.map(({ id }) => id).join('+')

    await this.store.bulkPut(rows)
    await this.client.invalidateQueries(this.model.entity)

    if (options?.mode === 'local') return rows

    await this.client.outbox.enqueue(
      this.model,
      'bulk_update',
      entityId,
      { items },
      timestamp
    )
    void this.client.outbox.syncPending(this.model.entity)
    return rows
  }

  async remove(id: string, options?: WriteOptions) {
    const current = await this.store.get(id)
    if (current) await this.store.delete(id)
    await this.client.invalidateQueries(this.model.entity)

    if (options?.mode === 'local') return

    await this.client.outbox.clearPendingDeletes(this.model.entity, id)
    await this.client.outbox.enqueue(
      this.model,
      'delete',
      id,
      { id },
      this.client.now()
    )
    void this.client.outbox.syncPending(this.model.entity)
  }

  async custom(
    operation: string,
    entityId: string,
    request: LocalCustomRequest
  ) {
    const normalized = operation.startsWith('custom_')
      ? (operation as LocalCustomOperation)
      : (`custom_${operation}` as LocalCustomOperation)
    await this.client.outbox.enqueue(
      this.model,
      normalized,
      entityId,
      request as Record<string, unknown>
    )
    void this.client.outbox.syncPending(this.model.entity)
  }

  async saveFromApi(payload: Partial<Model>) {
    const row = fromApi(this.model, payload, this.client.now())
    await this.store.put(row)
    await this.client.invalidateQueries(this.model.entity)
    return row
  }
}
