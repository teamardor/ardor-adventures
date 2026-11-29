// Turns any RACE|RESULT simple-API list into the archive format.
// ALLOWLIST ONLY: fields not mapped below (phone, email, shirt size, TOD...) are dropped,
// so a list that accidentally includes personal data can never reach the public archive.
'use strict';

const FIELDS = {
  place: ['Place', 'OverallPlace', 'OverallRank', 'RankOA', 'Overall Place', 'Overall'],
  bib: ['Bib', 'BIB', 'Bib Number'],
  name: ['Name', 'Full Name', 'DisplayName'],
  firstName: ['FirstName', 'Firstname', 'First Name'],
  lastName: ['LastName', 'Lastname', 'Last Name'],
  race: ['RaceName', 'Race', 'Contest', 'ContestName', 'Distance Name'],
  time: ['ChipTime', 'Chip Time', 'Time', 'NetTime', 'Net Time', 'Finish Time', 'FinishTime'],
  gunTime: ['GunTime', 'Gun Time'],
  pace: ['Pace'],
  age: ['Age', 'age'],
  gender: ['Gender', 'Sex'],
  division: ['AgeGroup', 'AG', 'Age Group', 'Division'],
  divisionPlace: ['AgeGroupRank', 'AgeGroupPlace', 'RankAG', 'AG Place', 'Division Place', 'DivisionPlace', 'DivisionRank'],
  genderPlace: ['GenderRank', 'GenderPlace', 'RankG', 'Gender Place'],
  city: ['CityState', 'City', 'City, State', 'Location'],
  team: ['Team', 'TeamName', 'Team Name'],
  laps: ['Laps', 'Lap Count'],
  miles: ['Miles', 'Distance (mi)', 'Total Miles'],
  status: ['Status'],
};
const pick = (row, names) => { for (const n of names) if (row[n] !== undefined && row[n] !== null && row[n] !== '') return row[n]; return undefined; };
const rank = (v) => { const n = parseInt(String(v ?? '').replace(/\D+$/, ''), 10); return Number.isFinite(n) && n > 0 ? n : null; };
const clean = (v) => (v === undefined ? undefined : String(v).trim().replace(/\s+/g, ' ').replace(/[,\s]+$/, '')) || undefined;

// "Chan, Alvin" -> "Alvin Chan" so every year and event reads (and searches) the same way
function displayName(row) {
  let n = clean(pick(row, FIELDS.name));
  if (!n) n = [clean(pick(row, FIELDS.firstName)), clean(pick(row, FIELDS.lastName))].filter(Boolean).join(' ');
  const m = n && n.match(/^([^,]+),\s*(.+)$/);
  return m ? `${m[2]} ${m[1]}` : n;
}

// Does this list look like results (not a start list, team list or photo list)?
function looksLikeResults(rows) {
  if (!Array.isArray(rows) || !rows.length) return false;
  const keys = new Set(rows.flatMap((r) => Object.keys(r || {})));
  const has = (names) => names.some((n) => keys.has(n));
  return has(FIELDS.time) && has(FIELDS.place) && (has(FIELDS.name) || has(FIELDS.firstName)) && !keys.has('Percentage');
}

function normalize(rows) {
  const races = new Map();
  for (const row of rows) {
    const name = displayName(row);
    if (!name) continue;
    const raceName = clean(pick(row, FIELDS.race)) || 'Results';
    if (/^(ignore|test|testing|dummy)$/i.test(raceName)) continue; // internal RR contests
    const g = clean(pick(row, FIELDS.gender));
    const r = {
      place: rank(pick(row, FIELDS.place)),
      bib: clean(pick(row, FIELDS.bib)),
      name,
      gender: g ? g.charAt(0).toUpperCase() : undefined,
      age: rank(pick(row, FIELDS.age)) ?? undefined,
      division: clean(pick(row, FIELDS.division)),
      divisionPlace: rank(pick(row, FIELDS.divisionPlace)) ?? undefined,
      genderPlace: rank(pick(row, FIELDS.genderPlace)) ?? undefined,
      city: clean(pick(row, FIELDS.city)),
      team: clean(pick(row, FIELDS.team)),
      time: clean(pick(row, FIELDS.time)),
      gunTime: clean(pick(row, FIELDS.gunTime)),
      pace: clean(pick(row, FIELDS.pace)),
      laps: rank(pick(row, FIELDS.laps)) ?? undefined,
      miles: pick(row, FIELDS.miles) !== undefined ? Number(pick(row, FIELDS.miles)) : undefined,
      status: clean(pick(row, FIELDS.status)),
    };
    for (const k of Object.keys(r)) if (r[k] === undefined || r[k] === null || Number.isNaN(r[k])) delete r[k];
    if (!races.has(raceName)) races.set(raceName, []);
    races.get(raceName).push(r);
  }
  return [...races].map(([name, results]) => ({
    name,
    finishers: results.filter((r) => r.place).length,
    results: results.sort((a, b) => (a.place || 1e9) - (b.place || 1e9)),
  }));
}

module.exports = { normalize, looksLikeResults, displayName };
