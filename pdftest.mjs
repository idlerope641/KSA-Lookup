import { readFileSync } from 'node:fs'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

const data = new Uint8Array(readFileSync(process.argv[2]))
const doc = await getDocument({ data, useSystemFonts: true }).promise
console.log('pages:', doc.numPages)
for (let i = 1; i <= doc.numPages; i++) {
  const page = await doc.getPage(i)
  const c = await page.getTextContent()
  const txt = c.items.map((it) => ('str' in it ? it.str : '')).join(' ')
  console.log(`--- page ${i} (${txt.length} chars) ---`)
  console.log(txt.slice(0, 400))
}
