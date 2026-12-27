import { describe, expect, it } from 'vitest'
import { BaseApi } from '../src/base_api.js'
import { BaseModel } from '../src/base_model.js'
import { column, localModel, relation } from '../src/decorators.js'
import {
  apiParams,
  applyDefaults,
  buildApiPayload,
  createApiPayload,
  fromApi,
  markSynced,
  toModel
} from '../src/serialization.js'
import {
  buildLocalSchema,
  getColumns,
  getModel,
  getModels,
  getRelations
} from '../src/schema.js'
import { defineTestModel } from './helpers.js'

describe('standard decorators and schema metadata', () => {
  it('registers model metadata, columns and relations', () => {
    @localModel
    class Child extends BaseModel {
      static override entity = 'children'
      static override searchFields = ['name']

      @column({ default: 'child', search: true })
      name: string
    }

    const api = new BaseApi('widgets')
    const Model = defineTestModel('widgets', {
      api,
      columns: { status: { index: true, default: 'active' } },
      relations: {
        children: { model: () => Child, default: () => [], mutateApi: true }
      }
    })

    expect(Model.entity).toBe('widgets')
    expect(Model.searchFields).toEqual(['title'])
    expect(Model.api).toBe(api)
    expect(getModel('widgets')).toBe(Model)
    expect(getModels()).toContain(Model)

    const columns = getColumns(Model)
    expect(columns.map((item) => item.property)).toEqual(
      expect.arrayContaining([
        'id',
        'createdAt',
        'updatedAt',
        'syncState',
        'title',
        'count',
        'status',
        'children'
      ])
    )
    expect(columns.find((item) => item.property === 'status')).toMatchObject({
      index: true,
      default: 'active'
    })
    const relations = getRelations(Model)
    expect(relations).toEqual([
      expect.objectContaining({ property: 'children', mutateApi: true })
    ])
    expect(relations[0]?.model()).toBe(Child)
  })

  it('creates a default endpoint api when the model has no api endpoint', () => {
    @localModel
    class Custom extends BaseModel {
      static override entity = 'customs'
      static override api = new BaseApi('')
    }
    expect(Custom.api.endpoint).toBe('customs')
  })

  it('inherits columns and relations from parent classes', () => {
    @localModel
    class Parent extends BaseModel {
      static override entity = 'parents'

      @column({ default: 1 })
      a: number
    }

    @localModel
    class Child extends Parent {
      static override entity = 'children'

      @column({ default: 2 })
      override a = 1

      @column({ default: 3 })
      b: number
    }

    const columns = getColumns(Child)
    expect(columns.find((column) => column.property === 'a')?.default).toBe(2)
    expect(columns.find((column) => column.property === 'b')?.default).toBe(3)
  })

  it('captures column and relation metadata with standard decorators', () => {
    @localModel
    class Related extends BaseModel {
      static override entity = 'related'
    }

    @localModel
    class Legacy extends BaseModel {
      static override entity = 'legacy_items'

      @column({ index: true, default: 'x' })
      name: string

      @relation(() => Related, { default: null, mutateApi: true })
      related: Related | null
    }

    expect(getModel('legacy_items')).toBe(Legacy)
    expect(getColumns(Legacy).find((item) => item.property === 'name')).toEqual(
      expect.objectContaining({ property: 'name', index: true, default: 'x' })
    )
    expect(getRelations(Legacy)).toEqual([
      expect.objectContaining({ property: 'related', mutateApi: true })
    ])
  })

  it('builds a driver-neutral schema for internal and model stores', () => {
    const Model = defineTestModel('schema_widgets')
    const schema = buildLocalSchema([Model], 42)

    expect(schema.version).toBe(42)
    expect(schema.stores.blobs).toMatchObject({
      autoIncrement: true,
      unique: ['path']
    })
    expect(schema.stores.outbox?.compound).toEqual([
      ['operation', 'entity', 'entityId']
    ])
    expect(schema.stores.queries?.indexes).toContain('entity')
    expect(schema.stores.snapshots?.indexes).toEqual(['updatedAt'])
    expect(schema.stores.schema_widgets?.indexes).toEqual(
      expect.arrayContaining(['createdAt', 'updatedAt', 'syncState', 'count'])
    )
  })
})

