import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';

// Runs from the "version" script in package.json, after npm has picked the new version.
const target = process.env.npm_package_version ?? '';
if (!/^\d+\.\d+\.\d+$/.test(target)) {
	console.error(`Cannot use "${target}" as a version. Run this through "npm version" with a version like 1.2.3.`);
	process.exit(1);
}

const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const write = (file, content) => writeFileSync(file, `${JSON.stringify(content, null, '\t')}\n`);

const manifest = read('manifest.json');
write('manifest.json', { ...manifest, version: target });

// Obsidian offers an older app only the versions listed here, so every release needs an entry.
write('versions.json', { ...read('versions.json'), [target]: manifest.minAppVersion });
