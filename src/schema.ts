import { BaseApi } from './base_api.js'
import type { ModelClass, ModelStatic } from './base_model.js'
import type {
  ColumnDefinition,
  LocalSchema,
  LocalStoreSchema,
  RelationDefinition
} from './types.js'

const BASE_COLUMNS: ColumnDefinition[] = [
  { property: 'id', primary: true },
  { property: 'createdAt', index: true },
  { property: 'updatedAt', index: true },
  { property: 'syncState', index: true },
  { property: 'localUpdatedAt' },
  { property: 'lastSyncedAt' }
]

const columnsByModel = new WeakMap<Function, Map<string, ColumnDefinition>>()
const relationsByModel = new WeakMap<
  Function,
  Map<string, RelationDefinition>
>()
const modelsByEntity = new Map<string, ModelClass>()

const ensureColumns = (model: Function) => {
  let columns = columnsByModel.get(model)
  if (columns) return columns
  columns = new Map()
  columnsByModel.set(model, columns)
  return columns
}

export const registerColumn = (model: Function, column: ColumnDefinition) => {
  ensureColumns(model).set(column.property, column)
}

export const registerModelColumns = (
  model: Function,
  columns: ColumnDefinition[]
) => {
  columnsByModel.set(
    model,
    new Map(columns.map((column) => [column.property, column]))
  )
}

export const registerRelation = (
  model: Function,
  relation: RelationDefinition
) => {
  let relations = relationsByModel.get(model)
  if (!relations) {
    relations = new Map()
    relationsByModel.set(model, relations)
  }
  relations.set(relation.property, relation)
}

export const registerModelRelations = (
  model: Function,
  relations: RelationDefinition[]
) => {
  relationsByModel.set(
    model,
    new Map(relations.map((relation) => [relation.property, relation]))
  )
}

export const registerModel = (model: ModelStatic) => {
  const hasOwnApi = Object.prototype.hasOwnProperty.call(model, 'api')
  if (!hasOwnApi || !model.api.endpoint) model.api = new BaseApi(model.entity)
  modelsByEntity.set(model.entity, model as ModelClass)
}

export const getModel = (entity: string) => modelsByEntity.get(entity)

export const getModels = () => Array.from(modelsByEntity.values())

const chainFor = (model: Function) => {
  const chain: Function[] = []
  let current = model
  while (current && current.name) {
    chain.unshift(current)
    current = Object.getPrototypeOf(current)
  }
  return chain
}

export const getColumns = (model: Function) => {
  const columns = new Map<string, ColumnDefinition>()
  for (const column of BASE_COLUMNS) columns.set(column.property, column)

  for (const item of chainFor(model)) {
    columnsByModel.get(item)?.forEach((column) => {
      columns.set(column.property, column)
    })
  }

  return Array.from(columns.values())
}

export const getRelations = (model: Function) => {
  const relations = new Map<string, RelationDefinition>()

  for (const item of chainFor(model)) {
    relationsByModel.get(item)?.forEach((relation) => {
      relations.set(relation.property, relation)
    })
  }

  return Array.from(relations.values())
}

export const buildLocalSchema = (
  models: ModelClass[] = getModels(),
  version = 16
): LocalSchema => {
  const stores: Record<string, LocalStoreSchema> = {
    blobs: {
      autoIncrement: true,
      indexes: ['type', 'status', 'updatedAt'],
      unique: ['path']
    },
    outbox: {
      indexes: [
        'entity',
        'entityId',
        'operation',
        'status',
        'createdAt',
        'updatedAt'
      ],
      compound: [['operation', 'entity', 'entityId']]
    },
    queries: {
      indexes: [
        'entity',
        'keyHash',
        'apiStale',
        'localStale',
        'apiStatus',
        'localStatus',
        'updatedAt'
      ]
    },
    snapshots: { indexes: ['updatedAt'] }
  }

  for (const model of models) {
    const indexes: string[] = []
    for (const { index, primary, property } of getColumns(model)) {
      if (index && !primary) indexes.push(property)
    }
    stores[model.entity] = { indexes }
  }

  return { version, stores }
}
