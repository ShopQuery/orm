import { describe, expect, it, vi } from 'vitest'
import { buildLocalSchema, getColumns } from '#/schema.js'
import type { ModelClass } from '#/base_model.js'
import { DexieDriver } from '#/drivers/dexie.js'
import { MemoryDriver } from '#/drivers/memory.js'

import { defineTestModel } from './helpers.js'

type Row = { id: string; title: string; count: number; updatedAt: string }

const createSchema = (Model: ModelClass) => buildLocalSchema([Model], 1)

describe.each(['memory', 'dexie'] as const)(
  'LocalDriver contract (%s)',
  (kind) => {
    it('performs basic CRUD, bulk operations and clear', async () => {
      const freshModel = defineTestModel(
        `rows_${kind}_${Math.random().toString(36).slice(2)}`
      )
      const fresh =
        kind === 'dexie'
          ? new DexieDriver(`sq_rows_${Date.now()}_${Math.random()}`)
          : new MemoryDriver()
      await fresh.open(createSchema(freshModel))
      const store = fresh.store<Row>(freshModel.entity)

      await store.put({ id: 'a', title: 'A', count: 1, updatedAt: 't1' })
      expect(await store.get('a')).toEqual({
        id: 'a',
        title: 'A',
        count: 1,
        updatedAt: 't1'
      })
      expect(await store.get('missing')).toBeUndefined()

      await store.bulkPut([
        { id: 'b', title: 'B', count: 2, updatedAt: 't2' },
        { id: 'c', title: 'C', count: 3, updatedAt: 't3' }
      ])
      expect(
        (await store.bulkGet(['a', 'b', 'missing'])).map((row) => row?.id)
      ).toEqual(['a', 'b', undefined])

      await store.update('a', { title: 'A2' })
      expect((await store.get('a'))?.title).toBe('A2')

      await store.update('a', (row) => ({ count: row.count + 10 }))
      expect((await store.get('a'))?.count).toBe(11)

      await store.bulkUpdate([
        { key: 'b', changes: { count: 20 } },
        { key: 'c', changes: { count: 30 } }
      ])
      expect((await store.get('b'))?.count).toBe(20)
      expect((await store.get('c'))?.count).toBe(30)

      await store.delete('b')
      expect(await store.get('b')).toBeUndefined()
      await store.bulkDelete(['a', 'c'])
      expect(await store.query()).toEqual([])

      await store.put({ id: 'z', title: 'Z', count: 1, updatedAt: 't' })
      await store.clear()
      expect(await store.query()).toEqual([])
      await fresh.close()
    })

    it('queries with where, filters, sort, order, limit and updateWhere', async () => {
      const freshModel = defineTestModel(
        `query_${kind}_${Math.random().toString(36).slice(2)}`
      )
      const fresh =
        kind === 'dexie'
          ? new DexieDriver(`sq_query_${Date.now()}_${Math.random()}`)
          : new MemoryDriver()
      await fresh.open(createSchema(freshModel))
      const store = fresh.store<Row>(freshModel.entity)

      await store.bulkPut([
        { id: '1', title: 'one', count: 1, updatedAt: '2026-01-01' },
        { id: '2', title: 'two', count: 2, updatedAt: '2026-01-02' },
        { id: '3', title: 'three', count: 3, updatedAt: '2026-01-03' }
      ])

      expect(
        (
          await store.query({
            where: { field: 'updatedAt', op: '>=', value: '2026-01-02' },
            sortBy: 'count',
            order: 'desc'
          })
        ).map((row) => row.id)
      ).toEqual(['3', '2'])

      expect(
        (
          await store.query({
            sortBy: 'count',
            order: 'desc',
            filters: [(row) => row.count > 1],
            limit: 1
          })
        ).map((row) => row.id)
      ).toEqual(['3'])

      await store.updateWhere(
        { where: { field: 'count', op: '>=', value: 2 } },
        (row) => ({ title: `${row.title}!`, count: row.count + 5 })
      )
      expect(await store.get('2')).toMatchObject({ title: 'two!', count: 7 })
      expect((await store.get('1'))?.title).toBe('one')
      await fresh.close()
    })

    it('supports transactions and rollback', async () => {
      const freshModel = defineTestModel(
        `tx_${kind}_${Math.random().toString(36).slice(2)}`
      )
      const fresh =
        kind === 'dexie'
          ? new DexieDriver(`sq_tx_${Date.now()}_${Math.random()}`)
          : new MemoryDriver()
      await fresh.open(createSchema(freshModel))
      const store = fresh.store<Row>(freshModel.entity)

      await fresh.transaction([freshModel.entity], async () => {
        await store.put({ id: '1', title: 'one', count: 1, updatedAt: 't' })
      })
      expect(await store.get('1')).toBeDefined()

      await expect(
        fresh.transaction([freshModel.entity], async () => {
          await store.put({ id: '2', title: 'two', count: 2, updatedAt: 't' })
          throw new Error('rollback')
        })
      ).rejects.toThrow('rollback')
      expect(await store.get('2')).toBeUndefined()
      await fresh.close()
    })

    it('observes store changes and stops after unsubscribe', async () => {
      const freshModel = defineTestModel(
        `observe_${kind}_${Math.random().toString(36).slice(2)}`
      )
      const fresh =
        kind === 'dexie'
          ? new DexieDriver(`sq_observe_${Date.now()}_${Math.random()}`)
          : new MemoryDriver()
      await fresh.open(createSchema(freshModel))
      const store = fresh.store<Row>(freshModel.entity)
      const next = vi.fn()
      const subscription = fresh
        .observe(() => store.query({ sortBy: 'id' }), [freshModel.entity])
        .subscribe({ next })

      await store.put({ id: '1', title: 'one', count: 1, updatedAt: 't' })
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(next).toHaveBeenCalled()
      const calls = next.mock.calls.length
      subscription.unsubscribe()
      await store.put({ id: '2', title: 'two', count: 2, updatedAt: 't' })
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(next.mock.calls.length).toBe(calls)
      await fresh.close()
    })
  }
)

describe('Driver schema capabilities', () => {
  it('auto increments ids and stores rows without an explicit id', async () => {
    for (const fresh of [
      new MemoryDriver(),
      new DexieDriver(`sq_auto_${Date.now()}_${Math.random()}`)
    ]) {
      const Model = defineTestModel(
        `auto_${Math.random().toString(36).slice(2)}`
      )
      const schema = buildLocalSchema([Model], 1)
      schema.stores.records = { autoIncrement: true }
      await fresh.open(schema)
      const records = fresh.store<any, number>('records')
      const first = await records.put({ path: 'a', status: 'cached' })
      const second = await records.put({ path: 'b', status: 'cached' })
      expect(typeof first).toBe('number')
      expect(typeof second).toBe('number')
      expect((await records.get(first as number))?.path).toBe('a')
      await fresh.close()
    }
  })

  it('indexes declared model columns', () => {
    const Model = defineTestModel('indexed_model')
    const schema = buildLocalSchema([Model], 1)
    const modelColumns = getColumns(Model).filter((item) => item.index)
    expect(schema.stores.indexed_model?.indexes).toEqual(
      expect.arrayContaining(
        modelColumns
          .filter((item) => !item.primary)
          .map((item) => item.property)
      )
    )
  })
})
