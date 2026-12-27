import type { BaseModel, ModelClass } from './base_model.js'
import type { LocalClient } from './client.js'
import { resolveQueryKey } from './query_key.js'
import type {
  LocalQueryKey,
  LocalQueryMeta,
  LocalQueryRecord
} from './types.js'

export class QueryCache {
  constructor(private readonly client: LocalClient) {}

  identity<Model extends BaseModel>(
    model: ModelClass<Model>,
    queryKey: LocalQueryKey
  ) {
    const key = [model.entity, ...resolveQueryKey(queryKey)]
    const keyHash = JSON.stringify(key)
    return { id: keyHash, key, keyHash }
  }

  async ensureRecord<Model extends BaseModel>(
    model: ModelClass<Model>,
    queryKey: LocalQueryKey
  ) {
    const identity = this.identity(model, queryKey)
    const current = await this.client.queryStore.get(identity.id)
    if (current) return { record: current, isNew: false }

    const timestamp = this.client.now()
    const record: LocalQueryRecord = {
      id: identity.id,
      entity: model.entity,
      key: identity.key,
      keyHash: identity.keyHash,
      apiStale: true,
      localStale: true,
      apiStatus: 'idle',
      localStatus: 'idle',
      createdAt: timestamp,
      updatedAt: timestamp
    }

    await this.client.queryStore.put(record)
    return { record, isNew: true }
  }

  async saveMeta<Model extends BaseModel>(
    model: ModelClass<Model>,
    queryKey: LocalQueryKey,
    meta: LocalQueryMeta
  ) {
    const { record } = await this.ensureRecord(model, queryKey)
    await this.client.queryStore.update(record.id, {
      meta,
      updatedAt: this.client.now()
    })
  }

  async markAllApiStale() {
    const timestamp = this.client.now()
    await this.client.queryStore.updateWhere({}, (query) => ({
      apiStale: true,
      apiStatus: query.apiStatus === 'pending' ? 'idle' : query.apiStatus,
      updatedAt: timestamp
    }))
  }
}
