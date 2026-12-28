import type { BaseModel, ModelClass } from './base_model.js';
import type { LocalClient } from './client.js';
import type { ApiListOptions, BulkUpdateOptions, LocalCustomRequest, UpdateOptions, WriteOptions } from './types.js';
export declare class LocalEntity<Model extends BaseModel> {
    readonly client: LocalClient;
    readonly model: ModelClass<Model>;
    constructor(client: LocalClient, model: ModelClass<Model>);
    get entity(): string;
    private get store();
    private hydrate;
    get(id: string): Promise<Model | null>;
    getMany(ids: string[]): Promise<Model[]>;
    all(): Promise<Model[]>;
    locallyChangedAfter(since: string): Promise<Map<string, Model>>;
    fetchList(options?: ApiListOptions): Promise<{
        data: Model[];
        meta: {
            perPage: number;
            currentPage: number;
            firstPage: number;
            lastPage: number;
            total: number;
        } | undefined;
    }>;
    localList(queryKey: string): Promise<Model[]>;
    fetchShow(id: string, params?: Record<string, unknown>): Promise<Model>;
    localShow(id: string): Promise<Model | null>;
    create(payload: Partial<Model>, options?: WriteOptions): Promise<Model>;
    bulkCreate(payloads: Partial<Model>[], options?: WriteOptions): Promise<Model[]>;
    update(id: string, patch: Partial<Model>, options?: UpdateOptions): Promise<Model>;
    bulkUpdate(patches: (Partial<Model> & {
        id: string;
    })[], options?: BulkUpdateOptions): Promise<Model[]>;
    remove(id: string, options?: WriteOptions): Promise<void>;
    custom(operation: string, entityId: string, request: LocalCustomRequest): Promise<void>;
    saveFromApi(payload: Partial<Model>): Promise<Model>;
}
