import { describe, expect, it, vi } from 'vitest'
import type { Primitive } from '../src/types.js'
import { LocalQueryController } from '../src/query_controller.js'
import { createTestClient, defineTestModel } from './helpers.js'

const entityName = (prefix: string) =>
  `${prefix}_${Math.random().toString(36).slice(2)}`

describe('QueryCache and LocalQueryController', () => {
  it('resolves identity from refs, getters and strings', async () => {
    const entity = entityName('identity')
    const Model = defineTestModel(entity)
    const { client } = createTestClient([Model])
    const refPart = { value: 'one' } as { value: Primitive }
    const identity = client.queryCache.identity(Model, [
      'fixed',
      refPart,
      () => 3
    ])
    expect(identity.key).toEqual([entity, 'fixed', 'one', 3])
    expect(identity.id).toBe(JSON.stringify([entity, 'fixed', 'one', 3]))
    expect(identity.keyHash).toBe(identity.id)
  })

  it('creates and reuses query records, saving meta with or without pagination', async () => {
    const Model = defineTestModel(entityName('records'))
    const { client, clock } = createTestClient([Model])

    const first = await client.queryCache.ensureRecord(Model, ['a'])
    expect(first.isNew).toBe(true)
    expect(first.record).toMatchObject({
      entity: Model.entity,
      apiStale: true,
      localStale: true,
      apiStatus: 'idle',
      localStatus: 'idle'
    })

    const existing = await client.queryCache.ensureRecord(Model, ['a'])
    expect(existing.isNew).toBe(false)

    await client.queryCache.saveMeta(Model, ['a'], {
      ids: ['1', '2'],
      pagination: {
        total: 2,
        perPage: 10,
        currentPage: 1,
        firstPage: 1,
        lastPage: 1
      }
    })
    expect((await client.queryStore.get(first.record.id))?.meta).toEqual({
      ids: ['1', '2'],
      pagination: {
        total: 2,
        perPage: 10,
        currentPage: 1,
        firstPage: 1,
        lastPage: 1
      }
    })

    clock.advance(1000)
    await client.queryCache.saveMeta(Model, ['a'], { ids: ['1'] })
    expect((await client.queryStore.get(first.record.id))?.meta).toEqual({
      ids: ['1']
    })

    clock.advance(1000)
    await client.queryCache.markAllApiStale()
    const record = await client.queryStore.get(first.record.id)
    expect(record?.apiStale).toBe(true)
    expect(record?.updatedAt).toBe(clock.now())
  })

  it('runs initial local query and respects skipApi', async () => {
    const Model = defineTestModel(entityName('run_initial'))
    const { client } = createTestClient([Model])
    const entity = client.entity(Model)
    const apiFn = vi.fn(async () => ({ data: [], meta: undefined }))
    const localFn = vi.fn(async () => ['local'])

    const controller = new LocalQueryController(
      client,
      entity,
      ['key'],
      apiFn,
      localFn
    )
    expect(await controller.runInitial(true)).toEqual(['local'])
    expect(apiFn).not.toHaveBeenCalled()
    expect(localFn).toHaveBeenCalledWith(entity)

    const secondController = new LocalQueryController(
      client,
      entity,
      ['key2'],
      apiFn,
      localFn
    )
    expect(await secondController.runInitial()).toEqual(['local'])
    expect(apiFn).toHaveBeenCalledTimes(1)
    const record = await secondController.record()
    expect(record).toMatchObject({
      localStatus: 'success',
      apiStatus: 'success',
      apiStale: false,
      localStale: false
    })
  })

  it('keeps local data stale and records errors when local or api fails', async () => {
    const Model = defineTestModel(entityName('errors'))
    const { client, clock } = createTestClient([Model])
    const entity = client.entity(Model)

    const localController = new LocalQueryController(
      client,
      entity,
      ['local-error'],
      async () => ({ data: [] }),
      async () => {
        throw new Error('local boom')
      }
    )
    await localController.ensureRecord()
    await expect(localController.local()).rejects.toThrow('local boom')
    let record = await localController.record()
    expect(record).toMatchObject({
      localStatus: 'error',
      localError: 'local boom',
      localStale: true
    })

    const apiController = new LocalQueryController(
      client,
      entity,
      ['api-error'],
      async () => {
        throw new Error('api boom')
      },
      async () => []
    )
    await apiController.ensureRecord()
    await expect(apiController.refreshApi()).rejects.toThrow('api boom')
    record = await apiController.record()
    expect(record).toMatchObject({
      apiStatus: 'error',
      apiError: 'api boom',
      apiStale: true
    })

    await apiController.refreshApi().catch(() => undefined)
    clock.advance(1000)
    await apiController.markLocalStale()
    expect((await apiController.record())?.localStale).toBe(true)
  })

  it('marks api stale even when the record did not exist yet', async () => {
    const Model = defineTestModel(entityName('stale_missing'))
    const { client } = createTestClient([Model])
    const entity = client.entity(Model)
    const controller = new LocalQueryController(
      client,
      entity,
      ['missing'],
      async () => null,
      async () => []
    )
    await controller.markApiStale()
    expect((await controller.record())?.apiStale).toBe(true)
  })
})
