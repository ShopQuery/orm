import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const distDir = path.resolve('dist')

const rewriteSpecifier = (file, specifier) => {
  if (!specifier.startsWith('~/')) return specifier
  const target = path.join(distDir, specifier.slice(2))
  let relative = path
    .relative(path.dirname(file), target)
    .split(path.sep)
    .join('/')
  if (!relative.startsWith('.')) relative = `./${relative}`
  return relative
}

const rewriteFile = async (file) => {
  const source = await readFile(file, 'utf8')
  const next = source.replace(
    /((?:\bfrom\s*|\bimport\s*(?:\(\s*)?)['"])(~\/[^'"]+)(['"])/g,
    (_, prefix, specifier, suffix) =>
      `${prefix}${rewriteSpecifier(file, specifier)}${suffix}`
  )
  if (next !== source) await writeFile(file, next)
}

const walk = async (dir) => {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await walk(fullPath)
    } else if (entry.name.endsWith('.js') || entry.name.endsWith('.d.ts')) {
      await rewriteFile(fullPath)
    }
  }
}

await walk(distDir)
