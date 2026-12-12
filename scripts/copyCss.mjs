import { cpSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const copy = (directory) => {
  for (const entry of readdirSync(join('src', directory), { withFileTypes: true })) {
    if (entry.isDirectory()) copy(join(directory, entry.name))
    if (entry.name.endsWith('.css')) cpSync(join('src', directory, entry.name), join('dist', directory, entry.name))
  }
}

copy('')
