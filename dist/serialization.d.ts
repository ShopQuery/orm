import type { BaseModel, ModelClass } from '#/base_model.js';
export declare const markSynced: <Model extends BaseModel>(row: Model, timestamp: string) => Model;
export declare const createApiPayload: <Model extends BaseModel>(model: ModelClass<Model>, row: Model) => Record<string, unknown>;
export declare const buildApiPayload: <Model extends BaseModel>(model: ModelClass<Model>, row: Model, serialize?: (rowPayload: unknown) => Record<string, unknown>) => Record<string, unknown>;
export declare const apiParams: <Model extends BaseModel>(model: ModelClass<Model>, params?: Record<string, unknown>) => Record<string, unknown> | undefined;
export declare const applyDefaults: <Model extends BaseModel>(model: ModelClass<Model>, payload: Partial<Model>) => Partial<Model>;
export declare const toModel: <Model extends BaseModel>(model: ModelClass<Model>, payload: Partial<Model>, timestamp: string) => Model;
export declare const fromApi: <Model extends BaseModel>(model: ModelClass<Model>, payload: Partial<Model>, timestamp: string) => Model;
