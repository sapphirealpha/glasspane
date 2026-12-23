import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIMITS, MAX_NAME_LENGTH, MAX_SAVED_LOOKS, defaultData, defaultDevicePrefs, defaultLook, type Range } from '../src/settings/model';
import { getPath, withPath } from '../src/settings/path';
import {
	normalizeHex,
	sanitizeData,
	sanitizeDevicePrefs,
	sanitizeFont,
	sanitizeLook,
	sanitizeName,
	sanitizeVaultPath,
} from '../src/settings/sanitize';

const HOSTILE: readonly unknown[] = [
	undefined,
	null,
	Number.NaN,
	Number.POSITIVE_INFINITY,
	Number.NEGATIVE_INFINITY,
	Number.MAX_VALUE,
	-1e9,
	-0,
	0,
	true,
	false,
	'',
	'constructor',
	'__proto__',
	'"; } body { display: none',
	'url(https://example.com/x)',
	'</style><script>',
	[],
	['#ffffff'],
	new Array(100_000).fill('#ffffff'),
	{},
	{ toString: () => 'native', valueOf: () => 50 },
	JSON.parse('{ "__proto__": { "enabled": false, "opacity": 0 }, "constructor": { "prototype": {} } }'),
];

/** Every path in a value, branches and leaves alike. */
function pathsOf(value: unknown, prefix = ''): string[] {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
	return Object.entries(value).flatMap(([key, child]) => [prefix + key, ...pathsOf(child, `${prefix}${key}.`)]);
}

