import { BaseApi } from './base_api.js';
const BASE_COLUMNS = [
    { property: 'id', primary: true },
    { property: 'createdAt', index: true },
    { property: 'updatedAt', index: true },
    { property: 'syncState', index: true },
    { property: 'localUpdatedAt' },
    { property: 'lastSyncedAt' }
];
const columnsByModel = new WeakMap();
const relationsByModel = new WeakMap();
const modelsByEntity = new Map();
const ensureColumns = (model) => {
    let columns = columnsByModel.get(model);
    if (columns)
        return columns;
    columns = new Map();
    columnsByModel.set(model, columns);
    return columns;
};
export const registerColumn = (model, column) => {
    ensureColumns(model).set(column.property, column);
};
export const registerModelColumns = (model, columns) => {
    columnsByModel.set(model, new Map(columns.map((column) => [column.property, column])));
};
export const registerRelation = (model, relation) => {
    let relations = relationsByModel.get(model);
    if (!relations) {
        relations = new Map();
        relationsByModel.set(model, relations);
    }
    relations.set(relation.property, relation);
};
export const registerModelRelations = (model, relations) => {
    relationsByModel.set(model, new Map(relations.map((relation) => [relation.property, relation])));
};
export const registerModel = (model) => {
    const hasOwnApi = Object.prototype.hasOwnProperty.call(model, 'api');
    if (!hasOwnApi || !model.api.endpoint)
        model.api = new BaseApi(model.entity);
    modelsByEntity.set(model.entity, model);
};
export const getModel = (entity) => modelsByEntity.get(entity);
export const getModels = () => Array.from(modelsByEntity.values());
const chainFor = (model) => {
    const chain = [];
    let current = model;
    while (typeof current === 'function' && current.name) {
        chain.unshift(current);
        current = Object.getPrototypeOf(current);
    }
    return chain;
};
export const getColumns = (model) => {
    const columns = new Map();
    for (const column of BASE_COLUMNS)
        columns.set(column.property, column);
    for (const item of chainFor(model)) {
        columnsByModel.get(item)?.forEach((column) => {
            columns.set(column.property, column);
        });
    }
    return Array.from(columns.values());
};
export const getRelations = (model) => {
    const relations = new Map();
    for (const item of chainFor(model)) {
        relationsByModel.get(item)?.forEach((relation) => {
            relations.set(relation.property, relation);
        });
    }
    return Array.from(relations.values());
};
export const buildLocalSchema = (models = getModels(), version = 16) => {
    const stores = {
        blobs: {
            autoIncrement: true,
            indexes: ['type', 'status', 'updatedAt'],
            unique: ['path']
        },
        outbox: {
            indexes: [
                'entity',
                'entityId',
                'operation',
                'status',
                'createdAt',
                'updatedAt'
            ],
            compound: [['operation', 'entity', 'entityId']]
        },
        queries: {
            indexes: [
                'entity',
                'keyHash',
                'apiStale',
                'localStale',
                'apiStatus',
                'localStatus',
                'updatedAt'
            ]
        },
        snapshots: { indexes: ['updatedAt'] }
    };
    for (const model of models) {
        const indexes = [];
        for (const { index, primary, property } of getColumns(model)) {
            if (index && !primary)
                indexes.push(property);
        }
        stores[model.entity] = { indexes };
    }
    return { version, stores };
};
