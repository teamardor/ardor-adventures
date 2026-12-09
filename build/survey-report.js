// Post-race survey report: reads the answers from DynamoDB (AWS CLI, owner's credentials) and writes a private
// summary into docs/marketing/surveys/ (git-ignored: answers and emails never go into the public repo).
//
//   npm run survey -- resolution-run 2027                  summary + raw CSV + core metrics row
//   npm run survey -- resolution-run 2027 --invited 412    also shows the response rate
//   npm run survey -- resolution-run 2027 --tests          include test answers (staging / 127.0.0.1)
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadAll, buildSurvey } = require('./lib/data');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'marketing', 'surveys');
const TABLE = 'ArdorSurveyResponses';
const REGION = 'us-west-2';

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i === -1 ? null : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const [slug, year] = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1] === '--invited'));
if (!slug || !/^\d{4}$/.test(year || '')) { console.error('Usage: npm run survey -- <event-slug> <year> [--invited N] [--tests]'); process.exit(1); }
const invited = Number(flag('--invited')) || null;
const withTests = !!flag('--tests');

const data = loadAll(ROOT);
const ev = data.events.find((e) => e.slug === slug);
if (!ev) { console.error(`No event "${slug}"`); process.exit(1); }
const survey = buildSurvey(ev, ev.years[year] || {}, year, JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'surveys.json'), 'utf8')));
if (!survey) { console.error(`${slug} has no survey for ${year} (years.${year}.survey)`); process.exit(1); }

