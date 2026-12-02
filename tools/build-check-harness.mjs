import fs from 'node:fs';
import path from 'node:path';

// Builds one self-contained HTML page that runs every coding-round check against
// the starter, each single-fix variant, and the all-fixed variant of each round.
// Usage: node tools/build-check-harness.mjs <tier> <outFile.html>
const [tierArg, outFile] = process.argv.slice(2);
const tier = Number(tierArg);
if (!Number.isInteger(tier) || !outFile) throw new Error('Usage: node tools/build-check-harness.mjs <tier> <outFile.html>');
const contentRoot = process.env.CONTENT_ROOT ?? 'content';
const privateRoot = process.env.PRIVATE_ROOT ?? 'private';
const names = ['r1-kapestart-pos', 'r2-techstart-todo', 'r3-eventpass', 'r4-iskolib', 'r5-hatipay'];
const rounds = [], skipped = [];
for (const name of names) {
  const dir = path.join(contentRoot, `tier${tier}`, name), keyFile = path.join(privateRoot, `tier${tier}`, name, 'key.json');
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'round.json'), 'utf8'));
    if (meta.mode !== 'code') { skipped.push(`${name}: skipped (mode is not code)`); continue; }
    const key = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
    const files = Object.fromEntries(['index.html', 'style.css', 'script.js'].map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
    rounds.push({ id: meta.id, name, bugs: key.bugs, files });
  } catch { skipped.push(`${name}: skipped (files missing or invalid)`); }
}

// Runs in the browser. Written as a real function so no escaping is needed.
async function harness(DATA) {
  const END_SCRIPT = '<' + '/script>';
  const RECORDER = '<script>window.__errors=[];addEventListener("error",e=>__errors.push(e.message||"error"));addEventListener("unhandledrejection",e=>__errors.push(String(e.reason)))' + END_SCRIPT;
  const lines = [...DATA.skipped];
  let pass = 0, fail = 0;
  const variants = round => [['starter', []], ...round.bugs.map(b => ['fix-' + b.id, [b.id]]), ['all', round.bugs.map(b => b.id)]];
  const htmlFor = (round, ids) => {
    const f = { ...round.files };
    for (const b of round.bugs) if (ids.includes(b.id)) {
      if (!f[b.fix.file]?.includes(b.fix.find)) throw Error('fix text missing: ' + b.id);
      f[b.fix.file] = f[b.fix.file].replace(b.fix.find, () => b.fix.replace);
    }
    return f['index.html']
      .replace(/<head[^>]*>/i, m => m + RECORDER)
      .replace(/<link[^>]+href=["']style\.css["'][^>]*>/i, () => '<style>' + f['style.css'] + '</style>')
      .replace(new RegExp('<script[^>]+src=["\']script\\.js["\'][^>]*>\\s*<' + '/script>', 'i'), '')
      .replace(/<\/body>/i, () => '<script>' + f['script.js'] + END_SCRIPT + '</body>');
  };
  const loadErrors = new Set();
  async function runOne(round, v, b, ids) {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:absolute;left:-2000px;width:1024px;height:800px';
    let got = false;
    try {
      frame.srcdoc = htmlFor(round, ids);
      const loaded = new Promise((res, rej) => { frame.onload = res; setTimeout(() => rej(Error('load timeout')), 3000); });
      document.body.append(frame);
      await loaded;
      await new Promise(r => setTimeout(r, 100));
      const before = frame.contentWindow.__errors?.slice() || [];
      const tag = round.id + ' variant=' + v;
      if ((v === 'all' || DATA.tier === 3) && before.length && !loadErrors.has(tag)) { loadErrors.add(tag); lines.push('LOAD-ERROR ' + tag + ' ' + before.join('; ')); fail++; }
      const fn = new frame.contentWindow.Function('return (async () => {' + b.check + '\n})()');
      got = await Promise.race([Promise.resolve().then(fn).then(x => x === true, () => false), new Promise(r => setTimeout(() => r(false), 3000))]);
    } catch (e) { lines.push('HARNESS-ERROR ' + round.id + ' variant=' + v + ' bug=' + b.id + ' ' + e.message); }
    finally { frame.remove(); }
    const expected = v === 'all' || v === 'fix-' + b.id;
    if (got !== expected) { lines.push('MISMATCH ' + round.id + ' variant=' + v + ' bug=' + b.id + ' expected=' + expected + ' got=' + got); fail++; } else pass++;
  }
  for (const round of DATA.rounds) {
    const tasks = [];
    for (const [v, ids] of variants(round)) for (const b of round.bugs) tasks.push([round, v, b, ids]);
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(8, tasks.length) }, async () => { while (i < tasks.length) await runOne(...tasks[i++]); }));
  }
  const final = 'HARNESS DONE pass=' + pass + ' fail=' + fail;
  lines.push(final);
  document.getElementById('report').textContent = lines.join('\n');
  for (const line of lines) console.log(line);
  document.title = final;
}

const data = JSON.stringify({ rounds, skipped, tier }).replace(/</g, '\\u003c');
const code = `(${harness.toString()})(${data});`.replace(/<\/script/gi, '<\\/script');
const page = `<!doctype html><html><head><meta charset="utf-8"><title>Check harness running</title></head><body><pre id="report">running...</pre><script>${code}</script></body></html>`;
fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
fs.writeFileSync(outFile, page, 'utf8');
console.log(`wrote ${outFile}: ${rounds.length} code round(s), ${skipped.length} skipped`);
