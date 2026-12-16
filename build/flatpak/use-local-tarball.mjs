// Writes a copy of the Flatpak manifest that builds from a local release
// tarball instead of the GitHub release download, for CI and local tests.
//
// Usage: node build/flatpak/use-local-tarball.mjs <solidtime-<arch>.tar.gz>
// Output: build/flatpak/io.solidtime.Solidtime.local.yml

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const tarball = process.argv[2]
if (!tarball || !existsSync(tarball)) {
    console.error(
        'Usage: node build/flatpak/use-local-tarball.mjs <path/to/solidtime-<arch>.tar.gz>'
    )
    process.exit(1)
}

const dir = dirname(fileURLToPath(import.meta.url))
const manifestPath = join(dir, 'io.solidtime.Solidtime.yml')
const outputPath = join(dir, 'io.solidtime.Solidtime.local.yml')

const lines = readFileSync(manifestPath, 'utf8').split('\n')
const archiveStart = /^(\s*)- type: archive\s*$/

// Every source list item at the archive's indent ends the archive block.
const output = []
let replaced = false
for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(archiveStart)
    if (!match) {
        output.push(lines[i])
        continue
    }
    const indent = match[1]
    let end = i + 1
    while (end < lines.length && lines[end].startsWith(indent + ' ')) end++
    if (!replaced) {
        output.push(
            `${indent}- type: archive`,
            `${indent}  dest: solidtime`,
            `${indent}  path: ${resolve(tarball)}`
        )
        replaced = true
    }
    i = end - 1
}

if (!replaced) {
    console.error(`No archive source found in ${manifestPath}`)
    process.exit(1)
}

writeFileSync(outputPath, output.join('\n'))
console.log(`Wrote ${outputPath} using ${resolve(tarball)}`)
