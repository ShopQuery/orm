import { applyQuerySpec, cloneValue, resolveUpdate } from './driver_utils.js';
const primaryKeyOf = (schema) => schema.primaryKey ?? 'id';
export class MemoryDriver {
    schema;
    stores = new Map();
    nextIds = new Map();
    listeners = new Map();
    globalListeners = new Set();
    ready = Promise.resolve();
    queue = Promise.resolve();
    open(schema) {
        this.schema = schema;
        this.stores = new Map();
        this.listeners = new Map();
        this.globalListeners = new Set();
        for (const name of Object.keys(schema.stores)) {
            this.stores.set(name, new Map());
            this.listeners.set(name, new Set());
        }
        return Promise.resolve();
    }
    store(name) {
        const driver = this;
        const map = () => {
            const store = driver.stores.get(name);
            if (!store)
                throw new Error(`Unknown local store: ${name}`);
            return store;
        };
        const schema = () => {
            const spec = driver.schema?.stores[name];
            if (!spec)
                throw new Error(`Unknown local store schema: ${name}`);
            return spec;
        };
        const keyOf = (value) => value[primaryKeyOf(schema())];
        const notify = () => {
            for (const listener of driver.listeners.get(name) ?? [])
                listener();
            for (const listener of driver.globalListeners)
                listener();
        };
        const store = {
            async get(key) {
                await driver.ready;
                const value = map().get(key);
                return value === undefined ? undefined : cloneValue(value);
            },
            async bulkGet(keys) {
                await driver.ready;
                return keys.map((key) => {
                    const value = map().get(key);
                    return value === undefined ? undefined : cloneValue(value);
                });
            },
            async put(value) {
                await driver.ready;
                const spec = schema();
                const keyField = primaryKeyOf(spec);
                const record = value;
                let key = record[keyField];
                if (key === undefined && spec.autoIncrement) {
                    const next = (driver.nextIds.get(name) ?? 0) + 1;
                    driver.nextIds.set(name, next);
                    record[keyField] = next;
                    key = next;
                }
                if (key === undefined)
                    throw new Error(`${name} record requires ${keyField}`);
                map().set(key, cloneValue(record));
                notify();
                return key;
            },
            async bulkPut(values) {
                await driver.ready;
                const keys = [];
                for (const value of values)
                    keys.push(await store.put(value));
                return keys;
            },
            async update(key, patch) {
                await driver.ready;
                const normalizedKey = key;
                const current = map().get(normalizedKey);
                if (current === undefined)
                    return;
                const next = { ...current, ...resolveUpdate(current, patch) };
                map().set(normalizedKey, cloneValue(next));
                notify();
            },
            async bulkUpdate(updates) {
                await driver.ready;
                for (const { key, changes } of updates) {
                    const normalizedKey = key;
                    const current = map().get(normalizedKey);
                    if (current === undefined)
                        continue;
                    map().set(normalizedKey, cloneValue({ ...current, ...changes }));
                }
                notify();
            },
            async delete(key) {
                await driver.ready;
                map().delete(key);
                notify();
            },
            async bulkDelete(keys) {
                await driver.ready;
                for (const key of keys)
                    map().delete(key);
                notify();
            },
            async clear() {
                await driver.ready;
                map().clear();
                notify();
            },
            async query(spec) {
                await driver.ready;
                const rows = Array.from(map().values()).map((row) => cloneValue(row));
                return applyQuerySpec(rows, spec);
            },
            async updateWhere(spec, patch) {
                await driver.ready;
                const rows = applyQuerySpec(Array.from(map().values()), spec);
                for (const row of rows) {
                    const key = keyOf(row);
                    const current = map().get(key);
                    if (current === undefined)
                        continue;
                    map().set(key, cloneValue({ ...current, ...resolveUpdate(current, patch) }));
                }
                if (rows.length)
                    notify();
            }
        };
        return store;
    }
    transaction(stores, fn) {
        const run = this.queue.then(async () => {
            await this.ready;
            const snapshots = new Map();
            for (const name of stores) {
                const store = this.stores.get(name);
                if (store)
                    snapshots.set(name, new Map(Array.from(store.entries()).map(([k, v]) => [k, cloneValue(v)])));
            }
            try {
                const result = await fn();
                for (const name of stores) {
                    for (const listener of this.listeners.get(name) ?? [])
                        listener();
                }
                return result;
            }
            catch (error) {
                for (const [name, snapshot] of snapshots) {
                    this.stores.set(name, snapshot);
                }
                throw error;
            }
        });
        this.queue = run.then(() => undefined, () => undefined);
        return run;
    }
    observe(query, stores) {
        return {
            subscribe: (handlers) => {
                let active = true;
                const run = async () => {
                    try {
                        const value = await query();
                        if (active)
                            handlers.next(value);
                    }
                    catch (error) {
                        if (active)
                            handlers.error?.(error);
                    }
                };
                const listener = () => void run();
                if (stores?.length) {
                    for (const name of stores) {
                        let set = this.listeners.get(name);
                        if (!set) {
                            set = new Set();
                            this.listeners.set(name, set);
                        }
                        set.add(listener);
                    }
                }
                else {
                    this.globalListeners.add(listener);
                }
                void run();
                return {
                    unsubscribe: () => {
                        active = false;
                        if (stores?.length) {
                            for (const name of stores)
                                this.listeners.get(name)?.delete(listener);
                        }
                        else {
                            this.globalListeners.delete(listener);
                        }
                    }
                };
            }
        };
    }
    async close() {
        await this.ready;
    }
}
