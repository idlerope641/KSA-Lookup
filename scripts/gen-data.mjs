// Builds data.json from a compact table: the Atchison PD sheet (Ord. 6667
// traffic, Ord. 6666 criminal) plus the K.S.A. it maps to. Aliases, elements
// and notes are expanded here so the table stays readable.
import { writeFileSync, mkdirSync } from 'node:fs'

const COURT = '$80.50'
const DRUG = ['marijuana', 'weed', 'pot', 'dope', 'thc', 'paraphernalia', 'meth', 'coke', 'controlled substance']

// [sec, ksa, title, fine, type, sub, aliases[], notes]
const T = [
  ['12', '8-1507', 'Disobeying traffic control device', '$55.00', 'I', 'Traffic Signals', ['ran the sign', 'blew the sign', 'ignored sign', 'disobeyed signal', 'failed to obey sign'], 'Sign or signal must be in place and visible.'],
  ['13', '8-1508', 'Violating traffic control signal', '$55.00', 'I', 'Traffic Signals', ['ran the light', 'red light', 'blew the red', 'light runner'], 'Color and phase must be observed; note if the light was still red.'],
  ['15', '8-1510', 'Violating flashing traffic signal', '$55.00', 'I', 'Traffic Signals', ['flashing red', 'flashing yellow', 'blinked through'], 'Flashing red is a stop; flashing yellow is caution.'],
  ['23', '8-1602', 'Failure to remain at accident (death or injury)', 'M/A', 'M', 'Accident Related', ['hit and run injury', 'left the scene injury', 'fled accident'], 'Mandatory appearance; injury or death raises it above a fine.'],
  ['24', '8-1602', 'Failure to remain at accident (damage)', 'M/A', 'M', 'Accident Related', ['hit and run', 'left the scene', 'property damage accident flight'], 'Damage-only still requires stopping and exchanging details.'],
  ['26', '8-1605', 'Duty upon striking unoccupied vehicle', 'M/A', 'M', 'Accident Related', ['hit parked car', 'struck parked vehicle', 'left note'], 'Look for a note left on the struck vehicle before charging.'],
  ['27', '8-1605', 'Failure to report an accident', '$75.00', 'M', 'Accident Related', ['did not report crash', 'no accident report'], 'Report is due promptly to the agency that has jurisdiction.'],
  ['200', '40-3104', 'No motor vehicle insurance full or liability', '1st: $400.00, 2nd: $800.00', 'M', 'Accident Related', ['no insurance', 'uninsured motorist', 'no proof of insurance', 'failure to provide insurance', 'no coverage'], 'Confirm with the carrier, not just the paper card. Prior conviction doubles it.'],
  ['30', '8-1567', 'Driving under the influence', 'M/A', 'M', 'Alcohol or Drug Related', ['dui', 'dwi', 'drunk driving', 'impaired', 'over the limit'], 'Mandatory appearance. Note test type, result and refusal.'],
  ['30.1', '8-1567', 'Driving under the influence (commercial vehicle)', 'M/A', 'M', 'Alcohol or Drug Related', ['cdl dui', 'commercial dui', 'trucker dui'], 'Lower thresholds apply to commercial license holders.'],
  ['106', '8-1599', 'Transportation of alcoholic beverage or CMB', 'M/A', 'M', 'Alcohol or Drug Related', ['open container', 'open beer in car', 'cereal malt beverage'], 'Open container in the passenger area is the usual hook.'],
  ['29', '8-1566', 'Reckless driving', 'M/A', 'M', 'Speeding and Fleeing', ['reckless', 'crazy driving', 'dangerous driving'], 'Describe the specific conduct, not just a speed.'],
  ['31', '8-1568', 'Fleeing or attempting to elude a police officer', '$500.00', 'M/F', 'Speeding and Fleeing', ['fled', 'ran from police', 'eluding', 'failure to stop for police'], 'Note lights and siren, distance and speeds. Felony if injury or damage.'],
  ['32', '8-1557', 'Unsafe speed for prevailing conditions', '$75.00', 'I', 'Speeding and Fleeing', ['too fast for conditions', 'speed too fast for weather', 'rain speed'], 'Use when under the limit but not safe for conditions.'],
  ['37', '8-1565', 'Racing on highways or roads', '$105.00', 'M', 'Speeding and Fleeing', ['street racing', 'racing', 'drag race', 'exhibition of speed', 'peeling out', 'burnout'], 'Two vehicles side by side, or a single exhibition run.'],
  ['33', '8-1558', 'Speed (exceeding maximum posted limits)', 'Varies by band', 'I', 'Speeding and Fleeing', ['speeding', 'over the limit', 'fast', 'speed', 'school zone speed'], 'Use the calculator for the band; school zone adds $10.00.'],
  ['38', '8-1514', 'Driving on left of center', '$55.00', 'I', 'Driving Habits', ['left of center', 'crossed center line', 'wrong side of road'], 'Note whether a solid line was crossed.'],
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
  ['126.2', null, 'Use of a wireless communication device', '$100.00', 'I', 'Driving Habits', ['texting while driving', 'on the phone', 'cell phone', 'distracted driving'], 'City-only offense; no K.S.A. equivalent.'],
  ['114.1', null, 'Unlawful operation of an ATV', '$55.00', 'I', 'Driving Habits', ['atv on road', 'four wheeler', 'side by side on street'], 'City-only offense.'],
  ['65', '8-1533', 'Improper pedestrian crossing', '$55.00', 'I', 'Pedestrian Related', ['jaywalking', 'crossed mid block', 'pedestrian violation'], 'Pedestrian crossed against the signal or outside the crosswalk.'],
  ['64', '8-1533', 'Failure to yield at pedestrian crosswalk', '$100.00', 'I', 'Pedestrian Related', ['crosswalk', 'pedestrian in crosswalk', 'almost hit a walker'], 'Pedestrian must be in the crosswalk on the driver’s half of the road.'],
  ['74', '8-1543', 'Pedestrian under the influence of alcohol or drugs', '$200.00', 'M', 'Pedestrian Related', ['drunk pedestrian', 'walking drunk', 'pui'], 'Applies to a pedestrian on a roadway.'],
  ['192', '8-235', 'Operating a motor vehicle without a valid license', '$55.00', 'M', 'License / Registration', ['no license', 'never had a license', 'unlicensed', 'no dl'], 'Check the record; an expired license differs from never issued.'],
  ['193', '8-244', 'Operating without a license on the person', '$55.00', 'M', 'License / Registration', ['left license at home', 'no license on me', 'forgot wallet'], 'Dismissible on proof in many courts.'],
  ['194', '8-262', 'Driving while license is suspended or revoked', 'M/A', 'M/F', 'License / Registration', ['suspended license', 'dws', 'driving while suspended', 'revoked license', 'suspended dl'], 'Confirm the suspension with dispatch. Notice is needed for the criminal level.'],
  ['195', '8-291', 'Driving in violation of license restrictions', 'M/A', 'M', 'License / Registration', ['restricted license', 'violated restriction', 'wrong glasses restriction'], 'Read the restriction on the license itself.'],
  ['198', '8-142', 'Vehicle tag expired, altered, cancelled or revoked', '$55.00', 'M', 'License / Registration', ['illegal tag', 'expired tag', 'fictitious plate', 'switched tag', 'altered tag', 'wrong plate'], 'Compare the plate to the registration and to the VIN.'],
  ['none', '8-15,110', 'Covering or blocking a license plate (frame or cover)', 'No sheet fine', 'I', 'License / Registration', ['plate frame', 'blocked plate', 'covered plate', 'license plate cover', 'tinted plate cover', 'obscured plate', 'plate not visible', 'plate cover'], 'K.S.A. 8-15,110 (eff. 7/1/26). Plate must stay clearly visible and legible. Frames — subsection (a)(2) — take a WARNING citation until Jan 1, 2027, then become an infraction. No Atchison amount on the sheet; penalty is a traffic infraction, not a city fine.', 'S'],
  ['199', '8-260', 'Unlawful use of a license (fictitious or other)', '$75.00', 'M', 'License / Registration', ['fake id', 'fictitious license', 'borrowed license'], 'Seize a fictitious license where policy allows.'],
  ['85', '8-1571', 'Parking, standing or stopping in a prohibited area', '$20.00', 'I', 'Parking Offenses', ['illegal parking', 'parked in no parking', 'blocked hydrant'], 'Note the sign or marking and the time.', 1],
  ['86', null, 'Improper parking, too far from the curb', '$20.00', 'I', 'Parking Offenses', ['parked off the curb', 'far from curb', 'crooked parking'], 'City-only offense.', 1],
  ['87', '8-1,129', 'Illegal parking in a handicapped space', '$100.00', 'M', 'Parking Offenses', ['handicap parking', 'disabled spot', 'no placard'], 'Placard must be displayed and belong to an occupant.'],
  ['92', null, 'Parking in an alley', '$20.00', 'I', 'Parking Offenses', ['blocked alley', 'parked in alley'], 'City-only offense.', 1],
  ['90', null, 'Improper parking, blocking traffic', '$20.00', 'I', 'Parking Offenses', ['blocked the road', 'parked in traffic'], 'City-only offense.', 1],
  ['93', '8-1102', 'Improper parking, abandoned vehicle', '$50.00', 'I', 'Parking Offenses', ['abandoned car', 'junk car', 'dead vehicle'], 'Tag and time it before towing.', 1],
  ['94', null, 'Improper parking in a school zone', '$50.00', 'I', 'Parking Offenses', ['parked at school', 'school zone parking'], 'City-only offense.', 1],
  ['99', null, 'Improper parking in a loading zone', '$50.00', 'I', 'Parking Offenses', ['loading zone', 'delivery zone parking'], 'City-only offense.', 1],
  ['144', '8-1703', 'Driving without lights when required', '$55.00', 'I', 'Improper Equip. Vehicle', ['no lights', 'drove dark', 'lights off at night'], 'Required from sunset to sunrise and in weather.'],
  ['146', '8-1705', 'Defective headlamps', '$55.00', 'I', 'Improper Equip. Vehicle', ['headlight out', 'burned out headlight', 'one headlight'], 'Note which lamp and whether it is a burned bulb or wiring.'],
  ['147', '8-1706', 'Defective tail lamps', '$55.00', 'I', 'Improper Equip. Vehicle', ['tail light out', 'no tail light', 'broken tail light'], 'Includes the plate lamp.'],
  ['149', '8-1708', 'Improper stop lamps or turn signals', '$55.00', 'I', 'Improper Equip. Vehicle', ['brake light out', 'no brake lights', 'blinker broken'], 'Have the driver operate them while you watch.'],
  ['156', '8-1715', 'No lamp or marker on a projecting load', '$55.00', 'I', 'Improper Equip. Vehicle', ['no flag on load', 'projecting load', 'unmarked load'], 'Flag by day, lamp at night.'],
  ['165', '8-1725', 'Failure to dim headlights', '$55.00', 'I', 'Improper Equip. Vehicle', ['bright lights', 'high beams', 'did not dim'], 'Applies to oncoming traffic and to following.'],
  ['166', '8-1726', 'Improper single-beam headlights', '$55.00', 'I', 'Improper Equip. Vehicle', ['only high beams', 'no low beam'], 'One lamp or a stuck beam.'],
  ['176', '8-1740', 'Defective mirror', '$55.00', 'I', 'Improper Equip. Vehicle', ['no mirror', 'broken mirror'], 'Requires a view to the rear.'],
  ['177', '8-1741', 'Defective windshield', '$55.00', 'I', 'Improper Equip. Vehicle', ['cracked windshield', 'broken glass', 'obstructed view'], 'Crack or obstruction in the driver’s view.'],
  ['182.A', '8-2503', 'Failure to use seat belts', '$30.00', 'I', 'Improper Equip. Vehicle', ['seatbelt', 'no seat belt', 'unbuckled'], 'Primary offense for the driver and front occupants.'],
  ['182.B', null, 'Failure to use a seatbelt, occupant under 18', '$60.00', 'I', 'Improper Equip. Vehicle', ['kid no seatbelt', 'child unbuckled'], 'City-only offense; driver is responsible.'],
  ['182', '8-1344', 'Failure to use a child restraint system', '$60.00', 'I', 'Improper Equip. Vehicle', ['car seat', 'no car seat', 'child unrestrained'], 'Under 8 and under 80 lb needs a restraint.'],
  ['182.2', '8-1578', 'Riding on vehicles', '$60.00', 'I', 'Improper Equip. Vehicle', ['riding in truck bed', 'hanging out the window'], 'Riders must be secured.'],
  ['142', '8-1598', 'Motorcycle helmet and eye protection required', '$55.00', 'I', 'Improper Equip. Motorcycle', ['no helmet', 'helmet law', 'no eye protection'], 'Rider and passenger.'],
  ['183', '8-1801', 'Defective motorcycle headlamp', '$55.00', 'I', 'Improper Equip. Motorcycle', ['bike headlight out'], 'Single lamp required.'],
  ['184', '8-1802', 'Defective motorcycle tail lamp', '$55.00', 'I', 'Improper Equip. Motorcycle', ['bike tail light out'], 'Includes the plate lamp.'],
  ['186', '8-1804', 'Defective motorcycle stop lamps and turn signals', '$55.00', 'I', 'Improper Equip. Motorcycle', ['bike brake light out', 'bike blinker'], 'Have the rider operate them.'],
  ['187', '8-1805', 'Defective multiple-beam motorcycle lighting', '$55.00', 'I', 'Improper Equip. Motorcycle', ['bike high beam'], 'Dimming required for oncoming traffic.'],
  ['31-26', null, 'Violation of heavy vehicle routes', '$55.00', 'I', 'Atchison City Ordinances', ['truck route', 'heavy truck off route', 'semi on side street'], 'City ordinance; posted routes control.'],
  ['31-50', null, 'Loud sound amplification system prohibited', '1st: $75.00, 2nd: $125.00, 3rd: $250.00', 'I', 'Atchison City Ordinances', ['loud stereo', 'booming radio', 'music too loud'], 'Audible from a set distance; repeat offenses escalate.'],
  ['31-76', null, 'Certain vehicles prohibited in a residential area', '$55.00', 'I', 'Atchison City Ordinances', ['truck in neighborhood', 'commercial vehicle residential'], 'City ordinance.'],
  ['1-1', '21-4310', 'Engine brake (Jake braking) prohibited', '$40.00', 'I', 'Atchison City Ordinances', ['jake brake', 'engine brake', 'compression brake'], 'Sign posted at the city limits.'],
]

