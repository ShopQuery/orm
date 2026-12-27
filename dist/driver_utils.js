export const cloneValue = (value) => {
    if (value === null || typeof value !== 'object')
        return value;
    try {
        return structuredClone(value);
    }
    catch {
        return value;
    }
};
export const matchesWhere = (row, where) => {
    if (!where)
        return true;
    const value = row[where.field];
    const expected = where.value;
    if (where.op === '>=')
        return String(value ?? '') >= String(expected ?? '');
    return value === expected;
};
export const applyQuerySpec = (rows, spec) => {
    let result = rows.filter((row) => matchesWhere(row, spec?.where));
    if (spec?.filters?.length) {
        for (const filter of spec.filters)
            result = result.filter(filter);
    }
    if (spec?.sortBy) {
        const field = spec.sortBy;
        const direction = spec.order === 'desc' ? -1 : 1;
        result = [...result].sort((first, second) => {
            const a = first[field];
            const b = second[field];
            if (a === b)
                return 0;
            if (a === undefined || a === null)
                return 1;
            if (b === undefined || b === null)
                return -1;
            return a > b ? direction : -direction;
        });
    }
    else if (spec?.order === 'desc') {
        result = [...result].reverse();
    }
    if (spec?.limit !== undefined)
        result = result.slice(0, spec.limit);
    return result;
};
export const resolveUpdate = (row, patch) => (typeof patch === 'function' ? patch(row) : patch);
