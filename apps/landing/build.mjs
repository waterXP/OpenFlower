import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderHeader, renderHome } from '@openflower/ui/home';

const file = path => fileURLToPath(new URL(path, import.meta.url));
const dist = file('./dist/');
rmSync(dist, { force: true, recursive: true });
mkdirSync(dist);
const template = readFileSync(file('./index.html'), 'utf8');
writeFileSync(file('./dist/index.html'), template.replace('<!-- OPENFLOWER_HOME -->', renderHeader() + renderHome()));
for (const asset of ['logo.svg', 'favicon.svg', 'robot-avatar.svg']) cpSync(file(asset), file(`./dist/${asset}`));
cpSync(file('./landing.mjs'), file('./dist/landing.mjs'));
cpSync(file('./OpenFlower-LICENSE.txt'), file('./dist/LICENSE.txt'));
cpSync(file('./OpenFlower-LICENSE.en.txt'), file('./dist/LICENSE.en.txt'));
cpSync(file('./NOTICE'), file('./dist/NOTICE.txt'));
cpSync(fileURLToPath(new URL('.', import.meta.resolve('@openflower/ui/home'))), file('./dist/home'), { recursive: true });
