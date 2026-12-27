import { type LocalClient } from './client.js';
export declare class RetryOutbox {
    private readonly client;
    private static readonly intervalMs;
    private static readonly baseDelayMs;
    private static readonly maxDelayMs;
    private static readonly staleEntryAgeMs;
    static start(client?: LocalClient): RetryOutbox;
    static retryNow(entryId: string, client?: LocalClient): Promise<RetryOutbox>;
    static discard(entryId: string, client?: LocalClient): Promise<void>;
    private interval?;
    private isRunning;
    private recovered;
    constructor(client?: LocalClient);
    start(): void;
    stop(): void;
    retryNow(entryId: string): Promise<void>;
    tick(): Promise<void>;
    private isStale;
    private isRetryDue;
    private retryDelay;
}
