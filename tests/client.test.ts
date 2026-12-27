import { describe, expect, it, vi } from 'vitest'
import { createLocalClient } from '../src/client.js'
import { DexieDriver } from '../src/dexie_driver.js'
import { MemoryDriver } from '../src/memory_driver.js'
import { resolveQueryKey, serializeQueryKey } from '../src/query_key.js'
import { TestApi, defineTestModel, createTestClient } from './helpers.js'

const entityName = (prefix: string) =>
  `${prefix}_${Math.random().toString(36).slice(2)}`

describe('Query key serialization', () => {
  it('resolves refs, getters, arrays and nested objects', () => {
    const ref = { value: 'ref' }
    const value = { a: ['x', ref, () => 'getter'], nested: { b: ref, c: 2 } }
    expect(resolveQueryKey(value)).toEqual({
      a: ['x', 'ref', 'getter'],
      nested: { b: 'ref', c: 2 }
    })
    expect(serializeQueryKey(value)).toBe(
      JSON.stringify({ a: ['x', 'ref', 'getter'], nested: { b: 'ref', c: 2 } })
    )
  })
})

describe('SnapshotCache', () => {
  it('stores, reads and clears snapshots by key', async () => {
    const Model = defineTestModel(entityName('snapshot'))
    const { client, clock } = createTestClient([Model])
    await client.snapshots.set('a', { value: 1 })
    expect(await client.snapshots.get('a')).toEqual({ value: 1 })

    clock.advance(1000)
    await client.snapshots.setForKey(['products', { page: 2 }], ['row'])
    expect(
      await client.snapshots.get(serializeQueryKey(['products', { page: 2 }]))
    ).toEqual(['row'])

    await client.snapshots.delete('a')
    expect(await client.snapshots.get('a')).toBeUndefined()
    await client.snapshots.clear()
    expect(
      await client.snapshots.get(serializeQueryKey(['products', { page: 2 }]))
    ).toBeUndefined()
  })
})

describe('LocalClient', () => {
  it('requires a rest transport before mutations can use it', async () => {
    const Model = defineTestModel(entityName('rest_missing'))
    const driver = new MemoryDriver()
    const client = createLocalClient({ driver, models: [Model] })
    expect(client.hasRest).toBe(false)
    expect(() => client.rest).toThrow('rest transport')
    const rest = { get: vi.fn() } as any
    client.setRest(rest)
    expect(client.hasRest).toBe(true)
    expect(client.rest).toBe(rest)
  })

  it('invalidates queries by entity and invalidates related model queries', async () => {
    const Other = defineTestModel(entityName('related'))
    const Model = defineTestModel(entityName('invalidation'), {
      relations: { other: { model: () => Other, default: null } }
    })
    const { client, clock } = createTestClient([Model, Other])
    await client.queryCache.ensureRecord(Model, ['a'])
    await client.queryCache.ensureRecord(Other, ['b'])

    clock.advance(1000)
    await client.invalidateQueries(Model.entity, { apiStale: true })
    let modelRecord = (await client.queryCache.ensureRecord(Model, ['a']))
      .record
    let otherRecord = (await client.queryCache.ensureRecord(Other, ['b']))
      .record
    expect(modelRecord).toMatchObject({
      apiStale: true,
      localStale: true,
      updatedAt: clock.now()
    })
    expect(otherRecord.localStale).toBe(true)

    await client.queryStore.update(JSON.stringify([Other.entity, 'b']), {
      localStale: false,
      apiStale: false
    })
    await client.queryStore.update(JSON.stringify([Model.entity, 'a']), {
      localStale: false,
      apiStale: false
    })
    clock.advance(1000)
    await client.invalidateRelatedQueries(Model)
    otherRecord = (await client.queryCache.ensureRecord(Other, ['b'])).record
    modelRecord = (await client.queryCache.ensureRecord(Model, ['a'])).record
    expect(otherRecord).toMatchObject({ apiStale: true, localStale: false })
    expect(modelRecord).toMatchObject({ apiStale: false, localStale: false })
  })

  it('clears all stores and reports errors through the injected reporter', async () => {
    const reporter = vi.fn()
    const Model = defineTestModel(entityName('clear'))
    const { client } = createTestClient([Model], { reporter })
    const entity = client.entity(Model)
    await entity.create({ id: '1', title: 'one' }, { mode: 'local' })
    await client.snapshots.set('snap', 1)
    await client.queryCache.ensureRecord(Model, ['a'])
    await client.outbox.enqueue(Model, 'update', '1', { id: '1' })

    await client.clear()
    expect(await entity.get('1')).toBeNull()
    expect(await client.snapshots.get('snap')).toBeUndefined()
    expect(await client.queryStore.query()).toEqual([])
    expect(await client.outboxStore.query()).toEqual([])
    expect(reporter).not.toHaveBeenCalled()
  })

  it('keeps pending delete tombstones across a Dexie client reload', async () => {
    const databaseName = `sq_reload_${Date.now()}_${Math.random()}`
    const api = new TestApi()
    api.handlers.delete = async () => {
      throw new Error('offline')
    }
    api.handlers.list = async () => ({
      data: [{ id: '1', title: 'server' }],
      meta: {
        total: 1,
        perPage: 10,
        currentPage: 1,
        firstPage: 1,
        lastPage: 1
      }
    })
    const Model = defineTestModel(entityName('reload'), { api })
    const driver1 = new DexieDriver(databaseName)
    const rest = {
      delete: async () => {
        throw new Error('offline')
      },
      request: async () => ({ data: null }),
      get: async () => ({ data: { data: [], meta: undefined } }),
      post: async () => ({ data: null }),
      put: async () => ({ data: null })
    }
    const client1 = createLocalClient({
      driver: driver1,
      models: [Model],
      reporter: () => {}
    })
    client1.setRest(rest as any)
    await client1.ready
    const entity1 = client1.entity(Model)
    await entity1.create({ id: '1', title: 'one' }, { mode: 'local' })
    await entity1.remove('1')
    await client1.outbox.syncPending()
    expect(await client1.outbox.isPendingDelete(Model.entity, '1')).toBe(true)
    await client1.close()

    const client2 = createLocalClient({
      driver: new DexieDriver(databaseName),
      models: [Model],
      reporter: () => {}
    })
    client2.setRest({
      ...rest,
      get: async () => ({
        data: {
          data: [{ id: '1', title: 'server' }],
          meta: {
            total: 1,
            perPage: 10,
            currentPage: 1,
            firstPage: 1,
            lastPage: 1
          }
        }
      })
    } as any)
    await client2.ready
    const entity2 = client2.entity(Model)
    expect(await entity2.get('1')).toBeNull()
    expect(await client2.outbox.isPendingDelete(Model.entity, '1')).toBe(true)

    const row = await entity2.fetchList({ queryKey: ['after-reload'] })
    expect(row.data).toEqual([])
    expect(await entity2.get('1')).toBeNull()
    await client2.close()
  })
})
