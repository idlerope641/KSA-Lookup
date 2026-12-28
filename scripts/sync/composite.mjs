// Parse the Revisor's "New, Amended & Repealed — By KSA" composite PDF (text
// already extracted by pdftotext.mjs) into records.
export function parseComposite(text) {
  const records = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    // A record starts with a K.S.A. code, occasionally followed by "(Supp.)",
    // then a type keyword. Codes look like: 1-202, 8-145d, 8-1,125, 21-6205a,
    // 22a-102, 75-6708.
    const re = /([0-9]+[a-z]?-[0-9](?:[0-9,]*)??[0-9,]*[a-z]?)\s*(?:\(Supp\.\))?\s*(New|Am|Rep)\b/g
    let m
    while ((m = re.exec(line))) {
      const code = m[1]
      const type = m[2]
      const tail = line.slice(m.index + m[0].length)
      const eff = tail.match(/(\d{1,2}\/\d{1,2}\/\d{4})/)
      records.push({
        code,
        type: type === 'New' ? 'new' : type === 'Am' ? 'amended' : 'repealed',
        effective: eff ? eff[1] : '',
        delayed: /delayed effective date/i.test(tail),
      })
    }
  }
  return records
}

export function chapterOf(code) {
  const m = code.match(/^(\d+)[a-z]?-/)
  return m ? m[1] : ''
}
