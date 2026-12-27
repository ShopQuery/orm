import { makeId } from './id.js'
import type { ModelClass } from './base_model.js'
import type { LocalClient } from './client.js'
import type {
  LocalCustomRequest,
  LocalEntryStatus,
  LocalOperation,
  LocalOutboxEntry
} from './types.js'
import { getModel } from './schema.js'
import { fromApi } from './serialization.js'

export class Outbox {
  private queue: Promise<void> = Promise.resolve()

  constructor(private readonly client: LocalClient) {}

  private enqueueTask<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task)
    this.queue = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  async enqueue(
    model: ModelClass<any>,
    operation: LocalOperation,
    entityId: string,
    payload: Record<string, unknown>,
    timestamp = this.client.now()
  ) {
    await this.client.outboxStore.put({
      id: makeId(),
      entity: model.entity,
      entityId,
      operation,
      payload,
      attempts: 0,
      status: 'pending',
      createdAt: timestamp,
      updatedAt: timestamp
    })
  }

  syncPending(entity?: string) {
    return this.enqueueTask(() => this.drainPending(entity))
  }

  recover() {
    return this.enqueueTask(async () => {
      await this.client.outboxStore.updateWhere(
        { where: { field: 'status', op: '=', value: 'syncing' } },
        (entry) => ({ status: 'pending', updatedAt: this.client.now() })
      )
    })
  }

  async pendingDeletes(entity: string) {
    const entries = await this.client.outboxStore.query({
      where: { field: 'entity', op: '=', value: entity },
      filters: [(entry) => entry.operation === 'delete']
    })
    return new Set(entries.map((entry) => entry.entityId))
  }

  async isPendingDelete(entity: string, id: string) {
    const entries = await this.client.outboxStore.query({
      where: { field: 'entity', op: '=', value: entity },
      filters: [
        (entry) => entry.operation === 'delete' && entry.entityId === id
      ]
    })
    return entries.length > 0
  }

  async clearPendingDeletes(entity: string, id: string) {
    const entries = await this.client.outboxStore.query({
      where: { field: 'entity', op: '=', value: entity },
      filters: [
        (entry) => entry.operation === 'delete' && entry.entityId === id
      ]
    })
    await Promise.all(
      entries.map((entry) => this.client.outboxStore.delete(entry.id))
    )
  }

  async listActive() {
    return this.client.outboxStore.query({
      filters: [
        (entry) =>
          entry.status === 'pending' ||
          entry.status === 'syncing' ||
          entry.status === 'failed'
      ],
      sortBy: 'createdAt'
    })
  }

  async failedEntries() {
    return this.client.outboxStore.query({
      where: { field: 'status', op: '=', value: 'failed' },
      sortBy: 'createdAt'
    })
  }

  async discard(entryId: string) {
    await this.client.outboxStore.delete(entryId)
  }

  retryNow(entryId: string) {
    return this.enqueueTask(async () => {
      const entry = await this.client.outboxStore.get(entryId)
      if (!entry || entry.status !== 'failed') return
      await this.processEntry(entry, 'failed')
    })
  }

  retryEntry(entry: LocalOutboxEntry) {
    return this.enqueueTask(() => this.processEntry(entry, 'failed'))
  }

  async retryDue(
    shouldRetry: (entry: LocalOutboxEntry) => 'retry' | 'stale' | 'skip'
  ) {
    const entries = await this.failedEntries()
    for (const entry of entries) {
      const decision = shouldRetry(entry)
      if (decision === 'skip') continue
      if (decision === 'stale') {
        await this.discard(entry.id)
        continue
      }
      try {
        await this.retryEntry(entry)
      } catch {
        // The entry remains failed and will be checked again on the next tick.
      }
    }
  }

  private async drainPending(entity?: string) {
    const entries = await this.client.outboxStore.query({
      where: entity ? { field: 'entity', op: '=', value: entity } : undefined,
      filters: [(entry) => entry.status === 'pending'],
      sortBy: 'createdAt'
    })

    const blockedKeys = new Set<string>()

    for (const entry of entries) {
      const key = `${entry.operation}/${entry.entity}/${entry.entityId}`
      if (blockedKeys.has(key)) {
        await this.client.outboxStore.delete(entry.id)
        continue
      }

      try {
        await this.processEntry(entry, 'pending')
      } catch {
        blockedKeys.add(key)
      }
    }
  }

  private async processEntry(
    entry: LocalOutboxEntry,
    expectedStatus: LocalEntryStatus
  ) {
    const claimed = await this.client.transaction(['outbox'], async () => {
      const current = await this.client.outboxStore.get(entry.id)
      if (!current || current.status !== expectedStatus) return null
      const updated: LocalOutboxEntry = {
        ...current,
        status: 'syncing',
        attempts: current.attempts + 1,
        updatedAt: this.client.now()
      }
      await this.client.outboxStore.put(updated)
      return updated
    })

    if (!claimed) return

    const model = getModel(claimed.entity)
    if (!model) {
      const error = new Error(
        `Unknown model for outbox entry: ${claimed.entity}`
      )
      await this.fail(claimed, error)
      throw error
    }

    try {
      const result = await this.push(model, claimed)
      await this.complete(model, claimed, result)
    } catch (error) {
      await this.fail(claimed, error)
      throw error
    }
  }

  private async fail(entry: LocalOutboxEntry, error: unknown) {
    this.client.reporter(error, {
      ...entry,
      payload: Object.keys(entry.payload)
    })
    await this.client.outboxStore.update(entry.id, {
      status: 'failed',
      lastError: error instanceof Error ? error.message : String(error),
      updatedAt: this.client.now()
    })
  }

  private async push(model: ModelClass<any>, entry: LocalOutboxEntry) {
    const rest = this.client.rest

    switch (entry.operation) {
      case 'create':
        return model.api.create(rest, entry.payload)
      case 'update':
        return model.api.update(rest, entry.entityId, entry.payload)
      case 'bulk_create':
        return model.api.bulkCreate(
          rest,
          entry.payload.items as Record<string, unknown>[]
        )
      case 'bulk_update':
        return model.api.bulkUpdate(
          rest,
          entry.payload.items as (Record<string, unknown> & { id: string })[]
        )
      case 'delete':
        return model.api.delete(rest, entry.entityId)
      default:
        return this.customApiEntry(entry)
    }
  }

  private async customApiEntry(entry: LocalOutboxEntry) {
    const { method, url, data, config } = entry.payload
    if (typeof method !== 'string' || typeof url !== 'string')
      throw new Error('Invalid custom outbox request')

    return this.client.rest.request(
      method,
      url,
      data,
      config as LocalCustomRequest['config']
    )
  }

  private async complete(
    model: ModelClass<any>,
    entry: LocalOutboxEntry,
    result: unknown
  ) {
    await this.client.outboxStore.delete(entry.id)
    const timestamp = this.client.now()

    if (
      entry.operation === 'bulk_update' ||
      entry.operation === 'bulk_create'
    ) {
      const items = Array.isArray(entry.payload.items)
        ? entry.payload.items
        : []
      const resultRows = Array.isArray(result)
        ? result.filter(
            (item): item is Record<string, unknown> =>
              !!item && typeof item === 'object'
          )
        : []
      const resultsById = new Map(
        resultRows
          .filter((row) => typeof row.id === 'string')
          .map((row) => [row.id as string, row])
      )
      const ids = new Set<string>()
      for (const item of items) {
        if (item && typeof item === 'object') {
          const id = (item as { id?: unknown }).id
          if (typeof id === 'string') ids.add(id)
        }
      }
      for (const id of resultsById.keys()) ids.add(id)
      for (const id of ids) {
        await this.reconcileRow(
          model,
          id,
          resultsById.get(id) ?? null,
          entry.createdAt,
          timestamp
        )
      }
    } else if (entry.operation === 'create' || entry.operation === 'update') {
      const serverRow =
        result && typeof result === 'object' && !Array.isArray(result)
          ? (result as Record<string, unknown>)
          : null
      await this.reconcileRow(
        model,
        entry.entityId,
        serverRow,
        entry.createdAt,
        timestamp
      )
    } else if (entry.operation !== 'delete') {
      await this.reconcileRow(
        model,
        entry.entityId,
        null,
        entry.createdAt,
        timestamp
      )
    }

    await this.client.invalidateQueries(entry.entity, { apiStale: true })
    await this.client.invalidateRelatedQueries(model)
  }

  private async reconcileRow(
    model: ModelClass<any>,
    id: string,
    serverRow: Record<string, unknown> | null,
    entryCreatedAt: string,
    timestamp: string
  ) {
    const store = this.client.entityStore(model)
    const current = await store.get(id)
    if (!current) return
    if (current.localUpdatedAt && current.localUpdatedAt > entryCreatedAt)
      return

    if (serverRow) {
      const merged = fromApi(
        model,
        { ...current, ...serverRow, id } as Record<string, unknown>,
        timestamp
      )
      await store.put(merged as any)
      return
    }

    await store.put({
      ...current,
      syncState: 'clean',
      lastSyncedAt: timestamp,
      localUpdatedAt: timestamp,
      updatedAt: timestamp
    } as any)
  }
}
