import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BLACK, WHITE, contrast, hexToRgb, linear, mix, opacityFloor, readableOn, rgbToHex, rgbToHsl, type Rgb } from '../src/style/color';

/** An even spread through the colour cube. */
const CUBE: Rgb[] = [0, 51, 102, 153, 204, 255].flatMap((r) => [0, 51, 102, 153, 204, 255].flatMap((g) => [0, 51, 102, 153, 204, 255].map((b) => ({ r, g, b }))));

function hslToRgb(h: number, s: number, l: number): Rgb {
	const channel = (offset: number): number => {
		const k = (offset + h / 30) % 12;
		const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
		return 255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
	};
	return { r: channel(0), g: channel(8), b: channel(4) };
}

void test('contrast matches published WCAG values', () => {
	const cases: [string, string, number][] = [
		['#000000', '#ffffff', 21],
		['#ffffff', '#ffffff', 1],
		['#777777', '#ffffff', 4.48],
		['#767676', '#ffffff', 4.54],
		['#ff0000', '#ffffff', 4],
		['#0000ff', '#ffffff', 8.59],
	];
	for (const [a, b, expected] of cases) {
		assert.ok(Math.abs(contrast(hexToRgb(a), hexToRgb(b)) - expected) < 0.006, `${a} on ${b}`);
		assert.equal(contrast(hexToRgb(a), hexToRgb(b)), contrast(hexToRgb(b), hexToRgb(a)));
	}
});

void test('light from the table is as good as worked out', () => {
	const exact = (channel: number): number => (channel / 255 <= 0.04045 ? channel / 255 / 12.92 : ((channel / 255 + 0.055) / 1.055) ** 2.4);
	for (let channel = 0; channel <= 255; channel += 0.0371) assert.ok(Math.abs(linear(channel) - exact(channel)) < 1e-6, String(channel));
	assert.deepEqual([linear(0), linear(255), linear(-3), linear(300)], [0, 1, 0, 1]);
});

void test('hex colours survive the round trip', () => {
	for (const color of CUBE) assert.deepEqual(hexToRgb(rgbToHex(color)), color);
	assert.equal(rgbToHex({ r: 0.4, g: 9.6, b: 254.5 }), '#000aff');
});

void test('mix goes from the bottom colour to the top one', () => {
	const top = hexToRgb('#204060');
	assert.deepEqual(mix(top, WHITE, 1), top);
	assert.deepEqual(mix(top, WHITE, 0), WHITE);
	assert.deepEqual(mix(WHITE, BLACK, 0.2), { r: 51, g: 51, b: 51 });
});

void test('text on an accent always reaches 4.5', () => {
	for (const color of CUBE) assert.ok(contrast(readableOn(color), color) >= 4.5, rgbToHex(color));
});

void test('opacityFloor returns the lowest opacity that still reads', () => {
	const texts = ['#222222', '#dadada', '#6a6a6a', '#8f8f8f', '#7a4a10'].map(hexToRgb);
	const surfaces = ['#ffffff', '#1e1e1e', '#dfe6ee', '#808080'].map(hexToRgb);
	const backdropSets = [[BLACK, WHITE], [BLACK], [WHITE], ['#0b1026', '#2f7f86'].map(hexToRgb)];
	for (const text of texts) {
		for (const surface of surfaces) {
			for (const backdrops of backdropSets) {
				let previous = 0;
				for (const ratio of [1, 2, 3, 4.5, 7, 21]) {
					const label = `${rgbToHex(text)} on ${rgbToHex(surface)} at ${ratio}`;
					const floor = opacityFloor(text, surface, backdrops, ratio);
					const target = Math.min(ratio, contrast(text, surface));
					const worst = (percent: number): number =>
						Math.min(...backdrops.map((backdrop) => contrast(text, mix(surface, backdrop, percent / 100))));
					assert.ok(Number.isInteger(floor) && floor >= 0 && floor <= 100, label);
					for (let percent = floor; percent <= 100; percent += 1) assert.ok(worst(percent) >= target - 1e-6, `${label}, ${percent}%`);
					if (floor > 0) assert.ok(worst(floor - 1) < target, `${label} could be lower than ${floor}%`);
					assert.ok(floor >= previous, `${label} asks for less than a lower ratio`);
					previous = floor;
				}
			}
		}
	}
});

void test('a surface that never reads does not trap the search', () => {
	assert.equal(opacityFloor(WHITE, WHITE, [BLACK, WHITE], 7), 0);
	assert.equal(opacityFloor(BLACK, WHITE, [], 7), 0);
});

void test('rgbToHsl knows the primaries', () => {
	const cases: [string, number, number, number][] = [
		['#ff0000', 0, 100, 50],
		['#ffff00', 60, 100, 50],
		['#00ff00', 120, 100, 50],
		['#00ffff', 180, 100, 50],
		['#0000ff', 240, 100, 50],
		['#ff00ff', 300, 100, 50],
		['#000000', 0, 0, 0],
		['#ffffff', 0, 0, 100],
	];
	for (const [hex, h, s, l] of cases) assert.deepEqual(rgbToHsl(hexToRgb(hex)), { h, s, l }, hex);
});

void test('rgbToHsl can be turned back into the same colour', () => {
	for (const color of CUBE) {
		const { h, s, l } = rgbToHsl(color);
		assert.ok(h >= 0 && h < 360 && s >= 0 && s <= 100.0001, rgbToHex(color));
		assert.equal(rgbToHex(hslToRgb(h, s, l)), rgbToHex(color));
	}
});
