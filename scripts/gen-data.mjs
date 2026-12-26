// Builds data.json from a compact table: the Atchison PD sheet (Ord. 6667
// traffic, Ord. 6666 criminal) plus the K.S.A. it maps to. Aliases, elements
// and notes are expanded here so the table stays readable.
import { writeFileSync, mkdirSync } from 'node:fs'

const COURT = '$80.50'
const DRUG = ['marijuana', 'weed', 'pot', 'dope', 'thc', 'paraphernalia', 'meth', 'coke', 'controlled substance']

// [sec, ksa, title, fine, type, sub, aliases[], notes]
const T = [
  ['12', '8-1507', 'Disobeying traffic control device', '$55.00', 'I', 'Traffic Signals', ['ran the sign', 'blew the sign', 'ignored sign', 'disobeyed signal', 'failed to obey sign'], 'Sign or signal must be in place and visible.'],
  ['13', '8-1508', 'Violating traffic control signal', '$55.00', 'I', 'Traffic Signals', ['ran the light', 'red light', 'blew the red', 'light runner'], 'Colour and phase must be observed; note if the light was still red.'],
  ['15', '8-1510', 'Violating flashing traffic signal', '$55.00', 'I', 'Traffic Signals', ['flashing red', 'flashing yellow', 'blinked through'], 'Flashing red is a stop; flashing yellow is caution.'],
  ['23', '8-1602', 'Failure to remain at accident (death or injury)', 'M/A', 'M', 'Accident Related', ['hit and run injury', 'left the scene injury', 'fled accident'], 'Mandatory appearance; injury or death raises it above a fine.'],
  ['24', '8-1602', 'Failure to remain at accident (damage)', 'M/A', 'M', 'Accident Related', ['hit and run', 'left the scene', 'property damage accident flight'], 'Damage-only still requires stopping and exchanging details.'],
  ['26', '8-1605', 'Duty upon striking unoccupied vehicle', 'M/A', 'M', 'Accident Related', ['hit parked car', 'struck parked vehicle', 'left note'], 'Look for a note left on the struck vehicle before charging.'],
  ['27', '8-1605', 'Failure to report an accident', '$75.00', 'M', 'Accident Related', ['did not report crash', 'no accident report'], 'Report is due promptly to the agency that has jurisdiction.'],
  ['200', '40-3104', 'No motor vehicle insurance full or liability', '1st: $400.00, 2nd: $800.00', 'M', 'Accident Related', ['no insurance', 'uninsured motorist', 'no proof of insurance', 'failure to provide insurance', 'no coverage'], 'Confirm with the carrier, not just the paper card. Prior conviction doubles it.'],
  ['30', '8-1567', 'Driving under the influence', 'M/A', 'M', 'Alcohol or Drug Related', ['dui', 'dwi', 'drunk driving', 'impaired', 'over the limit'], 'Mandatory appearance. Note test type, result and refusal.'],
  ['30.1', '8-1567', 'Driving under the influence (commercial vehicle)', 'M/A', 'M', 'Alcohol or Drug Related', ['cdl dui', 'commercial dui', 'trucker dui'], 'Lower thresholds apply to commercial licence holders.'],
  ['106', '8-1599', 'Transportation of alcoholic beverage or CMB', 'M/A', 'M', 'Alcohol or Drug Related', ['open container', 'open beer in car', 'cereal malt beverage'], 'Open container in the passenger area is the usual hook.'],
  ['29', '8-1566', 'Reckless driving', 'M/A', 'M', 'Speeding and Fleeing', ['reckless', 'crazy driving', 'dangerous driving'], 'Describe the specific conduct, not just a speed.'],
  ['31', '8-1568', 'Fleeing or attempting to elude a police officer', '$500.00', 'M/F', 'Speeding and Fleeing', ['fled', 'ran from police', 'eluding', 'failure to stop for police'], 'Note lights and siren, distance and speeds. Felony if injury or damage.'],
  ['32', '8-1557', 'Unsafe speed for prevailing conditions', '$75.00', 'I', 'Speeding and Fleeing', ['too fast for conditions', 'speed too fast for weather', 'rain speed'], 'Use when under the limit but not safe for conditions.'],
  ['37', '8-1565', 'Racing on highways or roads', '$105.00', 'M', 'Speeding and Fleeing', ['street racing', 'racing', 'drag race', 'exhibition of speed', 'peeling out', 'burnout'], 'Two vehicles side by side, or a single exhibition run.'],
  ['33', '8-1558', 'Speed (exceeding maximum posted limits)', 'Varies by band', 'I', 'Speeding and Fleeing', ['speeding', 'over the limit', 'fast', 'speed', 'school zone speed'], 'Use the calculator for the band; school zone adds $10.00.'],
  ['38', '8-1514', 'Driving on left of centre', '$55.00', 'I', 'Driving Habits', ['left of centre', 'crossed centre line', 'wrong side of road'], 'Note whether a solid line was crossed.'],
  ['41', '8-1517', 'Improper passing on the right', '$55.00', 'I', 'Driving Habits', ['passed on the right', 'undertook', 'shoulder pass'], 'Legal only where a lane exists or the lead vehicle is turning left.'],
  ['44', '8-1520', 'Driving on the left in a no-passing zone', '$55.00', 'I', 'Driving Habits', ['no passing zone', 'passed on double yellow', 'crossed double yellow'], 'Zone must be posted or marked.'],
  ['45', '8-1521', 'Driving the wrong way on a one-way street', '$55.00', 'I', 'Driving Habits', ['wrong way', 'one way violation', 'drove down a one way'], 'Signs at the entry point matter.'],
  ['46', '8-1524', 'Improper lane change', '$55.00', 'I', 'Driving Habits', ['cut me off', 'lane change', 'unsafe lane change', 'weaving lanes'], 'Note signal, spacing and whether the lane was clear.'],
  ['47', '8-1523', 'Following too closely', '$55.00', 'I', 'Driving Habits', ['tailgating', 'too close', 'following close', 'rear end'], 'Commonly charged after a rear-end collision.'],
  ['51', '8-1546', 'Improper U-turn', '$55.00', 'I', 'Driving Habits', ['u turn', 'uturn', 'illegal turn around'], 'Check for a sign or a marked median break.'],
  ['54', '8-1548', 'Failure to give a proper turn signal', '$55.00', 'I', 'Driving Habits', ['no blinker', 'no turn signal', 'did not signal'], 'Signal must be given before the movement.'],
  ['58', '8-1527', 'Failure to yield to approaching vehicle turning left', '$55.00', 'I', 'Driving Habits', ['left turn yield', 'turned in front of me'], 'Usually after a left-turn collision.'],
  ['59', '8-1528', 'Failure to yield at stop or yield sign', '$55.00', 'I', 'Driving Habits', ['ran stop sign', 'failed to yield', 'yield sign', 'rolling stop'], 'Note the sign and the point of entry.'],
  ['60', '8-1529', 'Failure to yield entering a roadway', '$55.00', 'I', 'Driving Habits', ['pulled out in front', 'entered roadway', 'failed to yield from driveway'], 'Applies from a driveway, parking lot or side road.'],
  ['61', '8-1530', 'Failure to yield to emergency vehicle', '$125.00', 'I', 'Driving Habits', ['did not move over', 'move over law', 'blocked ambulance', 'failed to yield to fire truck'], 'Note lights and siren in use.'],
  ['117', '8-1574', 'Improper backing of a motor vehicle', '$55.00', 'I', 'Driving Habits', ['backed into me', 'reversing accident', 'backing up'], 'Backing driver must yield.'],
  ['81/82', '8-1556', 'Failure to yield to school bus, church or daycare bus', '$75.00', 'I', 'Driving Habits', ['school bus stop arm', 'passed a school bus', 'bus lights'], 'Stop arm and flashing red lights must be deployed.'],
  ['126.2', null, 'Use of a wireless communication device', '$100.00', 'I', 'Driving Habits', ['texting while driving', 'on the phone', 'cell phone', 'distracted driving'], 'City-only offence; no K.S.A. equivalent.'],
  ['114.1', null, 'Unlawful operation of an ATV', '$55.00', 'I', 'Driving Habits', ['atv on road', 'four wheeler', 'side by side on street'], 'City-only offence.'],
  ['64', '8-1533', 'Failure to yield at pedestrian crosswalk', '$100.00', 'I', 'Pedestrian Related', ['crosswalk', 'pedestrian in crosswalk', 'almost hit a walker'], 'Pedestrian must be in the crosswalk on the driver’s half of the road.'],
  ['74', '8-1543', 'Pedestrian under the influence of alcohol or drugs', '$200.00', 'M', 'Pedestrian Related', ['drunk pedestrian', 'walking drunk', 'pui'], 'Applies to a pedestrian on a roadway.'],
  ['192', '8-235', 'Operating a motor vehicle without a valid licence', '$55.00', 'M', 'License / Registration', ['no license', 'never had a license', 'unlicensed', 'no dl'], 'Check the record; an expired licence differs from never issued.'],
  ['193', '8-244', 'Operating without a licence on the person', '$55.00', 'M', 'License / Registration', ['left license at home', 'no license on me', 'forgot wallet'], 'Dismissible on proof in many courts.'],
  ['194', '8-262', 'Driving while licence is suspended or revoked', 'M/A', 'M/F', 'License / Registration', ['suspended license', 'dws', 'driving while suspended', 'revoked license', 'suspended dl'], 'Confirm the suspension with dispatch. Notice is needed for the criminal level.'],
  ['195', '8-291', 'Driving in violation of licence restrictions', 'M/A', 'M', 'License / Registration', ['restricted license', 'violated restriction', 'wrong glasses restriction'], 'Read the restriction on the licence itself.'],
  ['198', '8-142', 'Vehicle tag expired, altered, cancelled or revoked', '$55.00', 'M', 'License / Registration', ['illegal tag', 'expired tag', 'fictitious plate', 'switched tag', 'altered tag', 'wrong plate'], 'Compare the plate to the registration and to the VIN.'],
  ['199', '8-260', 'Unlawful use of a licence (fictitious or other)', '$75.00', 'M', 'License / Registration', ['fake id', 'fictitious license', 'borrowed license'], 'Seize a fictitious licence where policy allows.'],
  ['85', '8-1571', 'Parking, standing or stopping in a prohibited area', '$20.00', 'I', 'Parking Offenses', ['illegal parking', 'parked in no parking', 'blocked hydrant'], 'Note the sign or marking and the time.'],
  ['86', null, 'Improper parking, too far from the curb', '$20.00', 'I', 'Parking Offenses', ['parked off the curb', 'far from curb', 'crooked parking'], 'City-only offence.'],
  ['87', '8-1,129', 'Illegal parking in a handicapped space', '$100.00', 'M', 'Parking Offenses', ['handicap parking', 'disabled spot', 'no placard'], 'Placard must be displayed and belong to an occupant.'],
  ['92', null, 'Parking in an alley', '$20.00', 'I', 'Parking Offenses', ['blocked alley', 'parked in alley'], 'City-only offence.'],
  ['90', null, 'Improper parking, blocking traffic', '$20.00', 'I', 'Parking Offenses', ['blocked the road', 'parked in traffic'], 'City-only offence.'],
  ['93', '8-1102', 'Improper parking, abandoned vehicle', '$50.00', 'I', 'Parking Offenses', ['abandoned car', 'junk car', 'dead vehicle'], 'Tag and time it before towing.'],
  ['94', null, 'Improper parking in a school zone', '$50.00', 'I', 'Parking Offenses', ['parked at school', 'school zone parking'], 'City-only offence.'],
  ['99', null, 'Improper parking in a loading zone', '$50.00', 'I', 'Parking Offenses', ['loading zone', 'delivery zone parking'], 'City-only offence.'],
  ['144', '8-1703', 'Driving without lights when required', '$55.00', 'I', 'Improper Equip. Vehicle', ['no lights', 'drove dark', 'lights off at night'], 'Required from sunset to sunrise and in weather.'],
  ['146', '8-1705', 'Defective headlamps', '$55.00', 'I', 'Improper Equip. Vehicle', ['headlight out', 'burned out headlight', 'one headlight'], 'Note which lamp and whether it is a burned bulb or wiring.'],
  ['147', '8-1706', 'Defective tail lamps', '$55.00', 'I', 'Improper Equip. Vehicle', ['tail light out', 'no tail light', 'broken tail light'], 'Includes the plate lamp.'],
  ['149', '8-1708', 'Improper stop lamps or turn signals', '$55.00', 'I', 'Improper Equip. Vehicle', ['brake light out', 'no brake lights', 'blinker broken'], 'Have the driver operate them while you watch.'],
  ['156', '8-1715', 'No lamp or marker on a projecting load', '$55.00', 'I', 'Improper Equip. Vehicle', ['no flag on load', 'projecting load', 'unmarked load'], 'Flag by day, lamp at night.'],
  ['165', '8-1725', 'Failure to dim headlights', '$55.00', 'I', 'Improper Equip. Vehicle', ['bright lights', 'high beams', 'did not dim'], 'Applies to oncoming traffic and to following.'],
  ['166', '8-1726', 'Improper single-beam headlights', '$55.00', 'I', 'Improper Equip. Vehicle', ['only high beams', 'no low beam'], 'One lamp or a stuck beam.'],
  ['176', '8-1740', 'Defective mirror', '$55.00', 'I', 'Improper Equip. Vehicle', ['no mirror', 'broken mirror'], 'Requires a view to the rear.'],
  ['177', '8-1741', 'Defective windshield', '$55.00', 'I', 'Improper Equip. Vehicle', ['cracked windshield', 'broken glass', 'obstructed view'], 'Crack or obstruction in the driver’s view.'],
  ['182.A', '8-2503', 'Failure to use seat belts', '$30.00', 'I', 'Improper Equip. Vehicle', ['seatbelt', 'no seat belt', 'unbuckled'], 'Primary offence for the driver and front occupants.'],
  ['182.B', null, 'Failure to use a seatbelt, occupant under 18', '$60.00', 'I', 'Improper Equip. Vehicle', ['kid no seatbelt', 'child unbuckled'], 'City-only offence; driver is responsible.'],
  ['182', '8-1344', 'Failure to use a child restraint system', '$60.00', 'I', 'Improper Equip. Vehicle', ['car seat', 'no car seat', 'child unrestrained'], 'Under 8 and under 80 lb needs a restraint.'],
  ['182.2', '8-1578', 'Riding on vehicles', '$60.00', 'I', 'Improper Equip. Vehicle', ['riding in truck bed', 'hanging out the window'], 'Riders must be secured.'],
  ['142', '8-1598', 'Motorcycle helmet and eye protection required', '$55.00', 'I', 'Improper Equip. Motorcycle', ['no helmet', 'helmet law', 'no eye protection'], 'Rider and passenger.'],
  ['183', '8-1801', 'Defective motorcycle headlamp', '$55.00', 'I', 'Improper Equip. Motorcycle', ['bike headlight out'], 'Single lamp required.'],
  ['184', '8-1802', 'Defective motorcycle tail lamp', '$55.00', 'I', 'Improper Equip. Motorcycle', ['bike tail light out'], 'Includes the plate lamp.'],
  ['186', '8-1804', 'Defective motorcycle stop lamps and turn signals', '$55.00', 'I', 'Improper Equip. Motorcycle', ['bike brake light out', 'bike blinker'], 'Have the rider operate them.'],
  ['187', '8-1805', 'Defective multiple-beam motorcycle lighting', '$55.00', 'I', 'Improper Equip. Motorcycle', ['bike high beam'], 'Dimming required for oncoming traffic.'],
  ['31-26', null, 'Violation of heavy vehicle routes', '$55.00', 'I', 'Atchison City Ordinances', ['truck route', 'heavy truck off route', 'semi on side street'], 'City ordinance; posted routes control.'],
  ['31-50', null, 'Loud sound amplification system prohibited', '1st: $75.00, 2nd: $125.00, 3rd: $250.00', 'I', 'Atchison City Ordinances', ['loud stereo', 'booming radio', 'music too loud'], 'Audible from a set distance; repeat offences escalate.'],
  ['31-76', null, 'Certain vehicles prohibited in a residential area', '$55.00', 'I', 'Atchison City Ordinances', ['truck in neighborhood', 'commercial vehicle residential'], 'City ordinance.'],
]