// The criminal sheet, plus the common K.S.A. Chapter 21 charges officers ask
// about. City section numbers were not supplied, so they stay null.
const C = [
  ['3.1', '21-5413', 'Battery', 'M/A', 'M', 'Criminal Offenses', ['battery', 'hit him', 'shoved', 'struck'], ''],
  ['3.3', '21-5412', 'Assault', 'M/A', 'M', 'Criminal Offenses', ['assault', 'threatened', 'swung at'], ''],
  ['3.5', '21-6325', 'Unlawful interference with a firefighter', '$300.00', 'M', 'Criminal Offenses', ['interfered with fire', 'blocked fire crew'], ''],
  ['3.8', '21-5924', 'Violation of a protection from abuse order or stalking order', 'M/A', 'M', 'Criminal Offenses', ['pfa violation', 'protection order', 'stalking'], 'Confirm the order is in force and served.'],
  ['4.1', '21-5513', 'Lewd and lascivious behavior', 'M/A', 'M', 'Criminal Offenses', ['lewd', 'indecent exposure', 'flashing'], ''],
  ['5.1', '21-5603', 'Contributing to a child misconduct', 'M/A', 'M', 'Criminal Offenses', ['contributing', 'child misconduct'], ''],
  ['5.2', '21-5607', 'Furnishing alcohol to a minor', '$250.00', 'M', 'Criminal Offenses', ['supplying minor', 'buying for kids', 'minor in possession supply'], ''],
  ['5.4', '21-5601', 'Child endangerment', 'M/A', 'M', 'Criminal Offenses', ['endanger child', 'kid in danger'], ''],
  ['5.7', '21-3322', 'Sell, give or furnish cigarettes or tobacco to a minor', '$250.00', 'M', 'Criminal Offenses', ['tobacco to minor', 'vape to kid'], ''],
  ['5.8', '21-5607', 'Buy, consume or possess alcohol or CMB by a minor', '$250.00', 'M', 'Criminal Offenses', ['mip', 'minor in possession', 'underage drinking'], ''],
  ['6.1', '21-5801', 'Theft', 'M/A', 'M', 'Criminal Offenses', ['stealing', 'shoplifting', 'took property'], 'Value sets the level; record it.'],
  ['6.3', '21-5802', 'Theft of lost or mislaid property', 'M/A', 'M', 'Criminal Offenses', ['found property', 'kept lost item'], ''],
  ['6.4', '21-5801', 'Theft of service (water, gas, cable)', 'M/A', 'M', 'Criminal Offenses', ['stole service', 'bypassed meter'], ''],
  ['6.4.1', '21-5801', 'Theft of gasoline (drive offs)', 'M/A', 'M', 'Criminal Offenses', ['drive off', 'gas and go', 'fuel theft'], ''],
  ['6.5', '21-5803', 'Criminal deprivation of property', 'M/A', 'M', 'Criminal Offenses', ['kept the car', 'withheld property'], ''],
  ['6.6', '21-5813', 'Criminal damage to property', 'M/A', 'M', 'Criminal Offenses', ['vandalism', 'broke window', 'damaged'], 'Photograph the damage.'],
  ['6.7', '21-5808', 'Criminal trespass', 'M/A', 'M', 'Criminal Offenses', ['trespass', 'on private property'], 'Notice to leave must be shown.'],
  ['6.7.1', '21-5809', 'Trespass on railroad property', '$250.00', 'M', 'Criminal Offenses', ['on the tracks', 'railroad trespass'], ''],
  ['6.8', '21-5815', 'Littering', '$100.00', 'M', 'Criminal Offenses', ['litter', 'threw trash'], ''],
  ['6.9', '21-5816', 'Tampering with landmarks', '$250.00', 'M', 'Criminal Offenses', ['moved survey marker', 'property marker'], ''],
  ['6.10', '21-5817', 'Tampering with traffic signs', 'M/A', 'M', 'Criminal Offenses', ['stole sign', 'pulled down sign'], ''],
  ['6.12', '21-6306', 'Altering or defacing a serial number on a weapon', '$200.00', 'M', 'Criminal Offenses', ['ground serial', 'defaced gun'], ''],
  ['6.14', null, 'Unlawful deposit into a sewer system', '$200.00', 'M', 'Criminal Offenses', ['dumped in sewer', 'grease in sewer'], 'City-only.'],
  ['6.15', null, 'Damaging a sewer system', '$350.00', 'M', 'Criminal Offenses', ['broke sewer', 'sewer damage'], 'City-only.'],
  ['6.16', '21-5821', 'Giving a worthless check', 'M/A', 'M', 'Criminal Offenses', ['bad check', 'bounced check'], ''],
  ['6.17', '21-5828', 'Criminal use of a bank card', 'M/A', 'M', 'Criminal Offenses', ['used stolen card', 'bank card fraud'], ''],
  ['6.18', '21-5839', 'Unlawful acts concerning computers', 'No sheet fine', 'M/F', 'Criminal Offenses', ['computer crime', 'computer hacking', 'hacked computer', 'unauthorized computer access', 'computer fraud', 'cyber crime', 'password disclosure'], 'K.S.A. 21-5839. (a)(1)-(3): severity level 8 nonperson felony (level 5 if loss exceeds $100,000); (a)(4)-(5): class A nonperson misdemeanor. No Atchison amount on the sheet; verify current text at ksrevisor.gov.', 'S'],
  ['7.2', '21-5904', 'Interference with a law enforcement officer', 'M/A', 'M', 'Criminal Offenses', ['interference', 'obstructing', 'resisting'], 'Note the act and words.'],
  ['7.3', '21-5911', 'Escape from custody', 'M/A', 'M', 'Criminal Offenses', ['escaped', 'ran from custody'], ''],
  ['7.5', '21-5904', 'Falsely reporting an offense', '$500.00', 'M', 'Criminal Offenses', ['false report', 'lied about a crime'], ''],
  ['7.11', '21-5917', 'False impersonation', '$500.00', 'M', 'Criminal Offenses', ['impersonating', 'fake cop', 'gave false name'], ''],
  ['7.13', '21-5904', 'Interference with a police dog', '$500.00', 'M', 'Criminal Offenses', ['kicked the dog', 'interfered with k9'], ''],
  ['9.1', '21-6203', 'Disorderly conduct', '$150.00', 'M', 'Criminal Offenses', ['disorderly', 'causing a scene', 'fighting'], ''],
  ['9.2', '21-6202', 'Unlawful assembly', '$100.00', 'M', 'Criminal Offenses', ['unlawful gathering', 'crowd'], ''],
  ['9.4', '21-6201', 'Riot', '$500.00', 'M', 'Criminal Offenses', ['riot', 'riotous'], ''],
  ['9.5', '21-6204', 'Having or maintaining a public nuisance', 'M/A', 'M', 'Criminal Offenses', ['nuisance property', 'public nuisance'], ''],
  ['9.6', '21-6204', 'Permitting a public nuisance', 'M/A', 'M', 'Criminal Offenses', ['allowed nuisance'], ''],
  ['9.7', null, 'Giving a false alarm', '$500.00', 'M', 'Criminal Offenses', ['false alarm', 'pulled alarm'], 'City-only.'],
  ['9.8', null, 'Criminal desecration', 'M/C', 'M', 'Criminal Offenses', ['desecration', 'vandalised memorial'], 'City-only.'],
  ['9.10/9.12', '21-6202', 'Harassment by telephone, text or fax', 'M/C', 'M', 'Criminal Offenses', ['phone harassment', 'harassing texts', 'repeated calls'], ''],
  ['9.13', null, 'Unlawful posting of political pictures or commercials', '$55.00', 'M', 'Criminal Offenses', ['political signs', 'posted flyers'], 'City-only.'],
  ['10.1', '21-6301', 'Criminal use of a weapon', 'M/C', 'M', 'Criminal Offenses', ['brandished', 'used a weapon'], ''],
  ['10.2', null, 'Drawing a weapon upon another', 'M/C', 'M', 'Criminal Offenses', ['drew a gun', 'pulled a knife'], 'City-only.'],
  ['10.3', '21-6301', 'Criminal disposal of a firearm', 'M/C', 'M', 'Criminal Offenses', ['discharged firearm in city'], ''],
  ['10.3.1', '21-6301', 'Criminal possession of a firearm', 'M/C', 'M', 'Criminal Offenses', ['felon with gun', 'prohibited possessor'], ''],
  ['10.5', '21-6308', 'Unlawful discharge of a weapon', 'M/C', 'M', 'Criminal Offenses', ['shot in city limits', 'fired gun'], ''],
  ['10.6', null, 'Air guns, bow, slingshot, BB gun', '$200.00', 'M', 'Criminal Offenses', ['bb gun', 'airsoft', 'slingshot'], 'City-only.'],
  ['10.8', '21-4201', 'Unlawful aiding and abetting', '$200.00', 'M', 'Criminal Offenses', ['aiding', 'abetting'], ''],
  ['10.9', '21-6312', 'Carrying a concealed explosive', 'M/C', 'M', 'Criminal Offenses', ['concealed explosive', 'fireworks'], ''],
  ['10.10', '21-6306', 'Defacing identification marks on firearms', '$200.00', 'M', 'Criminal Offenses', ['ground serial', 'defaced gun'], ''],
  ['10.11', '21-6318', 'Creating a hazard', '$55.00', 'M', 'Criminal Offenses', ['hazard', 'unsafe condition'], ''],
  ['10.12', '21-6319', 'Unlawful failure to report a wound', '$55.00', 'M', 'Criminal Offenses', ['gunshot wound not reported', 'wound report'], ''],
  ['10.14', '21-5424', 'Communicable disease prohibited activities', 'M/C', 'M', 'Criminal Offenses', ['exposed disease', 'quarantine violation'], ''],
  ['10.15', '32-1131', 'Boating under the influence', '$255.00', 'M', 'Criminal Offenses', ['bui', 'drunk boating'], ''],
  ['10.16', '21-3742', 'Throwing objects from a bridge or overpass', '$500.00', 'M', 'Criminal Offenses', ['threw from bridge', 'overpass'], ''],
  ['11.7.1', '21-3608', 'Material harmful to minors', '$150.00', 'M', 'Criminal Offenses', ['harmful to minors', 'obscene material'], ''],
  ['11.8', '21-6404', 'Gambling', '$150.00', 'M', 'Criminal Offenses', ['gambling', 'betting'], ''],
  ['11.9', '21-6406', 'Permitting premises for commercial gambling', '$150.00', 'M', 'Criminal Offenses', ['gambling house', 'allowed betting'], ''],
  ['11.10', '21-6408', 'Possession of a gambling device', '$150.00', 'M', 'Criminal Offenses', ['gambling device', 'slot machine'], ''],
  ['5/13', '41-727', 'Purchase, possession or consumption by a minor', 'M/C', 'M', 'Atchison City Ordinances', ['minor consuming', 'underage drinking'], ''],
  ['5/14', '21-3610', 'Misrepresentation of age by a minor', '$150.00', 'M', 'Atchison City Ordinances', ['fake id', 'lied about age'], ''],
  ['5/17', '41-719', 'Consumption of liquor in a public place', '$55.00', 'M', 'Atchison City Ordinances', ['open container in public', 'drinking in public'], ''],
  ['5/32', '41-210', 'Selling liquor without a license', '$155.00', 'M', 'Atchison City Ordinances', ['unlicensed liquor', 'sold without license'], ''],
  ['5/50', '41-265', 'Consumption of CMB in a public place', '$55.00', 'M', 'Atchison City Ordinances', ['open beer in public', 'cmb in public'], ''],
  ['5/51', '41-102', '[Bar law] selling CMB or liquor after hours', '$55.00', 'M', 'Atchison City Ordinances', ['after hours', 'late sale'], ''],
  ['5/57', '41-2605', 'Allowing consumption or sale to a minor', '$105.00', 'M', 'Atchison City Ordinances', ['sold to minor', 'served a minor'], ''],
  ['5/59', '41-102', 'Selling liquor when only licensed for CMB', '$55.00', 'M', 'Atchison City Ordinances', ['cmb only', 'sold liquor'], ''],
  ['5/64', null, 'False ID or purchased entry on a licensed CMB', '$150.00', 'M', 'Atchison City Ordinances', ['false id at bar', 'fake id entry'], 'City-only.'],
  ['5/68', '41-2702(d)(2)', 'Sale of CMB without a license', '$250.00', 'M', 'Atchison City Ordinances', ['unlicensed cmb sale'], ''],
  ['7/4', null, 'Unlawful interference with animal control', '$500.00', 'M', 'Atchison City Ordinances', ['interfered with animal control', 'warden'], 'City-only.'],
  ['7/6', null, 'Breaking into the city dog pound', '$155.00', 'M', 'Atchison City Ordinances', ['broke into pound', 'dog pound'], 'City-only.'],
  ['7/7', '21-4310', 'Cruelty to animals', 'M/C', 'M', 'Atchison City Ordinances', ['cruelty', 'neglected animal', 'abused dog'], ''],
  ['7/40', null, 'Dog at large', '1st: $50.00 / 2nd: $100.00 / 3rd: $200.00', 'M', 'Atchison City Ordinances', ['loose dog', 'dog running'], 'Repeat offenses escalate.'],
  ['7/53', null, 'Keeping exotic animals', '$100.00', 'M', 'Atchison City Ordinances', ['exotic pet', 'kept a snake'], 'City-only.'],
  ['5970', '21-36(a)06(b)(1)', 'Possession of marijuana', 'M/A', 'M', 'Drug Related Charges', ['marijuana', 'weed', 'pot', 'thc', 'possession of marijuana'], 'Field test and weight recorded.'],
  ['6006', '21-36(a)09(b)(2)', 'Possession of drug paraphernalia', '$500.00', 'M', 'Drug Related Charges', ['paraphernalia', 'pipe', 'bowl', 'syringe'], ''],
  ['none', '65-4160(a)', 'Possession of cocaine or methamphetamine', 'M/A', 'M', 'Drug Related Charges', ['coke', 'meth', 'possession of meth'], ''],
  ['none', '21-5915', 'Failure to appear', 'M/A', 'M', 'Common Used Offenses', ['fta', 'missed court'], ''],
  ['none', '21-3764(d)', 'Unlawful removal of a theft detection device (Walmart)', 'M/A', 'M', 'Common Used Offenses', ['took the tag off', 'security tag removal'], ''],
  ['none', '21-2401', 'Warrant arrest', 'M/A', 'M', 'Common Used Offenses', ['warrant', 'picked up on a warrant'], ''],
  ['none', '38-1502', 'Child in need of care (CINC)', 'M/A', 'M', 'Common Used Offenses', ['cinc', 'child in need'], ''],
  ['none', '59-2908', 'Protective custody (PC)', 'M/A', 'M', 'Common Used Offenses', ['pc hold', 'protective custody'], ''],
  ['none', '75-5217', 'Parole violation', 'M/A', 'M', 'Common Used Offenses', ['parole violation', 'pv'], ''],
]

