import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultLook } from '../src/settings/model';
import { BUILTIN_LOOKS } from '../src/settings/presets';
import { exportLook, importLook, type ImportError } from '../src/settings/transfer';
import { change, fullyChangedLook } from './support/environment';

/** A valid file with some of its top-level fields replaced. */
function file(changes: Record<string, unknown> = {}): string {
	return JSON.stringify({ format: 'glasspane-look', version: 1, name: 'Name', look: defaultLook(), ...changes });
}

function assertRefused(text: string, error: ImportError, label = text): void {
	assert.deepEqual(importLook(text), { ok: false, error }, label);
}

void test('a look survives the round trip', () => {
	for (const look of [fullyChangedLook(), ...BUILTIN_LOOKS.map((builtin) => builtin.look)]) {
		assert.deepEqual(importLook(exportLook('My look', look)), { ok: true, name: 'My look', look });
	}
});

void test('the file is readable and describes itself', () => {
	const text = exportLook(' My\nlook ', defaultLook());
	assert.ok(text.split('\n').length > 50);
	const parsed = JSON.parse(text) as Record<string, unknown>;
	assert.deepEqual(Object.keys(parsed), ['format', 'version', 'name', 'look']);
	assert.deepEqual([parsed.format, parsed.version, parsed.name], ['glasspane-look', 1, 'My look']);
});

void test('the wallpaper path never leaves the vault', () => {
	const look = change(defaultLook(), { 'wallpaper.kind': 'image', 'wallpaper.image': 'Private/holiday.jpg', 'wallpaper.builtin': 'ember' });
	const text = exportLook('Name', look);
	assert.doesNotMatch(text, /Private|holiday/);
	assert.deepEqual(importLook(text), { ok: true, name: 'Name', look: change(look, { 'wallpaper.kind': 'builtin', 'wallpaper.image': '' }) });
});

void test('an unused wallpaper path is dropped without changing the wallpaper', () => {
	const look = change(defaultLook(), { 'wallpaper.kind': 'gradient', 'wallpaper.image': 'Private/holiday.jpg' });
	const text = exportLook('Name', look);
	assert.doesNotMatch(text, /Private|holiday/);
	const result = importLook(text);
	assert.ok(result.ok);
	assert.equal(result.look.wallpaper.kind, 'gradient');
});

void test('exporting leaves the look in use alone', () => {
	const look = change(defaultLook(), { 'wallpaper.kind': 'image', 'wallpaper.image': 'a.png' });
	exportLook('Name', look);
	assert.equal(look.wallpaper.image, 'a.png');
	assert.equal(look.wallpaper.kind, 'image');
});

void test('an imported wallpaper path is dropped', () => {
	const look = change(defaultLook(), { 'wallpaper.kind': 'image', 'wallpaper.image': 'a.png' });
	assert.deepEqual(importLook(file({ look })), { ok: true, name: 'Name', look: defaultLook() });
});

void test('imported content is cleaned like any other', () => {
	const look = { glass: { mode: 'evil', saturation: 1e9 }, type: { textFont: 'x"; }' }, regions: { editor: { opacity: '5' } }, extra: 1 };
	const result = importLook(file({ look, name: `  A\n${'x'.repeat(200)}` }));
	assert.ok(result.ok);
	assert.deepEqual(result.look, change(defaultLook(), { 'glass.saturation': 200 }));
	assert.ok(result.name.startsWith('A x') && result.name.length <= 60);
});

void test('a missing name comes back empty', () => {
	for (const name of [undefined, null, 7, '', '  \n ']) {
		const result = importLook(file({ name }));
		assert.ok(result.ok);
		assert.equal(result.name, '');
	}
});

void test('a byte order mark and surrounding space are accepted', () => {
	assert.equal(importLook(`\uFEFF${file()}`).ok, true);
	assert.equal(importLook(`\uFEFF\r\n${file()}\n`).ok, true);
});

void test('text that is no JSON is refused', () => {
	for (const text of ['', ' ', 'hello', '{', `${file()}x`, "{'format':'glasspane-look'}"]) assertRefused(text, 'not-json');
});

void test('JSON that is no look is refused', () => {
	for (const text of ['null', '1', '"x"', '[]', '{}', `[${file()}]`]) assertRefused(text, 'not-a-look');
	const damaged = [
		{ format: 'other' },
		{ format: 'GLASSPANE-LOOK' },
		{ format: ['glasspane-look'] },
		{ format: undefined },
		{ version: undefined },
		{ version: null },
		{ version: '1' },
		{ version: '2' },
		{ version: 0 },
		{ version: -1 },
		{ version: 0.5 },
		{ look: undefined },
		{ look: null },
		{ look: [] },
		{ look: 'x' },
	];
	for (const fields of damaged) assertRefused(file(fields), 'not-a-look', JSON.stringify(fields));
	assertRefused('{ "__proto__": { "format": "glasspane-look", "version": 1, "look": {} } }', 'not-a-look');
});

void test('a file from a later version says so, even when its look is stored differently', () => {
	assertRefused(file({ version: 2 }), 'newer-version');
	assertRefused(file({ version: 2, look: undefined, looks: [] }), 'newer-version');
	assertRefused(file({ version: 99, format: 'other' }), 'not-a-look');
});

void test('the size limit counts bytes and applies before parsing', () => {
	const padded = (size: number): string => file().padEnd(size, ' ');
	assert.equal(importLook(padded(100_000)).ok, true);
	assertRefused(padded(100_001), 'too-large', 'one byte over');
	assertRefused(file({ name: '桌'.repeat(40_000) }), 'too-large', 'over in bytes, not in characters');
	assertRefused('['.repeat(5_000_000), 'too-large', 'deeply nested');
});
