import { afterEach, describe, expect, it } from 'vitest'
import { BaseModel } from '../src/base_model.js'
import { setLocalClient } from '../src/client.js'
import { createTestClient, defineTestModel } from './helpers.js'

afterEach(() => {
  setLocalClient(undefined)
})

describe('active record model API', () => {
  it('supports static model operations through the default local client', async () => {
    const Model = defineTestModel(
      `active_record_${Math.random().toString(36).slice(2)}`
    )
    const { client } = createTestClient([Model])
    setLocalClient(client)

    const row = await Model.create({ id: '1', title: 'hello' })
    await client.outbox.syncPending()
    expect(row).toBeInstanceOf(Model)
    expect(row.title).toBe('hello')
    expect(row.syncState).toBe('dirty')

    expect(await Model.localShow('1')).toMatchObject({
      id: '1',
      title: 'hello',
      syncState: 'clean'
    })
    expect(await Model.get('1')).toMatchObject({ title: 'hello' })
    expect(await Model.getMany(['1'])).toHaveLength(1)
    expect(await Model.all()).toHaveLength(1)

    const updated = await Model.update(
      '1',
      { title: 'updated' },
      { mode: 'local' }
    )
    expect(updated.title).toBe('updated')
    expect((await Model.localShow('1'))?.title).toBe('updated')

    await Model.remove('1', { mode: 'local' })
    expect(await Model.localShow('1')).toBeNull()

    const bulk = await Model.bulkCreate(
      [
        { id: '2', title: 'two' },
        { id: '3', title: 'three' }
      ],
      { mode: 'local' }
    )
    expect(bulk).toHaveLength(2)
    const bulkUpdated = await Model.bulkUpdate([{ id: '2', title: 'TWO' }], {
      mode: 'local'
    })
    expect(bulkUpdated[0]?.title).toBe('TWO')
  })

  it('exposes serialization and query helpers on the model class', async () => {
    const Model = defineTestModel(
      `active_helpers_${Math.random().toString(36).slice(2)}`
    )
    const { client, clock } = createTestClient([Model])
    setLocalClient(client)

    const row = Model.toModel({ title: 'from model' }, clock.now())
    expect(row).toBeInstanceOf(Model)
    expect(row.syncState).toBe('dirty')
    expect(Model.createApiPayload(row)).not.toHaveProperty('syncState')
    expect(
      Model.buildApiPayload(row, (payload) => ({
        ...(payload as Record<string, unknown>),
        extra: true
      }))
    ).toHaveProperty('extra', true)
    expect(Model.apiParams({ page: 1 })).toEqual({ page: 1 })

    const apiRow = Model.fromApi({ id: '2', title: 'api' }, clock.now())
    expect(apiRow.syncState).toBe('clean')
    expect(apiRow.lastSyncedAt).toBe(clock.now())

    await Model.invalidateQueries(Model.entity)
    await BaseModel.clearDb()
    expect(await Model.all()).toEqual([])
  })
})
