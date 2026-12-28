import { makeId } from '#/id.js';
import { getColumns, getRelations } from '#/schema.js';
export const markSynced = (row, timestamp) => {
    row.syncState = 'clean';
    row.lastSyncedAt = timestamp;
    return row;
};
export const createApiPayload = (model, row) => {
    const { syncState: _syncState, localUpdatedAt: _localUpdatedAt, lastSyncedAt: _lastSyncedAt, deletedAt: _deletedAt, ...payload } = row;
    for (const relation of getRelations(model)) {
        if (!relation.mutateApi)
            delete payload[relation.property];
    }
    return payload;
};
export const buildApiPayload = (model, row, serialize) => {
    const payload = createApiPayload(model, row);
    return serialize ? serialize(payload) : payload;
};
export const apiParams = (model, params) => {
    const relationNames = getRelations(model).map(({ property }) => property);
    if (!relationNames.length)
        return params;
    const value = params?.relations;
    const existing = Array.isArray(value)
        ? value.filter((item) => typeof item === 'string')
        : typeof value === 'string'
            ? [value]
            : [];
    return {
        ...params,
        relations: Array.from(new Set([...existing, ...relationNames]))
    };
};
const resolveDefault = (value, row) => {
    const resolved = typeof value === 'function' ? value(row) : value;
    if (!resolved || typeof resolved !== 'object')
        return resolved;
    return structuredClone(resolved);
};
export const applyDefaults = (model, payload) => {
    const row = { ...payload };
    const record = row;
    for (const column of getColumns(model)) {
        if (!('default' in column) || record[column.property] !== undefined)
            continue;
        record[column.property] = resolveDefault(column.default, row);
    }
    return row;
};
export const toModel = (model, payload, timestamp) => {
    const row = applyDefaults(model, payload);
    return Object.assign(new model(), {
        ...row,
        id: row.id ?? makeId(),
        createdAt: row.createdAt ?? timestamp,
        updatedAt: timestamp,
        localUpdatedAt: timestamp,
        syncState: 'dirty'
    });
};
export const fromApi = (model, payload, timestamp) => {
    return Object.assign(new model(), applyDefaults(model, {
        ...payload,
        syncState: 'clean',
        lastSyncedAt: timestamp
    }));
};
