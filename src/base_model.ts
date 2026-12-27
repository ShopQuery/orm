import { BaseApi } from '~/base_api.js'
import { getLocalClient } from '~/client.js'
import type {
  ApiListOptions,
  BulkUpdateOptions,
  LocalCustomRequest,
  LocalRestClient,
  SyncState,
  UpdateOptions,
  WriteOptions
} from '~/types.js'
import {
  apiParams as buildApiParams,
  buildApiPayload as buildModelApiPayload,
  createApiPayload as createModelApiPayload,
  fromApi,
  markSynced as markModelSynced,
  toModel as createModel
} from '~/serialization.js'

export type ModelStatic = (new () => BaseModel) & {
  entity: string
  searchFields: string[]
  api: BaseApi<any>
}

export type ModelClass<Model extends BaseModel = BaseModel> = ModelStatic & {
  new (): Model
}

export class BaseModel {
  [key: string]: unknown

  id: string
  createdAt: string
  updatedAt: string
  syncState?: SyncState
  localUpdatedAt?: string
  lastSyncedAt?: string

  static readonly MAX_ATTEMPTS = 100
  static entity: string
  static searchFields: string[] = []
  static api = new BaseApi<any>('')

  static local<Model extends BaseModel>(this: ModelClass<Model>) {
    return getLocalClient().entity(this)
  }

  static create<Model extends BaseModel>(
    this: ModelClass<Model>,
    payload: Partial<Model>,
    options?: WriteOptions
  ) {
    return getLocalClient().entity(this).create(payload, options)
  }

  static bulkCreate<Model extends BaseModel>(
    this: ModelClass<Model>,
    payloads: Partial<Model>[],
    options?: WriteOptions
  ) {
    return getLocalClient().entity(this).bulkCreate(payloads, options)
  }

  static update<Model extends BaseModel>(
    this: ModelClass<Model>,
    id: string,
    patch: Partial<Model>,
    options?: UpdateOptions
  ) {
    return getLocalClient().entity(this).update(id, patch, options)
  }

  static bulkUpdate<Model extends BaseModel>(
    this: ModelClass<Model>,
    patches: (Partial<Model> & { id: string })[],
    options?: BulkUpdateOptions
  ) {
    return getLocalClient().entity(this).bulkUpdate(patches, options)
  }

  static remove<Model extends BaseModel>(
    this: ModelClass<Model>,
    id: string,
    options?: WriteOptions
  ) {
    return getLocalClient().entity(this).remove(id, options)
  }

  static custom<Model extends BaseModel>(
    this: ModelClass<Model>,
    operation: string,
    entityId: string,
    request: LocalCustomRequest
  ) {
    return getLocalClient().entity(this).custom(operation, entityId, request)
  }

  static get<Model extends BaseModel>(this: ModelClass<Model>, id: string) {
    return getLocalClient().entity(this).get(id)
  }

  static localShow<Model extends BaseModel>(
    this: ModelClass<Model>,
    id: string
  ) {
    return getLocalClient().entity(this).localShow(id)
  }

  static getMany<Model extends BaseModel>(
    this: ModelClass<Model>,
    ids: string[]
  ) {
    return getLocalClient().entity(this).getMany(ids)
  }

  static all<Model extends BaseModel>(this: ModelClass<Model>) {
    return getLocalClient().entity(this).all()
  }

  static localList<Model extends BaseModel>(
    this: ModelClass<Model>,
    queryKey: string
  ) {
    return getLocalClient().entity(this).localList(queryKey)
  }

  static fetchList<Model extends BaseModel>(
    this: ModelClass<Model>,
    options?: ApiListOptions
  ) {
    return getLocalClient().entity(this).fetchList(options)
  }

  static fetchShow<Model extends BaseModel>(
    this: ModelClass<Model>,
    id: string,
    params?: Record<string, unknown>
  ) {
    return getLocalClient().entity(this).fetchShow(id, params)
  }

  static apiList<Model extends BaseModel>(
    this: ModelClass<Model>,
    rest: LocalRestClient,
    options?: ApiListOptions
  ) {
    getLocalClient().setRest(rest)
    return getLocalClient().entity(this).fetchList(options)
  }

  static apiShow<Model extends BaseModel>(
    this: ModelClass<Model>,
    rest: LocalRestClient,
    id: string,
    params?: Record<string, unknown>
  ) {
    getLocalClient().setRest(rest)
    return getLocalClient().entity(this).fetchShow(id, params)
  }

  static saveFromApi<Model extends BaseModel>(
    this: ModelClass<Model>,
    payload: Partial<Model>
  ) {
    return getLocalClient().entity(this).saveFromApi(payload)
  }

  static locallyChangedAfter<Model extends BaseModel>(
    this: ModelClass<Model>,
    since: string
  ) {
    return getLocalClient().entity(this).locallyChangedAfter(since)
  }

  static fromApi<Model extends BaseModel>(
    this: ModelClass<Model>,
    payload: Partial<Model>,
    timestamp = getLocalClient().now()
  ) {
    return fromApi(this, payload, timestamp)
  }

  static toModel<Model extends BaseModel>(
    this: ModelClass<Model>,
    payload: Partial<Model>,
    timestamp = getLocalClient().now()
  ) {
    return createModel(this, payload, timestamp)
  }

  static createApiPayload<Model extends BaseModel>(
    this: ModelClass<Model>,
    row: Model
  ) {
    return createModelApiPayload(this, row)
  }

  static buildApiPayload<Model extends BaseModel>(
    this: ModelClass<Model>,
    row: Model,
    serialize?: (rowPayload: unknown) => Record<string, unknown>
  ) {
    return buildModelApiPayload(this, row, serialize)
  }

  static apiParams<Model extends BaseModel>(
    this: ModelClass<Model>,
    params?: Record<string, unknown>
  ) {
    return buildApiParams(this, params)
  }

  static markSynced<Model extends BaseModel>(
    row: Model,
    timestamp = getLocalClient().now()
  ) {
    return markModelSynced(row, timestamp)
  }

  static clearDb() {
    return getLocalClient().clear()
  }

  static invalidateQueries(
    entity: string,
    options?: { apiStale?: boolean; localStale?: boolean }
  ) {
    return getLocalClient().invalidateQueries(entity, options)
  }
}
