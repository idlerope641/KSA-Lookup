// Extract text from a PDF via pdfjs-dist. Export for the pipeline; also run
// standalone to dump a PDF's text (node pdftotext.mjs file.pdf > out.txt).
import { readFileSync } from 'node:fs'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

export async function extractPdfText(data) {
  const doc = await getDocument({ data, useSystemFonts: true, disableFontFace: false }).promise
  let out = ''
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const content = await page.getTextContent()
    out += content.items.map((it) => ('str' in it ? it.str : '')).join(' ') + '\n'
  }
  return out
}

if (process.argv[1] && process.argv[1].endsWith('pdftotext.mjs')) {
  const data = new Uint8Array(readFileSync(process.argv[2]))
  const text = await extractPdfText(data)
  process.stdout.write(text)
}