// The criminal sheet, plus the common K.S.A. Chapter 21 charges officers ask
// about. City section numbers were not supplied, so they stay null.
const C = [
  ['21-5904', 'Interference with a law enforcement officer', 'M/A', 'M', 'Criminal Offenses', ['interference', 'obstructing', 'obstruction', 'false report', 'lying to a cop', 'resisting'], 'Note the act: physical obstruction, false information or refusal to identify.'],
  ['21-5915', 'Obstructing legal process', 'M/A', 'M', 'Criminal Offenses', ['obstructing service', 'resisting service', 'evading service'], 'Civil process context.'],
  ['21-5706', 'Possession of a controlled substance', 'M/A', 'M', 'Drug Related Charges', ['possession', 'dope', 'weed', 'meth', 'pills', 'thc'], 'Field test and weight both matter for level.'],
  ['21-5709', 'Possession of drug paraphernalia', 'M/A', 'M', 'Drug Related Charges', ['paraphernalia', 'pipe', 'bowl', 'syringe'], 'Charged with the underlying possession or alone.'],
  ['21-5705', 'Distribution of a controlled substance', 'M/A', 'M/F', 'Drug Related Charges', ['dealing', 'selling dope', 'distribution', 'intent to distribute'], 'Weight bands and packaging indicate intent.'],
  ['21-5708', 'Cultivation or manufacture of a controlled substance', 'M/A', 'M/F', 'Drug Related Charges', ['grow operation', 'meth lab', 'manufacture'], 'Count plants or equipment.'],
  ['21-5801', 'Theft', 'M/A', 'M', 'Criminal Offenses', ['stealing', 'shoplifting', 'took property'], 'Value bands set the level; note the exact value.'],
  ['21-5807', 'Burglary', 'M/A', 'M/F', 'Criminal Offenses', ['broke in', 'break in', 'entered building'], 'Note the structure and the intent.'],
  ['21-5808', 'Criminal trespass', 'M/A', 'M', 'Criminal Offenses', ['trespass', 'on private property', 'no trespass'], 'Notice to leave must be shown.'],
  ['21-5413', 'Battery', 'M/A', 'M', 'Criminal Offenses', ['battery', 'hit him', 'shoved'], 'Note whether injury is visible and photographed.'],
  ['21-5414', 'Domestic battery', 'M/A', 'M', 'Criminal Offenses', ['dv', 'domestic', 'family fight'], 'Note relationship and prior DV history.'],
  ['21-5804', 'Criminal damage to property', 'M/A', 'M', 'Criminal Offenses', ['vandalism', 'broke window', 'damaged property'], 'Photograph the damage and get a repair estimate.'],
]