function assertSameShape(actual: unknown, model: unknown, path: string): void {
	if (typeof model === 'object' && model !== null && !Array.isArray(model)) {
		assert.ok(typeof actual === 'object' && actual !== null, `${path} is not an object`);
		assert.equal(Object.getPrototypeOf(actual), Object.prototype, `${path} has a foreign prototype`);
		assert.deepEqual(Object.keys(actual), Object.keys(model), `${path} has other keys`);
		for (const [key, child] of Object.entries(model)) assertSameShape((actual as Record<string, unknown>)[key], child, `${path}.${key}`);
		return;
	}
	if (model === null) assert.ok(actual === null || (typeof actual === 'string' && /^#[0-9a-f]{6}$/.test(actual)), `${path} is not a colour`);
	else assert.equal(typeof actual, typeof model, `${path} has another type`);
	if (typeof actual === 'number') assert.ok(Number.isFinite(actual), `${path} is not finite`);
	// File names may hold any of these characters, which is why cssUrl() escapes them.
	if (typeof actual === 'string' && !path.endsWith('.wallpaper.image')) assert.doesNotMatch(actual, /["'\\;{}()<>]/, `${path} could break out of a CSS value`);
}

void test('any single bad value anywhere leaves a complete and stable data object', () => {
	const model = defaultData();
	for (const path of pathsOf(model)) {
		for (const value of HOSTILE) {
			const once = sanitizeData(withPath(model, path, value));
			assertSameShape(once, model, 'data');
			assert.deepEqual(sanitizeData(once), once, `${path} settles on a second pass`);
		}
	}
});

void test('values that are no object at all give the defaults', () => {
	for (const value of HOSTILE) {
		assert.deepEqual(sanitizeData(value), defaultData());
		assert.deepEqual(sanitizeLook(value), defaultLook());
		assert.deepEqual(sanitizeDevicePrefs(value), defaultDevicePrefs());
	}
});

void test('defaults pass through unchanged', () => {
	assert.deepEqual(sanitizeData(defaultData()), defaultData());
	assert.deepEqual(sanitizeDevicePrefs(defaultDevicePrefs()), defaultDevicePrefs());
});

void test('prototype keys are dropped and pollute nothing', () => {
	const text = `{
		"__proto__": { "polluted": true, "enabled": false },
		"constructor": { "prototype": { "polluted": true } },
		"look": {
			"__proto__": { "glass": { "mode": "native" } },
			"regions": { "__proto__": { "editor": { "opacity": 1 } }, "constructor": { "opacity": 1 } },
			"visibility": { "__proto__": { "ribbon": "hide" }, "toString": "hide" }
		}
	}`;
	assert.deepEqual(sanitizeData(JSON.parse(text)), defaultData());
	assert.equal(Object.hasOwn(Object.prototype, 'polluted'), false);
});

void test('the result shares no object with its input', () => {
	const input = defaultData();
	const output = sanitizeData(input);
	output.look.regions.editor.tint.light = '#000000';
	output.look.wallpaper.gradient.angle = 1;
	assert.deepEqual(input, defaultData());
});

void test('numbers are held inside their limits', () => {
	const cases: [string, Range][] = [
		['glass.saturation', LIMITS.saturation],
		['glass.highlight', LIMITS.highlight],
		['glass.shadow', LIMITS.shadow],
		['wallpaper.dim', LIMITS.dim],
		['wallpaper.blur', LIMITS.wallpaperBlur],
		['wallpaper.gradient.angle', LIMITS.angle],
		['regions.editor.opacity', LIMITS.opacity],
		['regions.menus.blur', LIMITS.blur],
		['shape.gap', LIMITS.gap],
		['shape.corners', LIMITS.corners],
		['shape.outline', LIMITS.outline],
		['type.textSize', LIMITS.textSize],
		['type.lineHeight', LIMITS.lineHeight],
		['type.lineWidth', LIMITS.lineWidth],
	];
	for (const [path, { min, max }] of cases) {
		const read = (value: number): unknown => getPath(sanitizeLook(withPath(defaultLook(), path, value)), path);
		assert.equal(read(1e6), max, path);
		assert.equal(read(-1e6), min, path);
		assert.equal(read(min), min, path);
		assert.equal(read(max), max, path);
	}
});

void test('zero keeps its meaning of following the theme for text sizes', () => {
	const read = (value: number): number => sanitizeLook(withPath(defaultLook(), 'type.textSize', value)).type.textSize;
	assert.equal(read(0), 0);
	assert.equal(read(1), LIMITS.textSize.min);
});

void test('only hex colours survive', () => {
	assert.equal(normalizeHex('#ABC'), '#aabbcc');
	assert.equal(normalizeHex(' #A1b2C3 '), '#a1b2c3');
	const refused = ['', 'red', '#12', '#1234', '#12345', '#12345678', '#ggg', 'abcdef', 'rgb(0,0,0)', '#fff;}', '#fff\n;', 'var(--x)', 0xffffff, null, ['#fff']];
	for (const value of refused) assert.equal(normalizeHex(value), null, String(value));
});

void test('font names of any script are kept, CSS is not', () => {
	for (const name of ['Inter', 'JetBrains Mono', 'M+ 1p', 'PT_Sans-2.0', '思源黑體', 'ヒラギノ角ゴ ProN', 'नोटो', 'AT&T Sans']) {
		assert.equal(sanitizeFont(` ${name} `), name);
	}
	for (const char of '"\'\\;:,(){}<>/*@!#%=\n\t\u0000\u2028') assert.equal(sanitizeFont(`a${char}b`), '', JSON.stringify(char));
	for (const value of ['x"; color: red', 'url(x)', 'var(--x)', 'x'.repeat(81), 7, null, ['Inter']]) assert.equal(sanitizeFont(value), '', String(value));
});

void test('image paths stay inside the vault', () => {
	const kept: [string, string][] = [
		['images/wall (1).png', 'images/wall (1).png'],
		[' 附件/桌布.jpg ', '附件/桌布.jpg'],
		['a/b.c/d..e.png', 'a/b.c/d..e.png'],
		['images\\wall.png', 'images/wall.png'],
	];
	for (const [value, expected] of kept) assert.equal(sanitizeVaultPath(value), expected);
	const refused = [
		'../x',
		'a/../b',
		'a\\..\\b',
		'..',
		'./a',
		'a/./b',
		'a//b',
		'a/',
		'/x',
		'\\\\server\\share\\x.png',
		'C:/x',
		'c:\\x',
		'file:///x',
		'app://local/x',
		'https://example.com/x.png',
		'data:image/png;base64,AAAA',
		'a\u0000b',
		'a\nb',
		'x'.repeat(501),
		'   ',
		7,
		null,
		['a.png'],
	];
	for (const value of refused) assert.equal(sanitizeVaultPath(value), '', String(value));
});

void test('names lose line breaks and surplus space', () => {
	assert.equal(sanitizeName('  My\n\tlook  '), 'My look');
	assert.equal(sanitizeName('x'.repeat(500)).length, MAX_NAME_LENGTH);
	for (const value of [null, 7, {}, ['x']]) assert.equal(sanitizeName(value), '');
});

void test('a shortened name settles on the first pass', () => {
	const once = sanitizeName(`${'x'.repeat(MAX_NAME_LENGTH - 1)} and more`);
	assert.equal(sanitizeName(once), once);
});

void test('shortening a name never cuts a character in half', () => {
	const name = sanitizeName(`${'x'.repeat(MAX_NAME_LENGTH - 1)}\u{1F319}`);
	assert.doesNotMatch(name, /\p{Surrogate}/u);
});

void test('saved looks need a name and a unique plain id', () => {
	const entry = (id: unknown, name: unknown = 'Name'): object => ({ id, name, look: {} });
	const { saved } = sanitizeData({
		saved: [entry('a'), entry('a', 'Again'), entry('B'), entry('../x'), entry(''), entry(7), entry('x'.repeat(65)), entry('c', ' '), null, 'x', entry('b-2')],
	});
	assert.deepEqual(
		saved.map(({ id, name }) => [id, name]),
		[
			['a', 'Name'],
			['b-2', 'Name'],
		],
	);
	assert.deepEqual(saved[0]?.look, defaultLook());
});

void test('saved looks are capped, however long the list is', () => {
	const endless = Array.from({ length: 200_000 }, (_, index) => ({ id: `id-${index}`, name: 'Name', look: null }));
	assert.equal(sanitizeData({ saved: endless }).saved.length, MAX_SAVED_LOOKS);
	assert.deepEqual(sanitizeData({ saved: { length: 3, 0: endless[0] } }).saved, []);
});