// Statewide statutes carried at the end of the offense list without an
// Atchison ordinance section.
const EXTRA = [
  ['none', '8-1561', 'Minimum speed regulation', '', 'I', 'Speeding and Fleeing', ['driving too slow', 'too slow', 'slow driving', 'slow speed', 'impeding traffic', 'impeding', 'below minimum speed', 'blocking traffic', 'driving too slowly', 'slower than minimum'], 'K.S.A. 8-1561(b): local authorities may declare a minimum speed limit. No Atchison Ord. 6667 section is listed on the sheet, so this is carried as state law.', 'S'],
]

const pick = (r, category) => {
  const flag = r[8]
  const stateLaw = flag === 'S'
  return {
    ksa_code: r[1],
    city_ordinance: stateLaw ? null : category === 'Criminal' ? 'Ord. 6666' : 'Ord. 6667',
    city_section: r[0] === 'none' || stateLaw ? null : r[0],
    title: r[2],
    aliases: r[6],
    category,
    sub_category: r[5],
    fine: r[3],
    court_cost: flag ? '' : COURT,
    no_court_cost: flag === 1,
    state_law: stateLaw || undefined,
    offense_type: r[4],
    elements: [
      `Establish: ${r[2].toLowerCase()}.`,
      'Identify the vehicle, location and time in your report.',
      'Note the condition or conduct that made it an offense.',
    ],
    quick_notes: r[7],
  }
}

