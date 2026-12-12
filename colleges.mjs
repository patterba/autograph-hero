// College team pages (/colleges/<slug>/): 50 popular schools in the SEC, Big Ten, Big 12 and ACC.
// A signer belongs to a school when their Wikipedia article (public.signer_schools, filled by the
// edge function signer-schools) shows it: the infobox college / alma mater / education field, a
// "<Team> ... players" category (Alabama Crimson Tide football players) or "<School> alumni".
// Matching is exact on whole names, so "University of Alabama at Birmingham", "Texas Tech" or
// "Miami RedHawks" never count for Alabama, Texas or Miami.
//   team: athletic name (also the page name); short: what infoboxes write in the college field;
//   schools: the university's names, as Wikipedia titles them.
export const CONFERENCES = ['SEC', 'Big Ten', 'Big 12', 'ACC'];
export const COLLEGES = [
  // SEC
  { team: 'Alabama Crimson Tide', conf: 'SEC', short: ['Alabama'], schools: ['University of Alabama'] },
  { team: 'Georgia Bulldogs', conf: 'SEC', short: ['Georgia'], schools: ['University of Georgia'] },
  { team: 'LSU Tigers', conf: 'SEC', short: ['LSU', 'Louisiana State'], schools: ['Louisiana State University'] },
  { team: 'Florida Gators', conf: 'SEC', short: ['Florida'], schools: ['University of Florida'] },
  { team: 'Tennessee Volunteers', conf: 'SEC', short: ['Tennessee'], schools: ['University of Tennessee', 'University of Tennessee, Knoxville'], also: ['Tennessee Lady Volunteers'] },
  { team: 'Texas Longhorns', conf: 'SEC', short: ['Texas'], schools: ['University of Texas at Austin', 'University of Texas'] },
  { team: 'Oklahoma Sooners', conf: 'SEC', short: ['Oklahoma'], schools: ['University of Oklahoma'] },
  { team: 'Texas A&M Aggies', conf: 'SEC', short: ['Texas A&M'], schools: ['Texas A&M University'] },
  { team: 'Auburn Tigers', conf: 'SEC', short: ['Auburn'], schools: ['Auburn University'] },
  { team: 'Ole Miss Rebels', conf: 'SEC', short: ['Ole Miss', 'Mississippi'], schools: ['University of Mississippi'] },
  { team: 'Kentucky Wildcats', conf: 'SEC', short: ['Kentucky'], schools: ['University of Kentucky'] },
  { team: 'South Carolina Gamecocks', conf: 'SEC', short: ['South Carolina'], schools: ['University of South Carolina'] },
  { team: 'Arkansas Razorbacks', conf: 'SEC', short: ['Arkansas'], schools: ['University of Arkansas'] },
  { team: 'Missouri Tigers', conf: 'SEC', short: ['Missouri'], schools: ['University of Missouri'] },
  // Big Ten
  { team: 'Ohio State Buckeyes', conf: 'Big Ten', short: ['Ohio State'], schools: ['Ohio State University', 'The Ohio State University'] },
  { team: 'Michigan Wolverines', conf: 'Big Ten', short: ['Michigan'], schools: ['University of Michigan'] },
  { team: 'Penn State Nittany Lions', conf: 'Big Ten', short: ['Penn State'], schools: ['Pennsylvania State University', 'Penn State University'] },
  { team: 'USC Trojans', conf: 'Big Ten', short: ['USC', 'Southern California'], schools: ['University of Southern California'] },
  { team: 'Oregon Ducks', conf: 'Big Ten', short: ['Oregon'], schools: ['University of Oregon'] },
  { team: 'Washington Huskies', conf: 'Big Ten', short: ['Washington'], schools: ['University of Washington'] },
  { team: 'UCLA Bruins', conf: 'Big Ten', short: ['UCLA'], schools: ['University of California, Los Angeles'] },
  { team: 'Wisconsin Badgers', conf: 'Big Ten', short: ['Wisconsin'], schools: ['University of Wisconsin–Madison', 'University of Wisconsin-Madison', 'University of Wisconsin'] },
  { team: 'Iowa Hawkeyes', conf: 'Big Ten', short: ['Iowa'], schools: ['University of Iowa'] },
  { team: 'Nebraska Cornhuskers', conf: 'Big Ten', short: ['Nebraska'], schools: ['University of Nebraska–Lincoln', 'University of Nebraska-Lincoln', 'University of Nebraska'] },
  { team: 'Michigan State Spartans', conf: 'Big Ten', short: ['Michigan State'], schools: ['Michigan State University'] },
  { team: 'Indiana Hoosiers', conf: 'Big Ten', short: ['Indiana'], schools: ['Indiana University Bloomington', 'Indiana University'] },
  { team: 'Minnesota Golden Gophers', conf: 'Big Ten', short: ['Minnesota'], schools: ['University of Minnesota'] },
  { team: 'Purdue Boilermakers', conf: 'Big Ten', short: ['Purdue'], schools: ['Purdue University'] },
  // Big 12
  { team: 'Colorado Buffaloes', conf: 'Big 12', short: ['Colorado'], schools: ['University of Colorado Boulder', 'University of Colorado'] },
  { team: 'Kansas Jayhawks', conf: 'Big 12', short: ['Kansas'], schools: ['University of Kansas'] },
  { team: 'Texas Tech Red Raiders', conf: 'Big 12', short: ['Texas Tech'], schools: ['Texas Tech University'], also: ['Texas Tech Lady Raiders'] },
  { team: 'Baylor Bears', conf: 'Big 12', short: ['Baylor'], schools: ['Baylor University'], also: ['Baylor Lady Bears'] },
  { team: 'Oklahoma State Cowboys', conf: 'Big 12', short: ['Oklahoma State'], schools: ['Oklahoma State University'], also: ['Oklahoma State Cowgirls'] },
  { team: 'BYU Cougars', conf: 'Big 12', short: ['BYU', 'Brigham Young'], schools: ['Brigham Young University'] },
  { team: 'Utah Utes', conf: 'Big 12', short: ['Utah'], schools: ['University of Utah'] },
  { team: 'Arizona Wildcats', conf: 'Big 12', short: ['Arizona'], schools: ['University of Arizona'] },
  { team: 'Arizona State Sun Devils', conf: 'Big 12', short: ['Arizona State'], schools: ['Arizona State University'] },
  { team: 'Iowa State Cyclones', conf: 'Big 12', short: ['Iowa State'], schools: ['Iowa State University'] },
  { team: 'Kansas State Wildcats', conf: 'Big 12', short: ['Kansas State'], schools: ['Kansas State University'] },
  // ACC
  { team: 'Clemson Tigers', conf: 'ACC', short: ['Clemson'], schools: ['Clemson University'] },
  { team: 'Miami Hurricanes', conf: 'ACC', short: ['Miami (FL)', 'Miami (Florida)'], schools: ['University of Miami'] },
  { team: 'Florida State Seminoles', conf: 'ACC', short: ['Florida State'], schools: ['Florida State University'] },
  { team: 'North Carolina Tar Heels', conf: 'ACC', short: ['North Carolina', 'UNC'], schools: ['University of North Carolina at Chapel Hill', 'University of North Carolina'] },
  { team: 'Duke Blue Devils', conf: 'ACC', short: ['Duke'], schools: ['Duke University'] },
  { team: 'Notre Dame Fighting Irish', conf: 'ACC', short: ['Notre Dame'], schools: ['University of Notre Dame'] },
  { team: 'Louisville Cardinals', conf: 'ACC', short: ['Louisville'], schools: ['University of Louisville'] },
  { team: 'Syracuse Orange', conf: 'ACC', short: ['Syracuse'], schools: ['Syracuse University'] },
  { team: 'Virginia Tech Hokies', conf: 'ACC', short: ['Virginia Tech'], schools: ['Virginia Tech', 'Virginia Polytechnic Institute and State University'] },
  { team: 'Stanford Cardinal', conf: 'ACC', short: ['Stanford'], schools: ['Stanford University'] },
  { team: 'NC State Wolfpack', conf: 'ACC', short: ['NC State', 'North Carolina State'], schools: ['North Carolina State University'] },
];

const norm = (s) => String(s).normalize('NFKC').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();

// Which of the colleges a public.signer_schools row points to.
export function collegesFor(row) {
  if (!row) return [];
  const items = (row.items || []).map(norm);
  const cats = (row.cats || []).map(norm);
  return COLLEGES.filter((c) => {
    const teams = [c.team, ...(c.also || [])].map(norm);
    const exact = new Set([...teams, ...c.short.map(norm), ...c.schools.map(norm)]);
    if (items.some((v) => exact.has(v) || teams.some((t) => v.startsWith(`${t} `)))) return true;
    return cats.some((v) => teams.some((t) => v.startsWith(`${t} `) && / (players|coaches)$/.test(v))
      || c.schools.some((s) => v === `${norm(s)} alumni`));
  });
}
