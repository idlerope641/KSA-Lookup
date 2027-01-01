import assert from 'node:assert/strict'
import { buildEngine } from '../../lib/smart/engine.mjs'
const titles = ['Ignition interlock device', 'Motor vehicle liability insurance', 'Headlight requirements', 'Criminal trespass', 'Boat registration']
const docs = titles.map((title,i)=>({id:String(i),title,aliases:[],elements:[],category:'Traffic'}))
const engine = buildEngine({docs,statutes:{}})
for (const [word,id] of [['interlock','0'],['insurance','1'],['headlight','2'],['trespass','3'],['registration','4']]) {
  for(let n=3;n<word.length;n++) {
    const query=word.slice(0,n)
    assert(engine.search(query,{minScore:100000}).results.some(r=>r.id===id),query)
  }
}
assert(engine.search('trespass',{minScore:0}).results.some(r=>r.id==='3'))
assert(engine.search('motor veh insur',{minScore:100000}).results.some(r=>r.id==='1'))
assert.equal(engine.search('zzzxxy',{minScore:100000}).results.length,0)
console.log('Prefix regression checks passed')
