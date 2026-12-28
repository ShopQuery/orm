import {
  registerModel,
  registerModelColumns,
  registerModelRelations
} from '#/schema.js'
import type { ModelClass } from '#/base_model.js'
import type {
  ColumnDefinition,
  ColumnOptions,
  RelationDefinition,
  RelationOptions
} from '#/types.js'

const metadataSymbol = Symbol.for('Symbol.metadata')
if (!(Symbol as unknown as { metadata?: symbol }).metadata) {
  Object.defineProperty(Symbol, 'metadata', {
    value: metadataSymbol,
    configurable: true
  })
}

const metadataKey = Symbol('sq.local.decorator.metadata')

type DecoratorModelMetadata = {
  columns: Map<string, ColumnDefinition>
  relations: Map<string, RelationDefinition>
}

const metadataRecord = (target: object) =>
  target as Record<symbol, DecoratorModelMetadata | undefined>

const getOwnMetadata = (metadata: DecoratorMetadata) => {
  const record = metadataRecord(metadata)
  if (Object.prototype.hasOwnProperty.call(record, metadataKey)) {
    return record[metadataKey] as DecoratorModelMetadata
  }
  const own: DecoratorModelMetadata = {
    columns: new Map(),
    relations: new Map()
  }
  Object.defineProperty(record, metadataKey, {
    value: own,
    enumerable: false,
    configurable: true,
    writable: true
  })
  return own
}

const readOwnMetadata = (metadata: DecoratorMetadata | undefined) => {
  if (!metadata) return undefined
  const record = metadataRecord(metadata)
  if (!Object.prototype.hasOwnProperty.call(record, metadataKey))
    return undefined
  return record[metadataKey]
}

type FieldDecorator = (
  value: undefined,
  context: ClassFieldDecoratorContext
) => void

export const column = (options: ColumnOptions = {}): FieldDecorator => {
  return (_value, context) => {
    const property = String(context.name)
    getOwnMetadata(context.metadata).columns.set(property, {
      property,
      ...options
    })
  }
}

export const relation =
  (model: () => ModelClass, options: RelationOptions = {}): FieldDecorator =>
  (_value, context) => {
    const { mutateApi = false, ...columnOptions } = options
    const property = String(context.name)
    const metadata = getOwnMetadata(context.metadata)
    metadata.columns.set(property, { property, ...columnOptions })
    metadata.relations.set(property, { property, model, mutateApi })
  }

export const localModel = <Model extends ModelClass>(
  model: Model,
  context: ClassDecoratorContext
) => {
  const metadata = readOwnMetadata(context.metadata)
  if (metadata) {
    registerModelColumns(model, Array.from(metadata.columns.values()))
    registerModelRelations(model, Array.from(metadata.relations.values()))
  }
  context.addInitializer(() => {
    registerModel(model)
  })
  return model
}