describe('serialization and defaults', () => {
  it('applies defaults including function and cloned object defaults', () => {
    @localModel
    class Related extends BaseModel {
      static override entity = 'rel'
    }
    const Model = defineTestModel('defaults', {
      columns: {
        list: { default: () => [] },
        derived: { default: (row: Record<string, unknown>) => row.count }
      },
      relations: { child: { model: () => Related, default: null } }
    })

    const first = applyDefaults(Model, { count: 3 })
    const second = applyDefaults(Model, { count: 4 })
    expect(first.title).toBe('')
    expect(first.count).toBe(3)
    expect(first.derived).toBe(3)
    expect(first.extra).toEqual({})
    expect(first.child).toBeNull()
    expect(first.list).not.toBe(second.list)
    expect(applyDefaults(Model, { title: 'kept' }).title).toBe('kept')
  })

  it('builds dirty models and clean api rows', () => {
    const clock = '2026-01-01T00:00:00.000Z'
    const Model = defineTestModel('model_rows')
    const row = toModel(Model, { title: 'hi' }, clock)
    const apiRow = fromApi(Model, { id: 'a', title: 'from api' }, clock)

    expect(row).toBeInstanceOf(Model)
    expect(row.id).toBeTruthy()
    expect(row.createdAt).toBe(clock)
    expect(row.updatedAt).toBe(clock)
    expect(row.localUpdatedAt).toBe(clock)
    expect(row.syncState).toBe('dirty')
    expect(row.count).toBe(0)

    expect(apiRow).toBeInstanceOf(Model)
    expect(apiRow.id).toBe('a')
    expect(apiRow.syncState).toBe('clean')
    expect(apiRow.lastSyncedAt).toBe(clock)

    const reused = toModel(
      Model,
      { id: 'fixed', createdAt: 'earlier', title: 'again' },
      clock
    )
    expect(reused.id).toBe('fixed')
    expect(reused.createdAt).toBe('earlier')

    expect(markSynced(row, 'later')).toBe(row)
    expect(row.syncState).toBe('clean')
    expect(row.lastSyncedAt).toBe('later')
  })

  it('strips sync fields and non-mutating relations from api payloads', () => {
    @localModel
    class Other extends BaseModel {
      static override entity = 'other'
    }
    const Model = defineTestModel('payloads', {
      relations: {
        editable: { model: () => Other, default: () => [], mutateApi: true },
        readonly: { model: () => Other, default: () => [] }
      }
    })
    const row = toModel(
      Model,
      {
        id: 'w1',
        title: 'Widget',
        editable: [{ id: '1' }],
        readonly: [{ id: '2' }]
      },
      '2026-01-01T00:00:00.000Z'
    )

    const payload = createApiPayload(Model, row)
    expect(payload).not.toHaveProperty('syncState')
    expect(payload).not.toHaveProperty('localUpdatedAt')
    expect(payload).not.toHaveProperty('lastSyncedAt')
    expect(payload).not.toHaveProperty('deletedAt')
    expect(payload).toHaveProperty('editable')
    expect(payload).not.toHaveProperty('readonly')

    const built = buildApiPayload(Model, row, (payload) => ({
      ...(payload as Record<string, unknown>),
      custom: true
    }))
    expect(built.custom).toBe(true)
  })

  it('merges relation params for models with relations', () => {
    @localModel
    class Other extends BaseModel {
      static override entity = 'params_other'
    }
    const Plain = defineTestModel('plain_params')
    const params = { page: 2 }
    expect(apiParams(Plain, params)).toBe(params)

    const Related = defineTestModel('related_params', {
      relations: { other: { model: () => Other, default: null } }
    })
    expect(apiParams(Related)).toEqual({ relations: ['other'] })
    expect(apiParams(Related, { relations: ['existing', 'existing'] })).toEqual(
      { relations: ['existing', 'other'] }
    )
    expect(apiParams(Related, { relations: 'single' })).toEqual({
      relations: ['single', 'other']
    })
  })
})
