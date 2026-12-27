const resolvePart = (value) => {
    if (typeof value === 'function')
        return resolvePart(value());
    if (Array.isArray(value))
        return value.map(resolvePart);
    if (value && typeof value === 'object') {
        if ('value' in value)
            return resolvePart(value.value);
        return Object.fromEntries(Object.entries(value).map(([key, nested]) => [key, resolvePart(nested)]));
    }
    return value;
};
export const resolveQueryKey = (key) => resolvePart(key);
export const serializeQueryKey = (key) => JSON.stringify(resolvePart(key));