// Element lists that need to be specific rather than templated.
const ELEMENTS = {
  '8-1567': [
    'Operating a motor vehicle on a public road',
    'Alcohol or drug in the body above the legal limit, or impaired',
    'Test result, refusal or observations recorded',
  ],
  '8-262': [
    'Operating a motor vehicle on a public highway',
    'License was suspended, cancelled or revoked at the time',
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
  '8-15,110': [
    'Vehicle displaying or operating with a license plate required under article 1 of chapter 8',
    'Plate covered in whole or part by clear/opaque material, or a frame/object, so it is not clearly visible or legible',
    'Alphanumeric registration, state, month and decal color not readable from a reasonably safe distance',
  ],
  '21-5839': [
    'Knowingly and without authorization accessed, damaged, modified, altered, destroyed, copied, disclosed or took possession of a computer, computer system, network or data',
    'Or used a computer to devise or execute a scheme to defraud or obtain money, property, services or other value by false pretenses',
    'Or knowingly exceeded authorization, disclosed an access code/password, or accessed or attempted to access a computer, system, website, software or data',
    'Identify the subsection (a)(1)-(5) and any monetary loss (more than $100,000 raises (a)(1)-(3) to severity level 5)',
  ],
  '8-1561': [
    'Operating a vehicle on a highway at a speed below any lawfully declared minimum speed',
    'Speed so slow as to impede the normal and reasonable movement of traffic',
    'Note conditions, and the declared minimum speed if one applies',
  ],
}

// Parking rows are marked with an 8th column = 1: the sheet charges them no court cost.
// A fine of M/A on the sheet means mandatory appearance, not a dollar figure.
// An 8th column = 'S' marks a statewide law with no Atchison fine (no Ord. 6667 section).

const rows = [...T.map((r) => pick(r, 'Traffic')), ...C.map((r) => pick(r, 'Criminal')), ...EXTRA.map((r) => pick(r, 'Traffic'))].map((o) => ({
  ...o,
  elements: ELEMENTS[o.ksa_code ?? ''] ?? o.elements,
  must_appear: o.fine === 'M/A' || undefined,
}))
mkdirSync('data', { recursive: true })
writeFileSync('data/offenses.json', JSON.stringify(rows, null, 1))
console.log(`${rows.length} entries`)
