import { describe, expect, it, vi } from 'vitest'
import {
  TestApi,
  createTestClient,
  defineTestModel,
  deferred
} from './helpers.js'

const entityName = (prefix: string) =>
  `${prefix}_${Math.random().toString(36).slice(2)}`

describe('Outbox syncing', () => {
  it('prefixes custom operations and sends them through the injected rest transport', async () => {
    const request = vi.fn(async () => ({ data: { id: 't1' } }))
    const api = new TestApi()
    const Model = defineTestModel(entityName('custom'), { api })
    const { client } = createTestClient([Model], {
      rest: { request, delete: vi.fn() }
    })
    const entity = client.entity(Model)
    const row = await entity.create(
      { id: 't1', title: 'local' },
      { mode: 'local' }
    )

    await entity.custom('thread_accounts', 't1', {
      method: 'POST',
      url: 'threads/t1/customers',
      data: { customerId: 'c1' }
    })
    await client.outbox.syncPending()

    expect(request).toHaveBeenCalledWith(
      'POST',
      'threads/t1/customers',
      { customerId: 'c1' },
      undefined
    )
    const entries = await client.outboxStore.query()
    expect(entries).toHaveLength(0)
    const stored = await entity.get(row.id)
    expect(stored).toMatchObject({
      id: 't1',
      title: 'local',
      syncState: 'clean'
    })
    expect(stored).not.toHaveProperty('config')
    expect(stored).not.toHaveProperty('status')
  })

  it('does not process the same pending entry twice under concurrent syncs', async () => {
    const api = new TestApi()
    const gate = deferred<unknown>()
    let calls = 0
    api.handlers.create = async () => {
      calls += 1
      await gate.promise
      return { id: '1', title: 'once' }
    }
    const Model = defineTestModel(entityName('concurrent'), { api })
    const { client } = createTestClient([Model])
    await client.outbox.enqueue(Model, 'create', '1', {
      id: '1',
      title: 'once'
    })

    const first = client.outbox.syncPending()
    const second = client.outbox.syncPending()
    gate.resolve(undefined)
    await Promise.all([first, second])

    expect(calls).toBe(1)
    expect(await client.outboxStore.query()).toHaveLength(0)
  })

  it('deletes the blocked duplicate entry without syncing it after a failure', async () => {
    const api = new TestApi()
    let calls = 0
    api.handlers.update = async () => {
      calls += 1
      throw new Error('reject')
    }
    const Model = defineTestModel(entityName('blocked'), { api })
    const { client, clock } = createTestClient([Model])
    const entity = client.entity(Model)
    await entity.create({ id: '1', title: 'initial' }, { mode: 'local' })

    await client.outbox.enqueue(Model, 'update', '1', { id: '1', title: 'a' })
    clock.advance(1000)
    await client.outbox.enqueue(Model, 'update', '1', { id: '1', title: 'b' })
    await client.outbox.syncPending()

    expect(calls).toBe(1)
    const entries = await client.outboxStore.query()
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      status: 'failed',
      entityId: '1',
      payload: { title: 'a' }
    })
  })

  it('reconciles server rows and does not overwrite newer local edits', async () => {
    const api = new TestApi()
    api.handlers.update = async (_id: string, payload: any) => ({
      ...payload,
      title: 'server title',
      count: 9
    })
    const Model = defineTestModel(entityName('reconcile'), { api })
    const { client } = createTestClient([Model])
    const entity = client.entity(Model)
    await entity.create({ id: '1', title: 'initial' }, { mode: 'local' })

    await client.outbox.enqueue(Model, 'update', '1', {
      id: '1',
      title: 'client'
    })
    await client.outbox.syncPending()
    expect(await entity.get('1')).toMatchObject({
      title: 'server title',
      count: 9,
      syncState: 'clean'
    })
  })

  it('skips cleaning when a newer local edit exists during the api request', async () => {
    const api = new TestApi()
    const gate = deferred<Record<string, unknown>>()
    const started = deferred<void>()
    let calls = 0
    api.handlers.update = async (_id: string, payload: any) => {
      calls += 1
      if (calls === 1) {
        started.resolve()
        return gate.promise
      }
      return { ...payload, id: '1', title: 'newer' }
    }
    const Model = defineTestModel(entityName('newer_edit'), { api })
    const { client, clock } = createTestClient([Model])
    const entity = client.entity(Model)
    await entity.create({ id: '1', title: 'initial' }, { mode: 'local' })

    await client.outbox.enqueue(Model, 'update', '1', {
      id: '1',
      title: 'older'
    })
    const firstSync = client.outbox.syncPending()
    await started.promise
    clock.advance(1000)
    await entity.update('1', { title: 'newer' })
    gate.resolve({ id: '1', title: 'older' })
    await firstSync
    await client.outbox.syncPending()

    expect(calls).toBeGreaterThanOrEqual(2)
    expect((await entity.get('1'))?.title).toBe('newer')
    expect(await client.outboxStore.query()).toHaveLength(0)
  })

  it('marks bulk rows clean and merges bulk responses', async () => {
    const api = new TestApi()
    api.handlers.bulkCreate = async (_payload: any) => [
      { id: '1', title: 'server 1' },
      { id: '2', title: 'server 2' }
    ]
    const Model = defineTestModel(entityName('bulk_sync'), { api })
    const { client } = createTestClient([Model])
    const entity = client.entity(Model)

    await entity.bulkCreate([
      { id: '1', title: 'one' },
      { id: '2', title: 'two' }
    ])
    await client.outbox.syncPending()
    expect(await entity.getMany(['1', '2'])).toEqual([
      expect.objectContaining({
        id: '1',
        title: 'server 1',
        syncState: 'clean'
      }),
      expect.objectContaining({
        id: '2',
        title: 'server 2',
        syncState: 'clean'
      })
    ])
  })

  it('reports errors with outbox context and keeps failed entry details', async () => {
    const api = new TestApi()
    api.handlers.create = async () => {
      throw new Error('network down')
    }
    const reporter = vi.fn()
    const Model = defineTestModel(entityName('report_fail'), { api })
    const { client, clock } = createTestClient([Model], { reporter })

    await entity(client, Model).create({ id: '1', title: 'x' })
    await client.outbox.syncPending()
    const entry = (await client.outboxStore.query())[0]
    expect(entry).toMatchObject({
      status: 'failed',
      attempts: 1,
      lastError: 'network down',
      updatedAt: clock.now()
    })
    expect(reporter).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        entity: Model.entity,
        operation: 'create',
        payload: expect.any(Array)
      })
    )
  })

  it('tracks pending deletes and clears them when a creating row reuses the id', async () => {
    const api = new TestApi()
    api.handlers.delete = async () => {
      throw new Error('offline')
    }
    const Model = defineTestModel(entityName('tombstone'), { api })
    const { client } = createTestClient([Model])
    const entity = client.entity(Model)

    await entity.remove('1')
    await client.outbox.syncPending()
    expect(await client.outbox.isPendingDelete(Model.entity, '1')).toBe(true)
    expect((await client.outbox.pendingDeletes(Model.entity)).has('1')).toBe(
      true
    )

    api.handlers.create = async (payload: any) => payload
    await entity.create({ id: '1', title: 'recreated' })
    await client.outbox.syncPending()
    expect(await client.outbox.isPendingDelete(Model.entity, '1')).toBe(false)
    expect(await entity.get('1')).toMatchObject({ title: 'recreated' })
  })
})

const entity = (
  client: ReturnType<typeof createTestClient>['client'],
  model: any
) => client.entity(model)
