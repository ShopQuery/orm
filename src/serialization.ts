import { makeId } from '#/id.js'
import type { BaseModel, ModelClass } from '#/base_model.js'
import type { ColumnDefault, SyncState } from '#/types.js'
import { getColumns, getRelations } from '#/schema.js'

export const markSynced = <Model extends BaseModel>(
  row: Model,
  timestamp: string
) => {
  row.syncState = 'clean'
  row.lastSyncedAt = timestamp
  return row
}

export const createApiPayload = <Model extends BaseModel>(
  model: ModelClass<Model>,
  row: Model
) => {
  const {
    syncState: _syncState,
    localUpdatedAt: _localUpdatedAt,
    lastSyncedAt: _lastSyncedAt,
    deletedAt: _deletedAt,
    ...payload
  } = row

  for (const relation of getRelations(model)) {
    if (!relation.mutateApi) delete payload[relation.property]
  }

  return payload as Record<string, unknown>
}

export const buildApiPayload = <Model extends BaseModel>(
  model: ModelClass<Model>,
  row: Model,
  serialize?: (rowPayload: unknown) => Record<string, unknown>
) => {
  const payload = createApiPayload(model, row)
  return serialize ? serialize(payload) : payload
}

export const apiParams = <Model extends BaseModel>(
  model: ModelClass<Model>,
  params?: Record<string, unknown>
) => {
  const relationNames = getRelations(model).map(({ property }) => property)
  if (!relationNames.length) return params

  const value = params?.relations
  const existing = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : typeof value === 'string'
      ? [value]
      : []

  return {
    ...params,
    relations: Array.from(new Set([...existing, ...relationNames]))
  }
}

const resolveDefault = <Model>(
  value: ColumnDefault<Model>,
  row: Partial<Model>
) => {
  const resolved = typeof value === 'function' ? value(row) : value
  if (!resolved || typeof resolved !== 'object') return resolved
  return structuredClone(resolved)
}

export const applyDefaults = <Model extends BaseModel>(
  model: ModelClass<Model>,
  payload: Partial<Model>
) => {
  const row = { ...payload } as Partial<Model>
  const record = row as Record<string, unknown>

  for (const column of getColumns(model)) {
    if (!('default' in column) || record[column.property] !== undefined)
      continue

    record[column.property] = resolveDefault(column.default, row)
  }

  return row
}

export const toModel = <Model extends BaseModel>(
  model: ModelClass<Model>,
  payload: Partial<Model>,
  timestamp: string
): Model => {
  const row = applyDefaults(model, payload)

  return Object.assign(new model(), {
    ...row,
    id: row.id ?? makeId(),
    createdAt: row.createdAt ?? timestamp,
    updatedAt: timestamp,
    localUpdatedAt: timestamp,
    syncState: 'dirty' as SyncState
  }) as unknown as Model
}

export const fromApi = <Model extends BaseModel>(
  model: ModelClass<Model>,
  payload: Partial<Model>,
  timestamp: string
): Model => {
  return Object.assign(
    new model(),
    applyDefaults(model, {
      ...payload,
      syncState: 'clean',
      lastSyncedAt: timestamp
    })
  ) as unknown as Model
}
