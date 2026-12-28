import type { BaseModel } from '#/base_model.js';
import type { ApiList, LocalRestClient } from '#/types.js';
export type ApiListParams = Record<string, unknown>;
export declare class BaseApi<Model extends BaseModel> {
    readonly endpoint: string;
    constructor(endpoint: string);
    params: ApiListParams;
    list(rest: LocalRestClient, params?: ApiListParams): Promise<ApiList<Model>>;
    show(rest: LocalRestClient, id: string, params?: ApiListParams): Promise<Model>;
    create(rest: LocalRestClient, model: Partial<Model>): Promise<Model>;
    update(rest: LocalRestClient, id: string, model: Partial<Model>): Promise<Model>;
    delete(rest: LocalRestClient, id: string): Promise<void>;
    bulkCreate(_rest: LocalRestClient, _models: Model[]): Promise<Model[]>;
    bulkUpdate(_rest: LocalRestClient, _models: (Partial<Model> & {
        id: string;
    })[]): Promise<Model[]>;
    protected apiPayload(model: Partial<Model>): Record<string, unknown>;
    private notImplemented;
}
