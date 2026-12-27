import { BlobManager } from './blob_manager.js'
import type { BaseModel, ModelClass } from './base_model.js'
import { LocalEntity } from './entity.js'
import { Outbox } from './outbox.js'
import { QueryCache } from './query_cache.js'
import { buildLocalSchema, getModels, getRelations } from './schema.js'
import { SnapshotCache } from './snapshot_cache.js'
import type {
  LocalBlobRecord,
  LocalBlobTransport,
  LocalClientOptions,
  LocalClock,
  LocalDriver,
  LocalErrorReporter,
  LocalOutboxEntry,
  LocalQueryRecord,
  LocalRestClient,
  LocalSchema,
  LocalSnapshotRecord,
  LocalStore
} from './types.js'

const systemClock: LocalClock = {
  now: () => new Date().toISOString(),
  nowMs: () => Date.now()
}

const defaultReporter: LocalErrorReporter = () => {}

const defaultBlobTransport: LocalBlobTransport = {
  upload: async (content, url) => {
    const response = await fetch(url, {
      method: 'PUT',
      body: content,
      headers: content.type ? { 'Content-Type': content.type } : undefined
    })
    if (!response.ok)
      throw new Error(`Failed to upload media (${response.status})`)
  },
  download: async (url) => {
    const response = await fetch(url)
    if (!response.ok)
      throw new Error(`Failed to download media (${response.status})`)
    return response.blob()
  }
}

const defaultObjectUrl = (blob: Blob) => URL.createObjectURL(blob)
const defaultRevokeObjectUrl = (url: string) => URL.revokeObjectURL(url)

export class LocalClient {
  readonly schema: LocalSchema
  readonly clock: LocalClock
  reporter: LocalErrorReporter
  readonly ready: Promise<void>
  readonly blobStore: LocalStore<LocalBlobRecord, number>
  readonly outboxStore: LocalStore<LocalOutboxEntry>
  readonly queryStore: LocalStore<LocalQueryRecord>
  readonly snapshotStore: LocalStore<LocalSnapshotRecord>
  readonly queryCache: QueryCache
  readonly outbox: Outbox
  readonly snapshots: SnapshotCache
  readonly blobs: BlobManager

  private readonly storeCache = new Map<string, LocalStore<any, any>>()
  private readonly entityCache = new WeakMap<ModelClass, LocalEntity<any>>()
  private restTransport?: LocalRestClient

  constructor(
    private readonly driver: LocalDriver,
    options: Omit<LocalClientOptions, 'driver'> = {}
  ) {
    this.clock = options.clock ?? systemClock
    this.reporter = options.reporter ?? defaultReporter
    this.schema = buildLocalSchema(options.models ?? getModels())
    this.ready = this.driver.open(this.schema)

    this.blobStore = this.store<LocalBlobRecord, number>('blobs')
    this.outboxStore = this.store<LocalOutboxEntry>('outbox')
    this.queryStore = this.store<LocalQueryRecord>('queries')
    this.snapshotStore = this.store<LocalSnapshotRecord>('snapshots')

    this.queryCache = new QueryCache(this)
    this.outbox = new Outbox(this)
    this.snapshots = new SnapshotCache(this)
    this.blobs = new BlobManager(
      this,
      options.blobTransport ?? defaultBlobTransport,
      options.objectUrl ?? defaultObjectUrl,
      options.revokeObjectUrl ?? defaultRevokeObjectUrl
    )
  }

  store<T = any, K = string>(name: string): LocalStore<T, K> {
    let store = this.storeCache.get(name)
    if (!store) {
      store = this.driver.store<T, K>(name)
      this.storeCache.set(name, store)
    }
    return store as LocalStore<T, K>
  }

  entityStore<Model extends BaseModel>(
    model: ModelClass<Model>
  ) {
    return this.store<Model, string>(model.entity)
  }

  entity<Model extends BaseModel>(
    model: ModelClass<Model>
  ): LocalEntity<Model> {
    const cached = this.entityCache.get(model as ModelClass)
    if (cached) return cached as LocalEntity<Model>
    const entity = new LocalEntity(this, model)
    this.entityCache.set(model as ModelClass, entity)
    return entity
  }

  setRest(rest: LocalRestClient) {
    this.restTransport = rest
  }

  get hasRest() {
    return Boolean(this.restTransport)
  }

  get rest(): LocalRestClient {
    if (!this.restTransport)
      throw new Error('Local client rest transport has not been configured')
    return this.restTransport
  }

  now() {
    return this.clock.now()
  }

  nowMs() {
    return this.clock.nowMs()
  }

  observe<T>(query: () => T | Promise<T>, stores?: string[]) {
    return this.driver.observe(query, stores)
  }

  transaction<T>(stores: string[], fn: () => Promise<T>) {
    return this.driver.transaction(stores, fn)
  }

  async clear() {
    await this.ready
    const names = Object.keys(this.schema.stores)
    await this.driver.transaction(names, async () => {
      for (const name of names) await this.store(name).clear()
    })
    this.blobs.clearObjectUrls()
  }

  async invalidateQueries(
    entity: string,
    options: { apiStale?: boolean; localStale?: boolean } = {}
  ) {
    const timestamp = this.now()
    await this.queryStore.updateWhere(
      { where: { field: 'entity', op: '=', value: entity } },
      (query) => ({
        apiStale: options.apiStale ?? query.apiStale,
        localStale: options.localStale ?? true,
        updatedAt: timestamp
      })
    )
  }

  async invalidateRelatedQueries(model: ModelClass<any>) {
    const entities = new Set(
      getRelations(model).map((relation) => relation.model().entity)
    )
    await Promise.all(
      Array.from(entities).map((entity) =>
        this.invalidateQueries(entity, { apiStale: true, localStale: false })
      )
    )
  }

  async markAllApiStale() {
    await this.ready
    await this.queryCache.markAllApiStale()
  }

  async close() {
    await this.ready
    await this.driver.close()
  }
}

export const createLocalClient = (options: LocalClientOptions) =>
  new LocalClient(options.driver, options)

let defaultClient: LocalClient | undefined

export const setLocalClient = (client?: LocalClient) => {
  defaultClient = client
}

export const getLocalClient = () => {
  if (!defaultClient)
    throw new Error(
      'No local client configured. Call setLocalClient(createLocalClient(...)) first.'
    )
  return defaultClient
}

export type { ModelClass }
