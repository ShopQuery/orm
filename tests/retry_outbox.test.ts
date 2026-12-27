import { describe, expect, it, vi } from 'vitest'
import { RetryOutbox } from '../src/retry_outbox.js'
import { TestApi, createTestClient, defineTestModel } from './helpers.js'

const entityName = (prefix: string) =>
  `${prefix}_${Math.random().toString(36).slice(2)}`

describe('RetryOutbox', () => {
  it('recovers stuck syncing entries and drains pending entries on tick', async () => {
    const api = new TestApi()
    api.handlers.update = async (_id: string, payload: any) => payload
    const Model = defineTestModel(entityName('retry_recover'), { api })
    const { client, clock } = createTestClient([Model])
    const entity = client.entity(Model)
    await entity.create({ id: '1', title: 'initial' }, { mode: 'local' })

    await client.outboxStore.put({
      id: 'stuck',
      entity: Model.entity,
      entityId: '1',
      operation: 'update',
      payload: { id: '1', title: 'recovered' },
      attempts: 1,
      status: 'syncing',
      createdAt: clock.now(),
      updatedAt: clock.now()
    })

    const retrier = new RetryOutbox(client)
    await retrier.tick()
    expect(await client.outboxStore.query()).toHaveLength(0)
    expect((await entity.get('1'))?.title).toBe('recovered')
  })

  it('retries failed entries only after exponential backoff', async () => {
    const api = new TestApi()
    let calls = 0
    api.handlers.create = async (payload: any) => {
      calls += 1
      if (calls === 1) throw new Error('fail')
      return payload
    }
    const Model = defineTestModel(entityName('retry_backoff'), { api })
    const { client, clock } = createTestClient([Model])
    const entity = client.entity(Model)
    await entity.create({ id: '1', title: 'x' })
    await client.outbox.syncPending()
    expect(calls).toBe(1)

    const retrier = new RetryOutbox(client)
    await retrier.tick()
    expect(calls).toBe(1)
    clock.advance(999)
    await retrier.tick()
    expect(calls).toBe(1)
    clock.advance(1)
    await retrier.tick()
    expect(calls).toBe(2)
    expect(await client.outboxStore.query()).toHaveLength(0)
    expect((await entity.get('1'))?.syncState).toBe('clean')
  })

  it('discards stale failed entries after three days', async () => {
    const api = new TestApi()
    api.handlers.create = async () => {
      throw new Error('fail')
    }
    const Model = defineTestModel(entityName('retry_stale'), { api })
    const { client, clock } = createTestClient([Model])
    await client.entity(Model).create({ id: '1', title: 'x' })
    await client.outbox.syncPending()
    expect(await client.outboxStore.query()).toHaveLength(1)

    clock.advance(3 * 24 * 60 * 60 * 1000 + 1)
    const retrier = new RetryOutbox(client)
    await retrier.tick()
    expect(await client.outboxStore.query()).toHaveLength(0)
  })

  it('never auto retries entries that reached MAX_ATTEMPTS', async () => {
    const api = new TestApi()
    api.handlers.update = async (_id: string, payload: any) => payload
    const Model = defineTestModel(entityName('retry_max'), { api })
    const { client, clock } = createTestClient([Model])
    await client.outboxStore.put({
      id: 'entry',
      entity: Model.entity,
      entityId: '1',
      operation: 'update',
      payload: { id: '1', title: 'x' },
      attempts: 100,
      status: 'failed',
      createdAt: clock.now(),
      updatedAt: clock.now()
    })
    clock.advance(10 * 60 * 1000)
    await new RetryOutbox(client).tick()
    expect(await client.outboxStore.get('entry')).toBeDefined()

    // Manual retry still works and clears the entry on success.
    await new RetryOutbox(client).retryNow('entry')
    expect(await client.outboxStore.get('entry')).toBeUndefined()
  })

  it('still clears the running flag when a tick throws', async () => {
    const Model = defineTestModel(entityName('retry_throw'))
    const { client } = createTestClient([Model])
    const retrier = new RetryOutbox(client)
    const spy = vi
      .spyOn(client.outbox, 'syncPending')
      .mockRejectedValueOnce(new Error('boom'))
    await expect(retrier.tick()).rejects.toThrow('boom')
    spy.mockRestore()
    await expect(retrier.tick()).resolves.toBeUndefined()
  })

  it('retries now, discards entries and handles missing entries', async () => {
    const api = new TestApi()
    let fail = true
    api.handlers.update = async (_id: string, payload: any) => {
      if (fail) throw new Error('fail')
      return payload
    }
    const Model = defineTestModel(entityName('retry_manual'), { api })
    const { client, clock } = createTestClient([Model])
    await client
      .entity(Model)
      .create({ id: '1', title: 'old' }, { mode: 'local' })
    await client.outbox.enqueue(Model, 'update', '1', { id: '1', title: 'new' })
    await client.outbox.syncPending()
    const entry = (await client.outboxStore.query())[0]!

    fail = false
    await RetryOutbox.retryNow(entry.id, client)
    expect(await client.outboxStore.query()).toHaveLength(0)

    await RetryOutbox.discard('missing', client)
    fail = true
    await client.outbox.enqueue(Model, 'update', '1', {
      id: '1',
      title: 'discard me'
    })
    await client.outbox.syncPending()
    const second = (await client.outboxStore.query())[0]!
    await RetryOutbox.discard(second.id, client)
    expect(await client.outboxStore.query()).toHaveLength(0)
    expect(clock.now()).toBeTruthy()
  })

  it('deletes stale entries when retrying now', async () => {
    const Model = defineTestModel(entityName('retry_now_stale'))
    const { client, clock } = createTestClient([Model])
    await client.outboxStore.put({
      id: 'stale',
      entity: Model.entity,
      entityId: '1',
      operation: 'update',
      payload: { id: '1' },
      attempts: 1,
      status: 'failed',
      createdAt: clock.now(),
      updatedAt: clock.now()
    })
    clock.advance(3 * 24 * 60 * 60 * 1000 + 1)
    await new RetryOutbox(client).retryNow('stale')
    expect(await client.outboxStore.get('stale')).toBeUndefined()
  })

  it('starts and stops its interval', async () => {
    const Model = defineTestModel(entityName('retry_interval'))
    const { client } = createTestClient([Model])
    const retrier = RetryOutbox.start(client)
    retrier.stop()
    expect(retrier).toBeInstanceOf(RetryOutbox)
  })
})
