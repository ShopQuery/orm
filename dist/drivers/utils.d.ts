import type { LocalQuerySpec, LocalStoreUpdate } from '../types.js';
export declare const cloneValue: <T>(value: T) => T;
export declare const matchesWhere: <T>(row: T, where?: LocalQuerySpec<T>['where']) => boolean;
export declare const applyQuerySpec: <T>(rows: T[], spec?: LocalQuerySpec<T>) => T[];
export declare const resolveUpdate: <T>(row: T, patch: LocalStoreUpdate<T>) => Partial<T>;
