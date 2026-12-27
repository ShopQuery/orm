import { describe, expect, it, vi } from 'vitest'
import type { ApiList } from '../src/types.js'
import {
  TestApi,
  createTestClient,
  defineTestModel,
  deferred
} from './helpers.js'

const entityName = (prefix: string) =>
  `${prefix}_${Math.random().toString(36).slice(2)}`

describe('LocalEntity queries and mutations', () => {
  it('creates locally and with sync, enqueuing and cleaning after api success', async () => {
    const api = new TestApi()
    const Model = defineTestModel(entityName('create'), { api })
    const { client } = createTestClient([Model])
    const entity = client.entity(Model)

    const localRow = await entity.create({ title: 'local' }, { mode: 'local' })
    expect(localRow).toBeInstanceOf(Model)
    expect(localRow.syncState).toBe('clean')
    expect(await entity.get(localRow.id)).toMatchObject({ title: 'local' })
    expect(await client.outboxStore.query()).toHaveLength(0)

    const syncRow = await entity.create({ title: 'synced' })
    await client.outbox.syncPending()
    expect(api.calls.some((call) => call.method === 'create')).toBe(true)
    const stored = await entity.get(syncRow.id)
    expect(stored?.title).toBe('synced')
    expect(stored?.syncState).toBe('clean')
    expect(await client.outboxStore.query()).toHaveLength(0)
  })

  it('keeps failed create in the outbox as failed and reports the error', async () => {
    const api = new TestApi()
    api.handlers.create = async () => {
      throw new Error('offline')
    }
    const reporter = vi.fn()
    const Model = defineTestModel(entityName('create_fail'), { api })
    const { client } = createTestClient([Model], { reporter })
    const entity = client.entity(Model)

    const row = await entity.create({ title: 'offline' })
    await client.outbox.syncPending()
    const entries = await client.outboxStore.query()
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      operation: 'create',
      entityId: row.id,
      status: 'failed',
      attempts: 1,
      lastError: 'offline'
    })
    expect(reporter).toHaveBeenCalled()
    expect((await entity.get(row.id))?.syncState).toBe('dirty')
  })

  it('handles bulk create/update and empty or missing inputs', async () => {
    const api = new TestApi()
    const Model = defineTestModel(entityName('bulk'), { api })
    const { client } = createTestClient([Model])
    const entity = client.entity(Model)

    expect(await entity.bulkCreate([])).toEqual([])
    expect(await entity.bulkUpdate([])).toEqual([])
    expect(api.calls).toHaveLength(0)

    const rows = await entity.bulkCreate([{ title: 'a' }, { title: 'b' }], {
      mode: 'local'
    })
    expect(rows).toHaveLength(2)
    expect(await entity.getMany(rows.map((row) => row.id))).toHaveLength(2)

    const updated = await entity.bulkUpdate([
      { id: rows[0]!.id, title: 'a2' },
      { id: rows[1]!.id, title: 'b2' }
    ])
    await client.outbox.syncPending()
    expect(api.calls.map((call) => call.method)).toContain('bulkUpdate')
    expect(updated.map((row) => row.title)).toEqual(['a2', 'b2'])

    await expect(entity.update('missing', { title: 'nope' })).rejects.toThrow(
      'not found'
    )
    await expect(
      entity.bulkUpdate([{ id: 'missing', title: 'nope' }])
    ).rejects.toThrow('not found')
    const created = await entity.update(
      'missing',
      { title: 'upsert' },
      { requireExisting: false, mode: 'local' }
    )
    expect(created.id).toBe('missing')
  })

  it('serializes mutation payloads', async () => {
    const api = new TestApi()
    const Model = defineTestModel(entityName('serialize'), { api })
    const { client } = createTestClient([Model])
    const entity = client.entity(Model)
    const serialize = vi.fn((payload: unknown) => ({
      ...(payload as Record<string, unknown>),
      transformed: true
    }))

    await entity.create({ title: 'x' }, { serialize })
    await client.outbox.syncPending()
    const createCall = api.calls.find((call) => call.method === 'create')
    expect(createCall?.args[0]).toMatchObject({ transformed: true })
  })

  it('removes rows and persists pending delete tombstones in the outbox', async () => {
    const api = new TestApi()
    api.handlers.delete = async () => {
      throw new Error('offline')
    }
    const Model = defineTestModel(entityName('delete'), { api })
    const { client } = createTestClient([Model])
    const entity = client.entity(Model)

    const row = await entity.create({ title: 'gone' }, { mode: 'local' })
    await entity.remove(row.id)
    await client.outbox.syncPending()
    expect(await entity.get(row.id)).toBeNull()
    expect(await client.outbox.isPendingDelete(Model.entity, row.id)).toBe(true)

    api.handlers.delete = async () => undefined
    await entity.remove(row.id)
    await client.outbox.syncPending()
    expect(await client.outbox.isPendingDelete(Model.entity, row.id)).toBe(
      false
    )

    // Removing a row that is not local still enqueues the api delete.
    await entity.remove('remote-only')
    await client.outbox.syncPending()
    expect(
      api.calls.filter((call) => call.method === 'delete')
    ).not.toHaveLength(0)
  })

  it('merges remote lists with local changes, local-only rows and pending deletes', async () => {
    const api = new TestApi()
    const Model = defineTestModel(entityName('list'), { api })
    const { client, clock } = createTestClient([Model])
    const entity = client.entity(Model)

    const edited = await entity.create(
      { title: 'before edit' },
      { mode: 'local' }
    )
    const deleted = await entity.create(
      { title: 'to delete' },
      { mode: 'local' }
    )

    api.handlers.update = async () => {
      throw new Error('offline')
    }
    api.handlers.delete = async () => {
      throw new Error('offline')
    }
    const listResponse = deferred<ApiList<InstanceType<typeof Model>>>()
    api.handlers.list = () => listResponse.promise

    clock.advance(1000)
    const fetchPromise = entity.fetchList({ queryKey: ['list-query'], page: 1 })

    clock.advance(1000)
    const localOnly = await entity.create(
      { title: 'local only' },
      { mode: 'local' }
    )
    await entity.update(edited.id, { title: 'edited locally' })
    await client.outbox.syncPending()
    await entity.remove(deleted.id)
    await client.outbox.syncPending()
    clock.advance(1000)
    listResponse.resolve({
      data: [
        { id: edited.id, title: 'server stale', count: 9 },
        { id: deleted.id, title: 'server deleted', count: 9 },
        { id: 'remote', title: 'remote row', count: 4 }
      ] as any,
      meta: { total: 3, perPage: 20, currentPage: 1, firstPage: 1, lastPage: 1 }
    })
    const response = await fetchPromise
    expect(response.data.map((row) => row.id)).toEqual(
      expect.arrayContaining([localOnly.id, edited.id, 'remote'])
    )
    expect(response.data.find((row) => row.id === edited.id)?.title).toBe(
      'edited locally'
    )
    expect(response.data.find((row) => row.id === deleted.id)).toBeUndefined()
    expect(await entity.get(deleted.id)).toBeNull()
    expect(response.meta?.total).toBe(3) // 3 remote + 1 local only - 1 deleted
    expect(await entity.get('remote')).toMatchObject({ title: 'remote row' })
    expect(
      await client.queryStore.get(JSON.stringify([Model.entity, 'list-query']))
    ).toMatchObject({
      meta: expect.objectContaining({ ids: expect.any(Array) })
    })
  })

  it('reads local list caches, including rows created after api fetch', async () => {
    const api = new TestApi()
    const Model = defineTestModel(entityName('local_list'), { api })
    const { client, clock } = createTestClient([Model])
    const entity = client.entity(Model)

    const first = await entity.create({ title: 'first' }, { mode: 'local' })
    clock.advance(1000)
    const fetchedAt = clock.now()
    await client.queryCache.saveMeta(Model, ['cache-key'], {
      ids: [first.id],
      pagination: {
        total: 1,
        perPage: 10,
        currentPage: 1,
        firstPage: 1,
        lastPage: 1
      }
    })
    await client.queryStore.update(
      JSON.stringify([Model.entity, 'cache-key']),
      { apiFetchedAt: fetchedAt }
    )

    clock.advance(1000)
    const second = await entity.create({ title: 'second' }, { mode: 'local' })
    const rows = await entity.localList(
      JSON.stringify([Model.entity, 'cache-key'])
    )
    expect(rows[0]?.id).toBe(second.id)
    expect(rows.map((row) => row.id)).toEqual(
      expect.arrayContaining([first.id, second.id])
    )
    expect(await entity.localList('missing')).toEqual([])
  })

  it('fetches shows, preserving local changes and deleted rows', async () => {
    const api = new TestApi()
    const Model = defineTestModel(entityName('show'), { api })
    const { client, clock } = createTestClient([Model])
    const entity = client.entity(Model)

    api.handlers.show = async () => ({ id: 'p1', title: 'remote', count: 2 })
    const shown = await entity.fetchShow('p1', { relations: ['x'] })
    expect(shown.id).toBe('p1')
    expect((await entity.get('p1'))?.title).toBe('remote')

    // Local change made during request should not be overwritten.
    const pending = deferred<Record<string, unknown>>()
    api.handlers.show = async () => pending.promise
    const fetchPromise = entity.fetchShow('p1')
    clock.advance(1000)
    await entity.update('p1', { title: 'local edit' }, { mode: 'local' })
    pending.resolve({ id: 'p1', title: 'remote stale', count: 5 })
    clock.advance(1000)
    await fetchPromise
    expect((await entity.get('p1'))?.title).toBe('local edit')

    // Pending delete removes a re-fetched row.
    api.handlers.delete = async () => {
      throw new Error('offline')
    }
    await entity.remove('p1')
    await client.outbox.syncPending()
    api.handlers.show = async () => ({ id: 'p1', title: 'resurrected' })
    await entity.fetchShow('p1')
    expect(await entity.get('p1')).toBeNull()

    const saved = await entity.saveFromApi({
      id: 'p2',
      title: 'saved',
      count: 1
    })
    expect(saved.title).toBe('saved')
    expect((await entity.localShow('p2'))?.title).toBe('saved')
  })

  it('falls back to the requested id when a show payload has no id', async () => {
    const api = new TestApi()
    api.handlers.show = async () => ({ title: 'no id' })
    const Model = defineTestModel(entityName('show_no_id'), { api })
    const { client } = createTestClient([Model])
    const entity = client.entity(Model)
    await entity.fetchShow('requested')
    expect((await entity.get('requested'))?.title).toBe('no id')
  })
})
