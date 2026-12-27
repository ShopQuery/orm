import type { LocalDriver, LocalObservation, LocalSchema, LocalStore } from '../types.js';
export declare class MemoryDriver implements LocalDriver {
    private schema?;
    private stores;
    private nextIds;
    private listeners;
    private globalListeners;
    private ready;
    private queue;
    open(schema: LocalSchema): Promise<void>;
    store<T = any, K = string>(name: string): LocalStore<T, K>;
    transaction<T>(stores: string[], fn: () => Promise<T>): Promise<T>;
    observe<T>(query: () => T | Promise<T>, stores?: string[]): LocalObservation<T>;
    close(): Promise<void>;
}
