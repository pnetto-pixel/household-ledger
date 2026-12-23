import { readFileSync, writeFileSync } from 'node:fs';
import { features } from '../lib/features.js';
const file = new URL('../lib/features.js', import.meta.url);
const [mode, ...ids] = process.argv.slice(2);
if (!mode) console.table(features);
else {
  if (!['on', 'off'].includes(mode) || !ids.length || !ids.every((id) => Object.hasOwn(features, id))) {
    throw Error('Usage: node tools/feature.js [off|on S1 D2 ...]');
  }
  let text = readFileSync(file, 'utf8');
  for (const id of ids)
    text = text.replace(new RegExp(id + ': (true|false),'), id + ': ' + (mode === 'on') + ',');
  writeFileSync(file, text);
  console.log('Rebuild and redeploy the UI and API together.');
}
