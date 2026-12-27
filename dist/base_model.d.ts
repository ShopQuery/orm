import { BaseApi } from './base_api.js';
import type { ApiListOptions, BulkUpdateOptions, LocalCustomRequest, LocalRestClient, SyncState, UpdateOptions, WriteOptions } from './types.js';
export type ModelStatic = (new () => BaseModel) & {
    entity: string;
    searchFields: string[];
    api: BaseApi<any>;
};
export type ModelClass<Model extends BaseModel = BaseModel> = ModelStatic & {
    new (): Model;
};
export declare class BaseModel {
    [key: string]: unknown;
    id: string;
    createdAt: string;
    updatedAt: string;
    syncState?: SyncState;
    localUpdatedAt?: string;
    lastSyncedAt?: string;
    static readonly MAX_ATTEMPTS = 100;
    static entity: string;
    static searchFields: string[];
    static api: BaseApi<any>;
    static local<Model extends BaseModel>(this: ModelClass<Model>): import("./entity.js").LocalEntity<Model>;
    static create<Model extends BaseModel>(this: ModelClass<Model>, payload: Partial<Model>, options?: WriteOptions): Promise<Model>;
    static bulkCreate<Model extends BaseModel>(this: ModelClass<Model>, payloads: Partial<Model>[], options?: WriteOptions): Promise<Model[]>;
    static update<Model extends BaseModel>(this: ModelClass<Model>, id: string, patch: Partial<Model>, options?: UpdateOptions): Promise<Model>;
    static bulkUpdate<Model extends BaseModel>(this: ModelClass<Model>, patches: (Partial<Model> & {
        id: string;
    })[], options?: BulkUpdateOptions): Promise<Model[]>;
    static remove<Model extends BaseModel>(this: ModelClass<Model>, id: string, options?: WriteOptions): Promise<void>;
    static custom<Model extends BaseModel>(this: ModelClass<Model>, operation: string, entityId: string, request: LocalCustomRequest): Promise<void>;
    static get<Model extends BaseModel>(this: ModelClass<Model>, id: string): Promise<Model | null>;
    static localShow<Model extends BaseModel>(this: ModelClass<Model>, id: string): Promise<Model | null>;
    static getMany<Model extends BaseModel>(this: ModelClass<Model>, ids: string[]): Promise<Model[]>;
    static all<Model extends BaseModel>(this: ModelClass<Model>): Promise<Model[]>;
    static localList<Model extends BaseModel>(this: ModelClass<Model>, queryKey: string): Promise<Model[]>;
    static fetchList<Model extends BaseModel>(this: ModelClass<Model>, options?: ApiListOptions): Promise<{
        data: Model[];
        meta: {
            total: number;
            perPage: number;
            currentPage: number;
            firstPage: number;
            lastPage: number;
        } | undefined;
    }>;
    static fetchShow<Model extends BaseModel>(this: ModelClass<Model>, id: string, params?: Record<string, unknown>): Promise<Model>;
    static apiList<Model extends BaseModel>(this: ModelClass<Model>, rest: LocalRestClient, options?: ApiListOptions): Promise<{
        data: Model[];
        meta: {
            total: number;
            perPage: number;
            currentPage: number;
            firstPage: number;
            lastPage: number;
        } | undefined;
    }>;
    static apiShow<Model extends BaseModel>(this: ModelClass<Model>, rest: LocalRestClient, id: string, params?: Record<string, unknown>): Promise<Model>;
    static saveFromApi<Model extends BaseModel>(this: ModelClass<Model>, payload: Partial<Model>): Promise<Model>;
    static locallyChangedAfter<Model extends BaseModel>(this: ModelClass<Model>, since: string): Promise<Map<string, Model>>;
    static fromApi<Model extends BaseModel>(this: ModelClass<Model>, payload: Partial<Model>, timestamp?: string): Model;
    static toModel<Model extends BaseModel>(this: ModelClass<Model>, payload: Partial<Model>, timestamp?: string): Model;
    static createApiPayload<Model extends BaseModel>(this: ModelClass<Model>, row: Model): Record<string, unknown>;
    static buildApiPayload<Model extends BaseModel>(this: ModelClass<Model>, row: Model, serialize?: (rowPayload: unknown) => Record<string, unknown>): Record<string, unknown>;
    static apiParams<Model extends BaseModel>(this: ModelClass<Model>, params?: Record<string, unknown>): Record<string, unknown> | undefined;
    static markSynced<Model extends BaseModel>(row: Model, timestamp?: string): Model;
    static clearDb(): Promise<void>;
    static invalidateQueries(entity: string, options?: {
        apiStale?: boolean;
        localStale?: boolean;
    }): Promise<void>;
}
