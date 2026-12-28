import { resolveQueryKey } from '#/query_key.js';
export class QueryCache {
    client;
    constructor(client) {
        this.client = client;
    }
    identity(model, queryKey) {
        const key = [model.entity, ...resolveQueryKey(queryKey)];
        const keyHash = JSON.stringify(key);
        return { id: keyHash, key, keyHash };
    }
    async ensureRecord(model, queryKey) {
        const identity = this.identity(model, queryKey);
        const current = await this.client.queryStore.get(identity.id);
        if (current)
            return { record: current, isNew: false };
        const timestamp = this.client.now();
        const record = {
            id: identity.id,
            entity: model.entity,
            key: identity.key,
            keyHash: identity.keyHash,
            apiStale: true,
            localStale: true,
            apiStatus: 'idle',
            localStatus: 'idle',
            createdAt: timestamp,
            updatedAt: timestamp
        };
        await this.client.queryStore.put(record);
        return { record, isNew: true };
    }
    async saveMeta(model, queryKey, meta) {
        const { record } = await this.ensureRecord(model, queryKey);
        await this.client.queryStore.update(record.id, {
            meta,
            updatedAt: this.client.now()
        });
    }
    async markAllApiStale() {
        const timestamp = this.client.now();
        await this.client.queryStore.updateWhere({}, (query) => ({
            apiStale: true,
            apiStatus: query.apiStatus === 'pending' ? 'idle' : query.apiStatus,
            updatedAt: timestamp
        }));
    }
}
