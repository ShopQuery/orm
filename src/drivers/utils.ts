import type { LocalQuerySpec, LocalStoreUpdate } from '#/types.js'

export const cloneValue = <T>(value: T): T => {
  if (value === null || typeof value !== 'object') return value
  try {
    return structuredClone(value)
  } catch {
    return value
  }
}

export const matchesWhere = <T>(row: T, where?: LocalQuerySpec<T>['where']) => {
  if (!where) return true
  const value = (row as Record<string, unknown>)[where.field]
  const expected = where.value
  if (where.op === '>=') return String(value ?? '') >= String(expected ?? '')
  return value === expected
}

export const applyQuerySpec = <T>(rows: T[], spec?: LocalQuerySpec<T>): T[] => {
  let result = rows.filter((row) => matchesWhere(row, spec?.where))

  if (spec?.filters?.length) {
    for (const filter of spec.filters) result = result.filter(filter)
  }

  if (spec?.sortBy) {
    const field = spec.sortBy
    const direction = spec.order === 'desc' ? -1 : 1
    result = [...result].sort((first, second) => {
      const a = (first as Record<string, unknown>)[field]
      const b = (second as Record<string, unknown>)[field]
      if (a === b) return 0
      if (a === undefined || a === null) return 1
      if (b === undefined || b === null) return -1
      return a > b ? direction : -direction
    })
  } else if (spec?.order === 'desc') {
    result = [...result].reverse()
  }

  if (spec?.limit !== undefined) result = result.slice(0, spec.limit)
  return result
}

export const resolveUpdate = <T>(
  row: T,
  patch: LocalStoreUpdate<T>
): Partial<T> => (typeof patch === 'function' ? patch(row) : patch)