// ---- read answers (the CLI pages through everything itself)
const raw = execFileSync('aws', ['dynamodb', 'query', '--table-name', TABLE, '--region', REGION, '--output', 'json',
  '--key-condition-expression', 'survey=:s', '--expression-attribute-values', JSON.stringify({ ':s': { S: survey.id } })],
{ encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const plain = (v) => ('S' in v ? v.S : 'N' in v ? Number(v.N) : 'BOOL' in v ? v.BOOL : 'M' in v ? Object.fromEntries(Object.entries(v.M).map(([k, x]) => [k, plain(x)])) : null);
const all = JSON.parse(raw).Items.map((it) => Object.fromEntries(Object.entries(it).map(([k, v]) => [k, plain(v)])));
const rows = all.filter((r) => withTests || !r.test);
const tests = all.length - all.filter((r) => !r.test).length;
const n = rows.length;

// ---- tally
const pct = (x, of = n) => (of ? `${Math.round((100 * x) / of)}%` : '–');
const qById = Object.fromEntries(survey.questions.map((q) => [q.id, q]));
const labelOf = (qid, v) => qById[qid]?.options?.find((o) => o.value === v)?.label || v;
function nps(list) {
  const s = list.map((r) => r.answers.recommend).filter((v) => typeof v === 'number');
  if (!s.length) return null;
  const pro = s.filter((v) => v >= 9).length, det = s.filter((v) => v <= 6).length;
  return { n: s.length, score: Math.round((100 * (pro - det)) / s.length), avg: (s.reduce((a, b) => a + b, 0) / s.length).toFixed(1), pro, pas: s.length - pro - det, det };
}
const bar = (count, of) => '█'.repeat(of ? Math.round((20 * count) / of) : 0);

const md = [];
const title = `${ev.name} ${year}: post-race survey`;
md.push(`# ${title}`, '');
md.push(`Private (docs/marketing is git-ignored). Generated ${new Date().toISOString().slice(0, 10)} from DynamoDB \`${TABLE}\`, survey \`${survey.id}\`.`, '');
md.push(`- **Window:** ${survey.opens} to ${survey.closes}`);
md.push(`- **Responses:** ${n}${invited ? ` of ${invited} invited (${pct(n, invited)} response rate)` : ''}${withTests ? ' (test answers included)' : tests ? `; ${tests} test answers left out` : ''}`);
md.push('');

const total = nps(rows);
md.push('## Would they recommend us?', '');
if (total) {
  md.push(`**Net Promoter Score ${total.score > 0 ? '+' : ''}${total.score}** (average ${total.avg} out of 10, ${total.n} answers): ${total.pro} promoters (9–10), ${total.pas} passives (7–8), ${total.det} detractors (0–6).`, '');
  md.push('| Score | Count | |', '|---|---:|---|');
  for (let v = 10; v >= 0; v--) { const c = rows.filter((r) => r.answers.recommend === v).length; if (c) md.push(`| ${v} | ${c} | ${bar(c, total.n)} |`); }
  md.push('');
  if (qById.race) {
    md.push('**By what they did**', '', '| | Answers | NPS | Average |', '|---|---:|---:|---:|');
    for (const o of qById.race.options) { const s = nps(rows.filter((r) => r.answers.race === o.value)); if (s) md.push(`| ${o.label} | ${s.n} | ${s.score} | ${s.avg} |`); }
    md.push('');
  }
} else md.push('No answers yet.', '');

const tallies = {};
for (const q of survey.questions.filter((x) => x.isChoice)) {
  const answered = rows.filter((r) => r.answers[q.id] != null);
  const counts = q.options.map((o) => ({ ...o, c: answered.filter((r) => r.answers[q.id] === o.value).length })).sort((a, b) => b.c - a.c);
  tallies[q.id] = counts;
  md.push(`## ${q.label}`, '', `${answered.length} answers.`, '', '| | Count | Share | |', '|---|---:|---:|---|');
  for (const o of counts) md.push(`| ${o.label} | ${o.c} | ${pct(o.c, answered.length)} | ${bar(o.c, answered.length)} |`);
  md.push('');
}

const context = (r) => [r.answers.race && labelOf('race', r.answers.race), typeof r.answers.recommend === 'number' && `${r.answers.recommend}/10`].filter(Boolean).join(', ');
for (const q of survey.questions.filter((x) => x.isText)) {
  const said = rows.filter((r) => r.answers[q.id]);
  md.push(`## ${q.label}`, '', `${said.length} answers (what they did and their score in brackets). Names are never asked; check for any a runner typed in before quoting.`, '');
  for (const r of said) md.push(`- ${String(r.answers[q.id]).replace(/\s+/g, ' ')}${context(r) ? ` *(${context(r)})*` : ''}`);
  md.push('');
}

const reply = rows.filter((r) => r.email);
md.push('## Asked for a reply', '');
if (reply.length) for (const r of reply) md.push(`- ${r.email}: change: "${r.answers.change || '–'}"; keep: "${r.answers.keep || '–'}" *(${context(r)})*`);
else md.push('Nobody.');
md.push('', '## What I take from it', '', '_To fill in: themes from keep and change, surprises, and three things to do before next year._', '');

fs.mkdirSync(OUT, { recursive: true });
const base = path.join(OUT, survey.id);
fs.writeFileSync(`${base}.md`, md.join('\n'));

// raw CSV, one row per response
const cols = survey.questions.map((q) => q.id);
const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
fs.writeFileSync(`${base}.csv`, [['id', 'test', ...cols, 'email'].join(','), ...rows.map((r) => [r.id, r.test, ...cols.map((c) => r.answers[c]), r.email].map(esc).join(','))].join('\n') + '\n');

// core metrics across events and years: one row per survey, replaced on each run
const metricsFile = path.join(OUT, 'core-metrics.csv');
const head = 'survey,event,year,responses,invited,response_rate,nps,avg_recommend,top_reason,top_heard,updated';
const keep = fs.existsSync(metricsFile) ? fs.readFileSync(metricsFile, 'utf8').trim().split('\n').slice(1).filter((l) => l && !l.startsWith(`${survey.id},`)) : [];
const top = (id) => (tallies[id]?.[0]?.c ? tallies[id][0].value : '');
const row = [survey.id, slug, year, n, invited || '', invited ? (n / invited).toFixed(3) : '', total ? total.score : '', total ? total.avg : '', top('reason'), top('heard'), new Date().toISOString().slice(0, 10)];
fs.writeFileSync(metricsFile, [head, ...keep, row.map(esc).join(',')].sort((a, b) => (a === head ? -1 : b === head ? 1 : a.localeCompare(b))).join('\n') + '\n');

console.log(`${survey.id}: ${n} responses${tests && !withTests ? ` (+${tests} tests left out)` : ''}${total ? `, NPS ${total.score}` : ''}`);
console.log(`  ${path.relative(ROOT, base)}.md / .csv, and ${path.relative(ROOT, metricsFile)}`);