// Criminal rows carry no city section, so they are widened to the same shape.
const C2 = C.map((r) => [null, r[0], r[1], r[2], r[3], r[4], r[5], r[6]])

const pick = (r, category) => ({
  ksa_code: r[1],
  city_ordinance: category === 'Criminal' ? 'Ord. 6666' : 'Ord. 6667',
  city_section: r[0],
  title: r[2],
  aliases: r[6],
  category,
  sub_category: r[5],
  fine: r[3],
  court_cost: COURT,
  offense_type: r[4],
  elements: [
    `Establish: ${r[2].toLowerCase()}.`,
    'Identify the vehicle, location and time in your report.',
    'Note the condition or conduct that made it an offence.',
  ],
  quick_notes: r[7],
})

// Element lists that need to be specific rather than templated.
const ELEMENTS = {
  '8-1567': [
    'Operating a motor vehicle on a public road',
    'Alcohol or drug in the body above the legal limit, or impaired',
    'Test result, refusal or observations recorded',
  ],
  '8-262': [
    'Operating a motor vehicle on a public highway',
    'Licence was suspended, cancelled or revoked at the time',
    'Notice of the suspension received, or record proves it',
  ],
  '40-3104': [
    'Vehicle was being operated on a public road',
    'No liability insurance in force for that vehicle',
    'Owner or driver failed to show proof when asked',
  ],
  '8-2503': [
    'Occupant in a position required to be restrained',
    'Belt was available and not worn',
  ],
  '8-1598': [
    'Rider or passenger on a motorcycle',
    'No approved helmet, or no eye protection',
  ],
  '21-5904': [
    'A peace officer was lawfully performing a duty',
    'Suspect knowingly obstructed, or gave false information',
    'Note the specific act and the words used',
  ],
}

const rows = [...T.map((r) => pick(r, 'Traffic')), ...C2.map((r) => pick(r, 'Criminal'))].map((o) => ({
  ...o,
  elements: ELEMENTS[o.ksa_code ?? ''] ?? o.elements,
}))
mkdirSync('data', { recursive: true })
writeFileSync('data/offenses.json', JSON.stringify(rows, null, 1))
console.log(`${rows.length} entries`)
