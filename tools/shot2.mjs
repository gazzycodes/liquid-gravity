// Headless screenshots of the web build. Usage: node tools/shot.mjs <outdir> <script.json>
// Requires playwright + @sparticuz/chromium (see tools/README).
import chromium from '@sparticuz/chromium';
import { chromium as pw } from 'playwright';
import path from 'path';
import fs from 'fs';
const out = process.argv[2] || 'tools/out';
const steps = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
fs.mkdirSync(out, { recursive: true });
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../web/index.html');
const b = await pw.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--allow-file-access-from-files'], headless: true });
const p = await b.newPage({ viewport: { width: +(process.env.VW || 412), height: +(process.env.VH || 915) }, deviceScaleFactor: 1.5 });
const logs = [];
p.on('console', m => logs.push(m.type() + ': ' + m.text()));
p.on('pageerror', e => logs.push('PAGEERROR: ' + e.message));
await p.goto(process.env.BASE_URL || ('file://' + root));
for (const s of steps) {
  if (s.wait) await p.waitForTimeout(s.wait);
  if (s.eval) { const r = await p.evaluate(s.eval); if (r !== undefined) logs.push('eval: ' + JSON.stringify(r)); }
  if (s.click) await p.mouse.click(s.click[0], s.click[1]);
  if (s.shot) await p.screenshot({ path: path.join(out, s.shot), timeout: 120000 });
}
console.log(logs.join('\n'));
await b.close();
