import { registerModel, registerModelColumns, registerModelRelations } from '#/schema.js';
const metadataSymbol = Symbol.for('Symbol.metadata');
if (!Symbol.metadata) {
    Object.defineProperty(Symbol, 'metadata', {
        value: metadataSymbol,
        configurable: true
    });
}
const metadataKey = Symbol('sq.local.decorator.metadata');
const metadataRecord = (target) => target;
const getOwnMetadata = (metadata) => {
    const record = metadataRecord(metadata);
    if (Object.prototype.hasOwnProperty.call(record, metadataKey)) {
        return record[metadataKey];
    }
    const own = {
        columns: new Map(),
        relations: new Map()
    };
    Object.defineProperty(record, metadataKey, {
        value: own,
        enumerable: false,
        configurable: true,
        writable: true
    });
    return own;
};
const readOwnMetadata = (metadata) => {
    if (!metadata)
        return undefined;
    const record = metadataRecord(metadata);
    if (!Object.prototype.hasOwnProperty.call(record, metadataKey))
        return undefined;
    return record[metadataKey];
};
export const column = (options = {}) => {
    return (_value, context) => {
        const property = String(context.name);
        getOwnMetadata(context.metadata).columns.set(property, {
            property,
            ...options
        });
    };
};
export const relation = (model, options = {}) => (_value, context) => {
    const { mutateApi = false, ...columnOptions } = options;
    const property = String(context.name);
    const metadata = getOwnMetadata(context.metadata);
    metadata.columns.set(property, { property, ...columnOptions });
    metadata.relations.set(property, { property, model, mutateApi });
};
export const localModel = (model, context) => {
    const metadata = readOwnMetadata(context.metadata);
    if (metadata) {
        registerModelColumns(model, Array.from(metadata.columns.values()));
        registerModelRelations(model, Array.from(metadata.relations.values()));
    }
    context.addInitializer(() => {
        registerModel(model);
    });
    return model;
};
