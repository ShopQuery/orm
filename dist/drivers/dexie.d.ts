import type { LocalDriver, LocalObservation, LocalSchema, LocalStore } from '../types.js';
export declare class DexieDriver implements LocalDriver {
    private readonly databaseName;
    private db?;
    private ready;
    constructor(databaseName?: string);
    open(schema: LocalSchema): Promise<void>;
    private get database();
    private table;
    store<T = any, K = string>(name: string): LocalStore<T, K>;
    transaction<T>(stores: string[], fn: () => Promise<T>): Promise<T>;
    observe<T>(query: () => T | Promise<T>, _stores?: string[]): LocalObservation<T>;
    close(): Promise<void>;
}
