// Renders the same data with the PHP renderer and the browser-side port and
// fails on any difference. Run from the repo root: node demo/prototype/parity-test.mjs
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const { render } = require('./renderer.js');

const php = `<?php
require ${JSON.stringify(join(root, 'waeverstad-schedule/includes/class-renderer.php'))};
$input = json_decode(file_get_contents($argv[1]), true);
echo (new Waeverstad\\Schedule\\Renderer($input['data'], $input['options']))->render();`;

const schedule = JSON.parse(readFileSync(join(root, 'waeverstad-schedule/data/schedule.json'), 'utf8'));
const nasty = '"\'><img src=x onerror=alert(1)></script>& ëù ’ Gij&Ik 0';
const edge = structuredClone(schedule);
edge.sample = false;
edge.note = nasty;
edge.days[0].themes = [{ title: nasty, label: '18+', parts: ['Rondje Waeverstad', nasty], with: nasty }, { title: 'Tweede', parts: 'Los onderdeel' }];
edge.days[1].themes = [];
edge.days[2].items.push({ location: 'waevertent', from: '11:00', to: '12:15', title: 'Vroeg ' + nasty, with: nasty, label: '18+' });
edge.days[3].items.push({ location: 'waevertent', from: '22:55', to: '24:00', title: 'Lanterfantje (22.55u)' });
edge.days[4].items.push({ location: 'gijik', daypart: 'allday', title: nasty });
edge.locations.push({ id: 'leeg', name: 'Lege bar', kind: 'bar' });

const cases = [
	['schedule.json', schedule, {}],
	['schedule.json without title', schedule, { title: '' }],
	['edge cases', edge, { title: nasty }],
];

const dir = mkdtempSync(join(tmpdir(), 'wvp-parity-'));
const script = join(dir, 'render.php');
writeFileSync(script, php);
let failed = 0;
for (const [name, data, options] of cases) {
	const input = join(dir, 'input.json');
	writeFileSync(input, JSON.stringify({ data, options: { title: 'Programma', ...options } }));
	const fromPhp = execFileSync('php', [script, input], { encoding: 'utf8' });
	const fromJs = render(data, options);
	if (fromPhp === fromJs) {
		console.log(`ok    ${name} (${fromJs.length} bytes)`);
	} else {
		failed++;
		let i = 0;
		while (fromPhp[i] === fromJs[i]) i++;
		console.log(`FAIL  ${name}: first difference at ${i}`);
		console.log('  php: ' + JSON.stringify(fromPhp.slice(Math.max(0, i - 80), i + 80)));
		console.log('  js:  ' + JSON.stringify(fromJs.slice(Math.max(0, i - 80), i + 80)));
	}
}
rmSync(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
