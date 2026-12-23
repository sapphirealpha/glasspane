import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hexToRgb } from '../src/style/color';
import { extremesOf } from '../src/style/wallpaper';

function image(...runs: [count: number, color: string, alpha?: number][]): Uint8ClampedArray {
	return Uint8ClampedArray.from(
		runs.flatMap(([count, color, alpha = 255]) => {
			const { r, g, b } = hexToRgb(color);
			return Array.from({ length: count }, () => [r, g, b, alpha]).flat();
		}),
	);
}

void test('finds the darkest and the lightest colour in any order', () => {
	const expected = [hexToRgb('#101820'), hexToRgb('#f0e8d0')];
	assert.deepEqual(extremesOf(image([50, '#f0e8d0'], [50, '#808080'], [50, '#101820'])), expected);
	assert.deepEqual(extremesOf(image([50, '#101820'], [50, '#f0e8d0'])), expected);
});

void test('judges by perceived lightness, not by channel values', () => {
	assert.deepEqual(extremesOf(image([10, '#0000ff'], [10, '#00c000'])), [hexToRgb('#0000ff'), hexToRgb('#00c000')]);
});

void test('ignores a few sparkles but not a visible patch', () => {
	const gray = hexToRgb('#707070');
	assert.deepEqual(extremesOf(image([566, '#707070'], [5, '#ffffff'], [5, '#000000'])), [gray, gray]);
	assert.deepEqual(extremesOf(image([526, '#707070'], [50, '#ffffff'])), [gray, hexToRgb('#ffffff')]);
});

void test('skips transparent pixels', () => {
	assert.deepEqual(extremesOf(image([50, '#000000', 0], [50, '#ffffff', 127], [10, '#808080'])), [hexToRgb('#808080'), hexToRgb('#808080')]);
});

void test('has no answer for an image without visible pixels', () => {
	assert.deepEqual(extremesOf(image([20, '#ffffff', 0])), []);
	assert.deepEqual(extremesOf(new Uint8ClampedArray()), []);
	assert.deepEqual(extremesOf(Uint8ClampedArray.from([1, 2, 3])), []);
});

void test('works with a single pixel', () => {
	assert.deepEqual(extremesOf(image([1, '#336699'])), [hexToRgb('#336699'), hexToRgb('#336699')]);
});
