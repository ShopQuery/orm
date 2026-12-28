import type { LocalClient } from '#/client.js';
export declare class SnapshotCache {
    private readonly client;
    constructor(client: LocalClient);
    get<T = unknown>(id: string): Promise<T | undefined>;
    set(id: string, value: unknown): Promise<void>;
    setForKey(key: unknown, value: unknown): Promise<void>;
    delete(id: string): Promise<void>;
    clear(): Promise<void>;
}
