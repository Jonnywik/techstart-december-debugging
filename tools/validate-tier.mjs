import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tier = Number(process.argv[2]);
const contentRoot = process.env.CONTENT_ROOT ?? process.argv[3] ?? 'content';
const privateRoot = process.env.PRIVATE_ROOT ?? process.argv[4] ?? 'private';
const rounds = ['r1-kapestart-pos', 'r2-techstart-todo', 'r3-eventpass', 'r4-iskolib', 'r5-hatipay'];
const counts = [5, 4, 4, 3, 3];
let failures = 0;
if (![1, 2, 3].includes(tier)) { console.error('Usage: node tools/validate-tier.mjs <tier 1-3>'); process.exit(1); }
const fail = (n, message) => { console.log(`${n}: ${message}`); failures++; };
for (let i = 0; i < rounds.length; i++) {
  const n = rounds[i], rel = `tier${tier}/${n}`, pub = path.join(contentRoot, rel), priv = path.join(privateRoot, rel), errors = [];
  const check = m => errors.push(m);
  const read = async (p, label) => { try { await access(p); return await readFile(p, 'utf8'); } catch { check(`missing or unreadable ${label}`); return ''; } };
  let files = {}, round, key;
  for (const f of ['index.html', 'style.css', 'script.js', 'round.json']) files[f] = await read(path.join(pub, f), f);
  const keyText = await read(path.join(priv, 'key.json'), 'key.json');
  for (const [f, t] of Object.entries({ ...files, 'key.json': keyText })) if (t.charCodeAt(0) === 0xfeff) check(`${f} starts with a UTF-8 BOM`);
  try { round = JSON.parse(files['round.json']); } catch { check('round.json is invalid JSON'); }
  try { key = JSON.parse(keyText); } catch { check('key.json is invalid JSON'); }
  if (round && key) {
    const mode = tier === 1 ? (i < 3 ? 'identify' : 'guided') : 'code', code = mode === 'code';
    if (round.id !== `t${tier}-r${i+1}` || round.tier !== tier || round.round !== i+1) check('round id/tier/round mismatch');
    if (round.bugCount !== counts[i]) check(`bugCount must be ${counts[i]}`);
    if (round.mode !== mode) check(`mode must be ${mode}`);
    const bugs = key.bugs ?? [], targets = code ? [] : round.targets ?? [], targetIds = new Set(targets.map(x => x.id));
    if (code && (round.targets || round.symptoms)) check('code rounds omit targets and symptoms');
    if (bugs.length !== round.bugCount) check('key.bugs length differs from bugCount');
    if (new Set(bugs.map(b => b.id)).size !== bugs.length) check('bug ids are not unique');
    if (!code && targets.length < 2 * round.bugCount) check('targets count is less than twice bugCount');
    const pairs = new Set();
    for (const b of bugs) {
      if (code) {
        if (b.targetId !== null || b.symptom !== null) check(`${b.id}: code bugs need targetId and symptom null`);
        if (typeof b.check !== 'string' || !b.check.trim()) check(`${b.id}: check must be a non-empty string`);
        else try { new Function(`return (async () => {${b.check}\n})`); } catch (e) { check(`${b.id}: check has a syntax error: ${e.message}`); }
        if (b.clue !== null) check(`${b.id}: clue must be null`);
        continue;
      }
      if (!targetIds.has(b.targetId)) check(`${b.id}: targetId does not exist`);
      const pair = `${b.targetId}\0${b.symptom}`; if (pairs.has(pair)) check(`${b.id}: duplicate targetId/symptom`); pairs.add(pair);
      if (!(round.symptoms ?? []).includes(b.symptom)) check(`${b.id}: symptom missing from round.symptoms`);
      if (mode === 'identify' && b.clue !== null) check(`${b.id}: clue must be null`);
      if (mode === 'guided' && (!Array.isArray(b.clue) || b.clue.length < 3 || b.clue.length > 5 || b.clue.some(x => typeof x !== 'string' || !x.trim()))) check(`${b.id}: clue must be 3-5 non-empty strings`);
    }
    const starter = new Set(['index.html', 'style.css', 'script.js']), copies = { ...files };
    for (const t of targets) {
      const s = t.selector ?? '', m = s.match(/^(#|\.)([\w-]+)$/);
      if (!m) { console.warn(`${n}: warning: complex selector ${s}`); continue; }
      const inHtml = m[1] === '#' ? new RegExp(`\\bid=["']${m[2]}["']`).test(files['index.html']) : new RegExp(`class=["'][^"']*\\b${m[2]}\\b`).test(files['index.html']);
      if (!inHtml && !new RegExp(`\\b${m[2]}\\b`).test(files['script.js'])) check(`${t.id}: selector not found in index.html or script.js`);
    }
    for (const b of bugs) {
      const f = b.fix ?? {};
      if (!starter.has(f.file)) { check(`${b.id}: fix.file must be a starter file`); continue; }
      if (typeof f.find !== 'string' || copies[f.file].split(f.find).length - 1 !== 1) check(`${b.id}: fix.find must occur exactly once after earlier fixes`);
      else if (f.find === f.replace) check(`${b.id}: fix.find and replace must differ`);
      else copies[f.file] = copies[f.file].replace(f.find, f.replace);
    }
    if (!/href=["']style\.css["']/.test(files['index.html']) || !/src=["']script\.js["']/.test(files['index.html'])) check('index.html must reference style.css and script.js');
    if (/https?:\/\//i.test(files['index.html'])) check('index.html contains network URL');
    for (const f of ['index.html', 'style.css', 'script.js']) if (/fetch\(|\b(?:BUG|TODO|FIXME)\b/.test(files[f])) check(`${f} contains forbidden marker`);
    for (const b of bugs) {
      const texts = [b.expected, b.actual, b.fix?.replace?.length > 12 && !files[b.fix.file]?.includes(b.fix.replace) ? b.fix.replace : null, ...(Array.isArray(b.clue) ? b.clue : []), b.check?.length > 12 ? b.check : null].filter(x => typeof x === 'string' && x.length);
      if (Object.values(files).some(f => texts.some(x => f.includes(x)))) check(`${b.id}: private text leaks into public files`);
    }
  }
  if (errors.length) for (const e of errors) fail(n, e); else console.log(`${n}: OK`);
}
console.log(`Summary: ${rounds.length} rounds checked; ${failures} failure(s)`);
process.exit(failures ? 1 : 0);
