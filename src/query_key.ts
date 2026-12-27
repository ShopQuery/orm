const resolvePart = (value: unknown): unknown => {
  if (typeof value === 'function')
    return resolvePart((value as () => unknown)())
  if (Array.isArray(value)) return value.map(resolvePart)
  if (value && typeof value === 'object') {
    if ('value' in value)
      return resolvePart((value as { value: unknown }).value)
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [key, resolvePart(nested)])
    )
  }
  return value
}

export const resolveQueryKey = (key: unknown): unknown[] =>
  resolvePart(key) as unknown[]

export const serializeQueryKey = (key: unknown): string =>
  JSON.stringify(resolvePart(key))
