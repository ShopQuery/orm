import type { BaseModel, ModelClass } from './base_model.js';
import type { LocalEntity } from './entity.js';
export type SyncState = 'clean' | 'dirty';
export type LocalCustomOperation = `custom_${string}`;
export type LocalOperation = 'create' | 'update' | 'delete' | 'bulk_create' | 'bulk_update' | LocalCustomOperation;
export type WriteMode = 'sync' | 'local';
export type WriteOptions = {
    mode?: WriteMode;
    serialize?: (rowPayload: unknown) => Record<string, unknown>;
};
export type UpdateOptions = WriteOptions & {
    requireExisting?: boolean;
};
export type BulkUpdateOptions = UpdateOptions;
export type ApiPagination = {
    total: number;
    perPage: number;
    currentPage: number;
    firstPage: number;
    lastPage: number;
};
export type ApiList<T> = {
    meta?: ApiPagination;
    data: T[];
};
export type LocalRequestConfig = Record<string, unknown>;
export type LocalCustomRequest = {
    [key: string]: unknown;
    method: string;
    url: string;
    data?: unknown;
    config?: LocalRequestConfig;
};
export type LocalRestClient = {
    get<Data = any>(url: string, config?: any): Promise<{
        data: Data;
    }>;
    post<Data = any>(url: string, data?: any, config?: any): Promise<{
        data: Data;
    }>;
    put<Data = any>(url: string, data?: any, config?: any): Promise<{
        data: Data;
    }>;
    delete<Data = any>(url: string, config?: any): Promise<{
        data: Data;
    }>;
    request<Data = any>(method: string, url: string, data?: any, config?: any): Promise<{
        data: Data;
    }>;
};
export type LocalEntryStatus = 'pending' | 'syncing' | 'failed';
export type LocalOutboxEntry = {
    id: string;
    entity: string;
    entityId: string;
    operation: LocalOperation;
    payload: Record<string, unknown>;
    attempts: number;
    status: LocalEntryStatus;
    lastError?: string;
    createdAt: string;
    updatedAt: string;
};
export type LocalQueryStatus = 'idle' | 'pending' | 'success' | 'error';
export type LocalQueryMeta = {
    pagination?: ApiPagination;
    ids: string[];
};
export type LocalQueryRecord = {
    id: string;
    entity: string;
    key: unknown[];
    keyHash: string;
    meta?: LocalQueryMeta;
    apiStale: boolean;
    localStale: boolean;
    apiStatus: LocalQueryStatus;
    localStatus: LocalQueryStatus;
    apiStartedAt?: string;
    apiFetchedAt?: string;
    localStartedAt?: string;
    localFetchedAt?: string;
    apiError?: string;
    localError?: string;
    createdAt: string;
    updatedAt: string;
};
export type LocalBlobStatus = 'cached' | 'pending_upload' | 'uploading' | 'pending_download' | 'downloading' | 'pending_delete' | 'failed';
export type LocalBlobVisibility = string;
export type LocalBlobRecord = {
    id?: number;
    path: string;
    type: string;
    content?: Blob;
    size?: number;
    apiUrl?: string;
    uploadUrl?: string;
    visibility?: LocalBlobVisibility;
    status: LocalBlobStatus;
    attempts: number;
    lastError?: string;
    createdAt: string;
    updatedAt: string;
};
export type LocalSnapshotRecord = {
    id: string;
    value: unknown;
    updatedAt: string;
};
export type ColumnDefault<Model = any> = unknown | ((row: Partial<Model>) => unknown);
export type ColumnOptions<Model = any> = {
    default?: ColumnDefault<Model>;
    index?: boolean;
    primary?: boolean;
    search?: boolean;
};
export type ColumnDefinition = ColumnOptions & {
    property: string;
};
export type RelationOptions<Model = any> = ColumnOptions<Model> & {
    mutateApi?: boolean;
};
export type RelationDefinition = {
    property: string;
    model: () => ModelClass;
    mutateApi: boolean;
};
export type ModelRelationInput<Model = any> = RelationOptions<Model> & {
    model: () => ModelClass;
};
export type LocalStoreSchema = {
    primaryKey?: string;
    autoIncrement?: boolean;
    indexes?: string[];
    unique?: string[];
    compound?: string[][];
};
export type LocalSchema = {
    version: number;
    stores: Record<string, LocalStoreSchema>;
};
export type LocalQuerySpec<T = any> = {
    where?: {
        field: keyof T & string;
        op?: '=' | '>=';
        value: unknown;
    };
    filters?: ((row: T) => boolean)[];
    sortBy?: keyof T & string;
    order?: 'asc' | 'desc';
    limit?: number;
};
export type LocalStoreUpdate<T> = Partial<T> | ((row: T) => Partial<T>);
export type LocalObservationSubscription = {
    unsubscribe: () => void;
};
export type LocalObservationHandlers<T> = {
    next: (value: T) => void;
    error?: (error: unknown) => void;
};
export type LocalObservation<T> = {
    subscribe: (handlers: LocalObservationHandlers<T>) => LocalObservationSubscription;
};
export type LocalStore<T = any, K = string> = {
    get(key: K): Promise<T | undefined>;
    bulkGet(keys: K[]): Promise<(T | undefined)[]>;
    put(value: T): Promise<K>;
    bulkPut(values: T[]): Promise<K[]>;
    update(key: K, patch: LocalStoreUpdate<T>): Promise<void>;
    bulkUpdate(updates: {
        key: K;
        changes: Partial<T>;
    }[]): Promise<void>;
    delete(key: K): Promise<void>;
    bulkDelete(keys: K[]): Promise<void>;
    clear(): Promise<void>;
    query(spec?: LocalQuerySpec<T>): Promise<T[]>;
    updateWhere(spec: LocalQuerySpec<T>, patch: LocalStoreUpdate<T>): Promise<void>;
};
export type LocalDriver = {
    open(schema: LocalSchema): Promise<void>;
    store<T = any, K = string>(name: string): LocalStore<T, K>;
    transaction<T>(stores: string[], fn: () => Promise<T>): Promise<T>;
    observe<T>(query: () => T | Promise<T>, stores?: string[]): LocalObservation<T>;
    close(): Promise<void>;
};
export type LocalClock = {
    now: () => string;
    nowMs: () => number;
};
export type LocalErrorReporter = (error: unknown, context?: Record<string, unknown>) => void;
export type LocalBlobTransport = {
    upload: (content: Blob, url: string) => Promise<unknown>;
    download: (url: string) => Promise<Blob>;
};
export type LocalClientOptions = {
    driver: LocalDriver;
    models?: ModelClass[];
    clock?: LocalClock;
    reporter?: LocalErrorReporter;
    blobTransport?: LocalBlobTransport;
    objectUrl?: (blob: Blob) => string;
    revokeObjectUrl?: (url: string) => void;
};
export type Primitive = number | string | boolean | undefined;
export type LocalQueryKeyPart = Primitive | {
    value: Primitive;
} | (() => Primitive);
export type LocalQueryKey = LocalQueryKeyPart[];
export type LocalQueryApiFn<Model extends BaseModel> = (entity: LocalEntity<Model>) => Promise<unknown>;
export type LocalQueryLocalFn<Model extends BaseModel, Data> = (entity: LocalEntity<Model>) => Data | Promise<Data>;
export type ApiListOptions = {
    queryKey?: LocalQueryKey;
} & Record<string, unknown>;
