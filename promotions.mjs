// Wrestling and MMA promotion pages (/categories/sports/<key>/): WWE, AEW, TNA, UFC, PFL, ONE Championship.
// A signer belongs to a promotion when their Wikipedia categories (public.signer_schools.cats, filled by the
// edge function signer-schools) name it: "WWE Champions", "WWE Hall of Fame inductees", "NWA/WCW/WWE United
// States Heavyweight Champions", "AEW World Champions", "All Elite Wrestling personnel", "TNA X Division
// Champions", "Ultimate Fighting Championship male fighters", "Professional Fighters League female fighters",
// "ONE Championship mixed martial artists"… Past and present roster both count.
export const PROMOTIONS = [
  { key: 'WWE', name: 'WWE', group: 'Wrestling', long: 'WWE (and WWF / NXT)', test: /(^|[\s/(])(WWE|WWF|NXT)\b/ },
  { key: 'AEW', name: 'AEW', group: 'Wrestling', long: 'All Elite Wrestling', test: /(^|[\s/(])AEW\b|All Elite Wrestling/ },
  { key: 'TNA', name: 'TNA', group: 'Wrestling', long: 'TNA / Impact Wrestling', test: /(^|[\s/(])TNA\b|Impact Wrestling|Total Nonstop Action/ },
  { key: 'UFC', name: 'UFC', group: 'MMA', long: 'Ultimate Fighting Championship', test: /Ultimate Fighting Championship|(^|[\s/(])UFC\b/ },
  { key: 'PFL', name: 'PFL', group: 'MMA', long: 'Professional Fighters League', test: /Professional Fighters League|(^|[\s/(])PFL\b/ },
  { key: 'ONE', name: 'ONE Championship', group: 'MMA', long: 'ONE Championship', test: /\bONE Championship\b/ },
];

export function promotionsFor(row) {
  const cats = row?.cats || [];
  return PROMOTIONS.filter((p) => cats.some((c) => p.test.test(c)));
}
