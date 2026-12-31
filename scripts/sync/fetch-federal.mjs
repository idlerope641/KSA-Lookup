// Fetch selected authoritative federal legal references from govinfo.gov
// (U.S. Code) and ecfr.gov (Code of Federal Regulations). References only.
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { fetchWithTimeout } from './lib.mjs'
const strip = (html) => String(html ?? '').replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<br\s*\/?>/gi,'\n').replace(/<\/(?:p|div|section|h[1-6]|tr|li)>/gi,'\n').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&#x([0-9a-f]+);/gi,(_,n)=>String.fromCharCode(parseInt(n,16))).replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(Number(n))).replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim()
const usc = [
 ['18-242','18 U.S.C. § 242','Deprivation of rights under color of law','title18-partI-chap13-sec242'],
 ['18-111','18 U.S.C. § 111','Assaulting, resisting, or impeding certain officers','title18-partI-chap7-sec111'],
 ['18-922','18 U.S.C. § 922','Unlawful acts (firearms)','title18-partI-chap44-sec922'],
 ['18-924','18 U.S.C. § 924','Penalties (firearms)','title18-partI-chap44-sec924'],
 ['18-1341','18 U.S.C. § 1341','Frauds and swindles','title18-partI-chap63-sec1341'],
 ['18-1510','18 U.S.C. § 1510','Obstruction of criminal investigations','title18-partI-chap73-sec1510'],
 ['18-1951','18 U.S.C. § 1951','Interference with commerce by threats or violence (Hobbs Act)','title18-partI-chap95-sec1951'],
 ['21-841','21 U.S.C. § 841','Prohibited acts A (controlled substances)','title21-chap13-subchapI-partD-sec841'],
 ['21-844','21 U.S.C. § 844','Penalties for simple possession','title21-chap13-subchapI-partD-sec844'],
 ['42-1983','42 U.S.C. § 1983','Civil action for deprivation of rights','title42-chap21-subchapI-sec1983'],
 ['8-1324','8 U.S.C. § 1324','Bringing in and harboring certain aliens','title8-chap12-subchapII-partVIII-sec1324'],
 ['8-1325','8 U.S.C. § 1325','Improper entry by alien','title8-chap12-subchapII-partVIII-sec1325'],
]
const cfr = [
 ['cfr-50-20','50 C.F.R. Part 20','Migratory Bird Hunting','50','20'],
 ['cfr-50-21','50 C.F.R. Part 21','Migratory Bird Permits','50','21'],
 ['cfr-50-27','50 C.F.R. Part 27','Prohibited Activities (National Wildlife Refuge System)','50','27'],
 ['cfr-33-83','33 C.F.R. Part 83','Navigation Rules','33','83'],
 ['cfr-49-383','49 C.F.R. Part 383','Commercial Driver\'s License Standards; Requirements and Penalties','49','383'],
 ['cfr-49-40','49 C.F.R. Part 40','Procedures for Transportation Workplace Drug and Alcohol Testing Programs','49','40'],
]
const items = []
for (const [id, citation, title, path] of usc) {
 try { const url=`https://www.govinfo.gov/content/pkg/USCODE-2023-title${path.split('-')[0].replace('title','')}/html/USCODE-2023-${path}.htm`; const html=await fetchWithTimeout(url,{timeoutMs:25000,retries:2}); const text=strip(html); if(text.length<150) throw new Error('short'); items.push({ id, citation, title, sourceUrl:url, publisher:'U.S. Government Publishing Office (govinfo.gov)', text, contentHashSha256:createHash('sha256').update(text).digest('hex'), fetchedAt:new Date().toISOString() }); console.log('USC',citation,text.length); } catch(e){ console.log('SKIP USC',citation,e.message); }
}
for (const [id, citation, title, titleNum, part] of cfr) {
 try { const url=`https://www.ecfr.gov/api/versioner/v1/full/2026-12-01/title-${titleNum}.xml?part=${part}`; const xml=await fetchWithTimeout(url,{timeoutMs:30000,retries:2}); const text=strip(xml); if(text.length<150) throw new Error('short'); items.push({ id, citation, title, sourceUrl:url, publisher:'U.S. National Archives — eCFR (ecfr.gov)', text, contentHashSha256:createHash('sha256').update(text).digest('hex'), fetchedAt:new Date().toISOString() }); console.log('CFR',citation,text.length); } catch(e){ console.log('SKIP CFR',citation,e.message); }
}
if(items.length<10) throw new Error('too few federal references: '+items.length)
const dataset={schema:1,generatedAt:new Date().toISOString(),source:{name:'Federal legal references — U.S. Code and C.F.R.',url:'https://www.govinfo.gov/ and https://www.ecfr.gov/',note:'Selected federal legal references. Reference only — not offenses. Verify current official text before use.'},counts:{sections:items.length,usc:items.filter(x=>x.id.startsWith('18-')||/^(?:21|42|8)-/.test(x.id)).length,cfr:items.filter(x=>x.id.startsWith('cfr-')).length},items}
writeFileSync('data/federal.json',JSON.stringify(dataset)+'\n'); console.log('federal saved',dataset.counts);
