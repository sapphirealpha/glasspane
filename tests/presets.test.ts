import assert from 'node:assert/strict';
import { test } from 'node:test';
import { en } from '../src/i18n/en';
import { zhTw } from '../src/i18n/zh-tw';
import { isRisky } from '../src/safety/risk';
import { REGION_IDS, VISIBILITY_TARGETS, defaultLook } from '../src/settings/model';
import { BUILTIN_LOOKS, BUILTIN_LOOK_IDS } from '../src/settings/presets';
import { sanitizeLook } from '../src/settings/sanitize';
import { contrast, hexToRgb } from '../src/style/color';
import { compileLook } from '../src/style/compile';
import { USUAL_THEME, environment } from './support/environment';

const SCHEMES = ['light', 'dark'] as const;

/** Paths of the values that differ between two looks. */
function differences(a: unknown, b: unknown, path = ''): string[] {
	if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
		return Object.entries(a).flatMap(([key, value]) => differences(value, (b as Record<string, unknown>)[key], path ? `${path}.${key}` : key));
	}
	return a === b ? [] : [path];
}

void test('the list matches the declared ids', () => {
	assert.deepEqual(
		BUILTIN_LOOKS.map(({ id }) => id),
		[...BUILTIN_LOOK_IDS],
	);
	assert.deepEqual(BUILTIN_LOOKS[0]?.look, defaultLook());
});

void test('every look is already clean', () => {
	for (const { id, look } of BUILTIN_LOOKS) assert.deepEqual(sanitizeLook(look), look, id);
});

void test('no look hides anything, and only native glass asks for confirmation', () => {
	for (const { id, look } of BUILTIN_LOOKS) {
		for (const target of VISIBILITY_TARGETS) assert.notEqual(look.visibility[target], 'hide', `${id} hides ${target}`);
		assert.equal(isRisky(defaultLook(), look, { themes: USUAL_THEME, nativeAvailable: true }), look.glass.mode === 'native', id);
	}
});

void test('no look depends on a file', () => {
	for (const { id, look } of BUILTIN_LOOKS) {
		assert.notEqual(look.wallpaper.kind, 'image', id);
		assert.equal(look.wallpaper.image, '', id);
	}
});

void test('only the default look leaves the window without glass', () => {
	assert.deepEqual(
		BUILTIN_LOOKS.filter(({ look }) => look.glass.mode === 'off').map(({ id }) => id),
		['plain'],
	);
});

void test('any two looks differ in more than colour', () => {
	const isColor = /^colors\.|\.tint\.|^wallpaper\.(builtin|gradient)|^glass\.saturation$/;
	// The first glass look shows what the plain one sets aside, so they differ in the mode alone.
	const looks = BUILTIN_LOOKS.filter(({ id }) => id !== 'plain');
	for (const [index, first] of looks.entries()) {
		for (const second of looks.slice(index + 1)) {
			const shared = differences(first.look, second.look).filter((path) => !isColor.test(path));
			assert.ok(shared.length >= 8, `${first.id} and ${second.id} differ only in ${shared.join(', ')}`);
		}
	}
});

void test('accents and tints stay readable with the usual theme colours', () => {
	for (const { id, look } of BUILTIN_LOOKS) {
		for (const scheme of SCHEMES) {
			const { text, background } = USUAL_THEME[scheme];
			const { accent } = look.colors[scheme];
			if (accent) assert.ok(contrast(hexToRgb(accent), background) >= 3, `${id}: ${accent} in ${scheme}`);
			for (const region of REGION_IDS) {
				const tint = look.regions[region].tint[scheme];
				if (tint) assert.ok(contrast(text, hexToRgb(tint)) >= 7, `${id}: ${region} ${tint} in ${scheme}`);
			}
		}
	}
	const blossom = BUILTIN_LOOKS.find(({ id }) => id === 'blossom')?.look;
	assert.ok(blossom?.colors.light.accent && blossom.colors.dark.accent, 'blossom needs an accent in both schemes');
});

void test('looks appear as designed, without help from the readability guard', () => {
	for (const { id, look } of BUILTIN_LOOKS) {
		for (const dark of [false, true]) {
			for (const nativeAvailable of [true, false]) {
				assert.deepEqual(compileLook(look, environment({ dark, nativeAvailable })).raised, {}, `${id}, ${dark ? 'dark' : 'light'}, native ${String(nativeAvailable)}`);
			}
		}
	}
});

void test('every look has a name and a description in every language', () => {
	const tables: Record<string, Partial<Record<string, string>>> = { en, zhTw };
	for (const [language, table] of Object.entries(tables)) {
		for (const id of BUILTIN_LOOK_IDS) {
			for (const key of [`look.${id}`, `look.${id}.desc`]) assert.ok(table[key]?.trim(), `${language} lacks ${key}`);
		}
	}
});
