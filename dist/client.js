import { BlobManager } from './blob_manager.js';
import { LocalEntity } from './entity.js';
import { Outbox } from './outbox.js';
import { QueryCache } from './query_cache.js';
import { buildLocalSchema, getModels, getRelations } from './schema.js';
import { SnapshotCache } from './snapshot_cache.js';
const systemClock = {
    now: () => new Date().toISOString(),
    nowMs: () => Date.now()
};
const defaultReporter = () => { };
const defaultBlobTransport = {
    upload: async (content, url) => {
        const response = await fetch(url, {
            method: 'PUT',
            body: content,
            headers: content.type ? { 'Content-Type': content.type } : undefined
        });
        if (!response.ok)
            throw new Error(`Failed to upload media (${response.status})`);
    },
    download: async (url) => {
        const response = await fetch(url);
        if (!response.ok)
            throw new Error(`Failed to download media (${response.status})`);
        return response.blob();
    }
};
const defaultObjectUrl = (blob) => URL.createObjectURL(blob);
const defaultRevokeObjectUrl = (url) => URL.revokeObjectURL(url);
export class LocalClient {
    driver;
    schema;
    clock;
    reporter;
    ready;
    blobStore;
    outboxStore;
    queryStore;
    snapshotStore;
    queryCache;
    outbox;
    snapshots;
    blobs;
    storeCache = new Map();
    entityCache = new WeakMap();
    restTransport;
    constructor(driver, options = {}) {
        this.driver = driver;
        this.clock = options.clock ?? systemClock;
        this.reporter = options.reporter ?? defaultReporter;
        this.schema = buildLocalSchema(options.models ?? getModels());
        this.ready = this.driver.open(this.schema);
        this.blobStore = this.store('blobs');
        this.outboxStore = this.store('outbox');
        this.queryStore = this.store('queries');
        this.snapshotStore = this.store('snapshots');
        this.queryCache = new QueryCache(this);
        this.outbox = new Outbox(this);
        this.snapshots = new SnapshotCache(this);
        this.blobs = new BlobManager(this, options.blobTransport ?? defaultBlobTransport, options.objectUrl ?? defaultObjectUrl, options.revokeObjectUrl ?? defaultRevokeObjectUrl);
    }
    store(name) {
        let store = this.storeCache.get(name);
        if (!store) {
            store = this.driver.store(name);
            this.storeCache.set(name, store);
        }
        return store;
    }
    entityStore(model) {
        return this.store(model.entity);
    }
    entity(model) {
        const cached = this.entityCache.get(model);
        if (cached)
            return cached;
        const entity = new LocalEntity(this, model);
        this.entityCache.set(model, entity);
        return entity;
    }
    setRest(rest) {
        this.restTransport = rest;
    }
    get hasRest() {
        return Boolean(this.restTransport);
    }
    get rest() {
        if (!this.restTransport)
            throw new Error('Local client rest transport has not been configured');
        return this.restTransport;
    }
    now() {
        return this.clock.now();
    }
    nowMs() {
        return this.clock.nowMs();
    }
    observe(query, stores) {
        return this.driver.observe(query, stores);
    }
    transaction(stores, fn) {
        return this.driver.transaction(stores, fn);
    }
    async clear() {
        await this.ready;
        const names = Object.keys(this.schema.stores);
        await this.driver.transaction(names, async () => {
            for (const name of names)
                await this.store(name).clear();
        });
        this.blobs.clearObjectUrls();
    }
    async invalidateQueries(entity, options = {}) {
        const timestamp = this.now();
        await this.queryStore.updateWhere({ where: { field: 'entity', op: '=', value: entity } }, (query) => ({
            apiStale: options.apiStale ?? query.apiStale,
            localStale: options.localStale ?? true,
            updatedAt: timestamp
        }));
    }
    async invalidateRelatedQueries(model) {
        const entities = new Set(getRelations(model).map((relation) => relation.model().entity));
        await Promise.all(Array.from(entities).map((entity) => this.invalidateQueries(entity, { apiStale: true, localStale: false })));
    }
    async markAllApiStale() {
        await this.ready;
        await this.queryCache.markAllApiStale();
    }
    async close() {
        await this.ready;
        await this.driver.close();
    }
}
export const createLocalClient = (options) => new LocalClient(options.driver, options);
let defaultClient;
export const setLocalClient = (client) => {
    defaultClient = client;
};
export const getLocalClient = () => {
    if (!defaultClient)
        throw new Error('No local client configured. Call setLocalClient(createLocalClient(...)) first.');
    return defaultClient;
};
