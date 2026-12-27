import { serializeQueryKey } from './query_key.js';
export class SnapshotCache {
    client;
    constructor(client) {
        this.client = client;
    }
    async get(id) {
        const record = await this.client.snapshotStore.get(id);
        return record?.value;
    }
    async set(id, value) {
        const record = {
            id,
            value,
            updatedAt: this.client.now()
        };
        await this.client.snapshotStore.put(record);
    }
    async setForKey(key, value) {
        return this.set(serializeQueryKey(key), value);
    }
    async delete(id) {
        await this.client.snapshotStore.delete(id);
    }
    async clear() {
        await this.client.snapshotStore.clear();
    }
}
