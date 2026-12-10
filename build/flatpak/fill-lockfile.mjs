// Adds the `resolved` and `integrity` fields npm sometimes leaves out of
// package-lock.json. flatpak-node-generator needs both to download every
// package for the offline Flatpak build. Versions are not changed.
//
// Usage: node build/flatpak/fill-lockfile.mjs [package-lock.json]
import { readFile, writeFile } from 'node:fs/promises'

const lockPath = process.argv[2] ?? 'package-lock.json'
const registry = 'https://registry.npmjs.org'
async function fill([key, entry]) {
    // Aliased packages (npm:foo@x) keep the real package name in `name`.
    const name = entry.name ?? key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length)
    const response = await fetch(`${registry}/${name.replace('/', '%2f')}/${entry.version}`)
    if (!response.ok) {
        throw new Error(`${name}@${entry.version}: registry responded with ${response.status}`)
    }
    const { dist } = await response.json()
    entry.resolved = dist.tarball
    entry.integrity = dist.integrity
}

async function main() {
    const lock = JSON.parse(await readFile(lockPath, 'utf8'))
    const missing = Object.entries(lock.packages).filter(
        ([key, entry]) => key && !entry.link && (!entry.resolved || !entry.integrity)
    )

    const queue = [...missing]
    await Promise.all(
        Array.from({ length: 16 }, async () => {
            while (queue.length > 0) await fill(queue.shift())
        })
    )

    await writeFile(lockPath, JSON.stringify(lock, null, 4) + '\n')
    console.log(`Filled ${missing.length} lockfile entries`)
}

main().catch((error) => {
    console.error(error)
    process.exit(1)
})
