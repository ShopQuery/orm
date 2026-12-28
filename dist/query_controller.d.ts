import type { BaseModel } from '#/base_model.js';
import type { LocalClient } from '#/client.js';
import type { LocalEntity } from '#/entity.js';
import type { LocalQueryApiFn, LocalQueryKey, LocalQueryLocalFn } from '#/types.js';
export declare class LocalQueryController<Model extends BaseModel, Data> {
    private readonly client;
    readonly entity: LocalEntity<Model>;
    private readonly queryKey;
    private readonly apiFn;
    private readonly localFn;
    constructor(client: LocalClient, entity: LocalEntity<Model>, queryKey: LocalQueryKey, apiFn: LocalQueryApiFn<Model>, localFn: LocalQueryLocalFn<Model, Data>);
    identity(): {
        id: string;
        key: unknown[];
        keyHash: string;
    };
    record(): Promise<import("#/types.js").LocalQueryRecord | undefined>;
    ensureRecord(): Promise<{
        record: import("#/types.js").LocalQueryRecord;
        isNew: boolean;
    }>;
    runInitial(skipApi?: boolean): Promise<Data>;
    local(): Promise<Data>;
    refreshApi(options?: {
        markLocalStale?: boolean;
    }): Promise<unknown>;
    markApiStale(): Promise<void>;
    markLocalStale(): Promise<void>;
    private errorMessage;
}
