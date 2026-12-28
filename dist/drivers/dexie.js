import { Dexie, liveQuery } from 'dexie';
import { applyQuerySpec, resolveUpdate } from '#/drivers/utils.js';
const buildDexieSchema = (schema) => {
    const stores = {};
    for (const [name, spec] of Object.entries(schema.stores)) {
        const primaryKey = spec.primaryKey ?? 'id';
        const indices = [
            spec.autoIncrement ? `++${primaryKey}` : primaryKey,
            ...(spec.indexes ?? []),
            ...(spec.unique ?? []).map((field) => `&${field}`),
            ...(spec.compound ?? []).map((fields) => `[${fields.join('+')}]`)
        ];
        stores[name] = indices.join(', ');
    }
    return stores;
};
export class DexieDriver {
    databaseName;
    db;
    ready = Promise.resolve();
    constructor(databaseName = 'sq_admin') {
        this.databaseName = databaseName;
    }
    open(schema) {
        const db = new Dexie(this.databaseName);
        db.version(schema.version).stores(buildDexieSchema(schema));
        this.db = db;
        this.ready = db.open().then(() => undefined);
        return this.ready;
    }
    get database() {
        if (!this.db)
            throw new Error('DexieDriver has not been opened');
        return this.db;
    }
    table(name) {
        return this.database.table(name);
    }
    store(name) {
        const table = () => this.table(name);
        return {
            get: (key) => table().get(key),
            bulkGet: (keys) => table().bulkGet(keys),
            put: (value) => table().put(value),
            bulkPut: (values) => table().bulkPut(values),
            update: (key, patch) => table()
                .get(key)
                .then((current) => {
                if (current === undefined)
                    return;
                const changes = resolveUpdate(current, patch);
                return table()
                    .update(key, changes)
                    .then(() => undefined);
            }),
            bulkUpdate: (updates) => table()
                .bulkUpdate(updates.map(({ key, changes }) => ({ key, changes })))
                .then(() => undefined),
            delete: (key) => table()
                .delete(key)
                .then(() => undefined),
            bulkDelete: (keys) => table().bulkDelete(keys),
            clear: () => table().clear(),
            query: (spec) => {
                const collection = spec?.where
                    ? spec.where.op === '>='
                        ? table()
                            .where(spec.where.field)
                            .aboveOrEqual(spec.where.value)
                        : table()
                            .where(spec.where.field)
                            .equals(spec.where.value)
                    : table().toCollection();
                return Promise.resolve(collection.toArray()).then((rows) => applyQuerySpec(rows, spec));
            },
            updateWhere: (spec, patch) => {
                const store = this.store(name);
                return store.query(spec).then(async (rows) => {
                    for (const row of rows) {
                        const key = row.id;
                        if (key === undefined)
                            continue;
                        const current = await table().get(key);
                        if (current === undefined)
                            continue;
                        const changes = resolveUpdate(current, patch);
                        await table().update(key, changes);
                    }
                });
            }
        };
    }
    async transaction(stores, fn) {
        await this.ready;
        return this.database.transaction('rw', stores.map((name) => this.table(name)), fn);
    }
    observe(query, _stores) {
        const observable = liveQuery(query);
        return {
            subscribe: (handlers) => {
                const subscription = observable.subscribe({
                    next: handlers.next,
                    error: handlers.error
                });
                return { unsubscribe: () => subscription.unsubscribe() };
            }
        };
    }
    async close() {
        await this.ready;
        this.database.close();
    }
}
