import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { buildEngine } from '../../lib/smart/engine.mjs'
import * as base from './baseline.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const idx = JSON.parse(readFileSync(path.join(ROOT, 'public/smart-index.json'), 'utf8'))
const engine = buildEngine(idx)
const defaults = [
  'Driver ran a stop sign.', 'Vehicle rolled through a stop sign.', "Driver didn't use a turn signal.",
  'Vehicle crossed the solid white line.', 'Driving with a suspended license.', 'Driver has an expired registration.',
  'Blacked-out license plate cover.', 'Someone punched another person.', 'Someone stole merchandise.', 'Dog running loose.',
  'Driving without insurance.', 'Driving under the influence.', 'DUI.', 'DWS.', 'Failure to appear.', '8-1567.', 'KSA 8-1528.',
  '8-1567(a)(1)', 'how to bake a cake', 'weather forecast', 'best pizza in town', 'driving too slow', 'shoplifiting',
  'person took items from store without paying', 'commercial truck driver dui', 'drunk pedestrian', 'boating under the influence',
  'texting while driving', 'crossed double yellow line', 'passed on the shoulder', 'no helmet on motorcycle', 'cracked windshield',
  'minor with fake id at bar', 'dog neglected', 'marijuana possession', 'possession of meth', 'hit and run injury',
  'failure to report accident', '8-9999', 'texting while driving', 'failure to yield to ambulance', 'passed a school bus',
  'almost hit a pedestrian in a crosswalk', 'open beer in the car', 'fake id at bar', 'vape to a kid', 'trespassing on railroad tracks',
  'threw trash out the window', 'bounced a check', 'used stolen credit card', 'resisting arrest', 'impersonating a police officer',
  'kicked a police dog', 'brandished a gun', 'fired a gun in city limits', 'shot in city limits', 'bb gun', 'felon with a gun',
  'concealed fireworks', 'failure to report a gunshot wound', 'throwing objects from an overpass', 'gambling', 'slot machine',
  'underage drinking', 'sold alcohol to a minor', 'unlicensed liquor sales', 'liquor store sold after hours', 'public intoxication',
  'weed possession', 'drug paraphernalia', 'cocaine possession', 'cultivation of marijuana', 'neglected animal', 'exotic pet snake',
  'broke into the dog pound', 'interfered with animal control', 'missed court', 'bench warrant', 'parole violation', 'pc hold',
  'child in need of care', 'phone harassment', 'false alarm', 'political signs on pole', 'laser pointer', 'disrupted church service',
  'assisted suicide', 'human smuggling', 'forced abortion', 'organized retail crime', 'counterfeit airbag', 'passed a stopped car',
  'phone in a school zone', 'handicap parking', 'parked in a loading zone', 'abandoned car', 'truck on residential street',
  'jake brake', 'loud stereo', 'driving without lights', 'tail light out', 'brake light out', 'did not dim headlights', 'no mirror',
  'no seatbelt', 'child unbuckled', 'no car seat', 'riding in truck bed', 'atv on road', 'wrong way on one way', 'illegal u turn',
  'backed into a parked car', 'following too closely', 'unsafe lane change', 'street racing', 'fled from police', 'reckless driving',
  'too fast for conditions', 'driving 20 over the limit', 'ran a red light', 'flashing yellow light', 'left of center',
  'passed in a no passing zone', 'failed to yield turning left', 'pulled out in front of me', 'jaywalking', 'drunk pedestrian',
  'suspended license', 'never had a license', 'left license at home', 'violated license restriction', 'fictitious plate', 'fake drivers license',
  'expired tag', 'no proof of insurance', 'domestic dispute', 'protection order violation', 'indecent exposure', 'child endangerment',
  'contributing to a child', 'furnished alcohol to minor', 'tobacco to minor', 'lewd behavior', 'rioted', 'unlawful assembly',
  'public nuisance', 'disorderly conduct', 'stalking order', 'escape from custody', 'false report', 'interfered with police',
  'used a weapon', 'discharged firearm', 'defaced serial number', 'created a hazard', 'communicable disease', 'harmful to minors',
  'littering', 'tampering with traffic sign', 'criminal damage', 'trespass', 'kept lost wallet', 'stole gasoline', 'bypassed meter',
  'kept the car', 'worthless check', 'credit card fraud', 'shop lifting', 'thief took merchandise', 'someone hit me', 'threatened to hit me',
  'someone pulled a knife on me', 'dog bite', 'barking dog', 'pizza delivery', 'quantum physics', 'how do i file taxes',
  'is it legal to drive without insurance', 'no crime happened', 'best restaurant in town', 'what is the weather tomorrow',
]

const qs = process.argv.slice(2).length ? process.argv.slice(2) : defaults
for (const q of qs) {
  const t0 = performance.now()
  const r = engine.search(q)
  const t1 = performance.now()
  console.log(`\nQ: ${q}  [${r.mode} natural=${r.natural} none=${r.noRelevant} ${(t1 - t0).toFixed(1)}ms]`)
  console.log('  SMART: ' + r.results.slice(0, 5).map((x) => `${x.code || 'city'} ${x.title.slice(0, 40)} (${x.score.toFixed(1)})`).join(' || '))
  const bs = base.search(q, 'All', []).slice(0, 5)
  console.log('  BASE : ' + bs.map((x) => `${x.ksa_code || 'city'} ${x.title.slice(0, 40)}`).join(' || '))
}
