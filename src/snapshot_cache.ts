import type { LocalClient } from '~/client.js'
import { serializeQueryKey } from '~/query_key.js'
import type { LocalSnapshotRecord } from '~/types.js'

export class SnapshotCache {
  constructor(private readonly client: LocalClient) {}

  async get<T = unknown>(id: string): Promise<T | undefined> {
    const record = await this.client.snapshotStore.get(id)
    return record?.value as T | undefined
  }

  async set(id: string, value: unknown) {
    const record: LocalSnapshotRecord = {
      id,
      value,
      updatedAt: this.client.now()
    }
    await this.client.snapshotStore.put(record)
  }

  async setForKey(key: unknown, value: unknown) {
    return this.set(serializeQueryKey(key), value)
  }

  async delete(id: string) {
    await this.client.snapshotStore.delete(id)
  }

  async clear() {
    await this.client.snapshotStore.clear()
  }
}
