import type { BaseModel, ModelClass } from '#/base_model.js';
import type { LocalClient } from '#/client.js';
import type { LocalQueryKey, LocalQueryMeta, LocalQueryRecord } from '#/types.js';
export declare class QueryCache {
    private readonly client;
    constructor(client: LocalClient);
    identity<Model extends BaseModel>(model: ModelClass<Model>, queryKey: LocalQueryKey): {
        id: string;
        key: unknown[];
        keyHash: string;
    };
    ensureRecord<Model extends BaseModel>(model: ModelClass<Model>, queryKey: LocalQueryKey): Promise<{
        record: LocalQueryRecord;
        isNew: boolean;
    }>;
    saveMeta<Model extends BaseModel>(model: ModelClass<Model>, queryKey: LocalQueryKey, meta: LocalQueryMeta): Promise<void>;
    markAllApiStale(): Promise<void>;
}
