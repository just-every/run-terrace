import { readFile, writeFile } from 'node:fs/promises'

const example = new URL('./', import.meta.url)
const root = new URL('../../', example)
const brand = await readFile(new URL('branding.json', example), 'utf8')
const profile = await readFile(new URL('workspace.json', example), 'utf8')
const { primaryColor } = JSON.parse(brand)
const theme = new URL('public/rer-theme.css', root)
const css = await readFile(theme, 'utf8')
const stockAccent = '--rer-accent:#12163A'
const exampleAccent = `--rer-accent:${primaryColor}`

const updates = [
 [new URL('src/branding.json', root), brand, { name: 'Terrace', primaryColor: '#12163A' }],
 [new URL('src/workspace.json', root), profile, {}],
]
for (const [path, content, stock] of updates) {
 const local = JSON.parse(await readFile(path, 'utf8'))
 if (JSON.stringify(local) !== JSON.stringify(stock) && JSON.stringify(local) !== JSON.stringify(JSON.parse(content))) {
  throw new Error(`Existing customisations in ${path.pathname}. Apply the example values manually.`)
 }
}
if (!css.includes(stockAccent) && !css.includes(exampleAccent)) {
 throw new Error('Existing primary accent in public/rer-theme.css. Apply the example colour manually.')
}
for (const [path, content] of updates) await writeFile(path, content)
await writeFile(theme, css.replace(stockAccent, exampleAccent))
console.log('Harbour & Vine branding applied. Start this checkout with rer dev.')
