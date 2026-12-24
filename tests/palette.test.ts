import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inksFor, moodOf, takesLightText, type Mood } from '../src/pages/palette';
import { contrast, hexToRgb, mix, oklchToRgb, rgbToHex, rgbToOklch, type Rgb } from '../src/style/color';

/** What a page has behind it whose wallpaper is made of these colours, each on as many parts of a hundred as it says. */
function moodFrom(parts: readonly (readonly [string, number])[], veil: { tint: Rgb; strength: number } | null = null): Mood {
	const pixels = parts.flatMap(([color, count]) => Array.from({ length: count }, () => hexToRgb(color)));
	const data = Uint8ClampedArray.from(pixels.flatMap(({ r, g, b }) => [r, g, b, 255]));
	return moodOf({ data, width: pixels.length, height: 1 }, [{ x: 0, y: 0, width: pixels.length, height: 1 }], veil);
}

const degrees = (h: number): number => ((h * 180) / Math.PI + 360) % 360;
const apart = (a: number, b: number): number => Math.min(Math.abs(degrees(a) - degrees(b)), 360 - Math.abs(degrees(a) - degrees(b)));

void test('colours survive the way to OKLCH and back', () => {
	for (let r = 0; r < 256; r += 51) {
		for (let g = 0; g < 256; g += 51) {
			for (let b = 0; b < 256; b += 51) {
				const back = oklchToRgb(rgbToOklch({ r, g, b }));
				assert.ok(Math.abs(back.r - r) < 0.5 && Math.abs(back.g - g) < 0.5 && Math.abs(back.b - b) < 0.5, `${r} ${g} ${b}: ${JSON.stringify(back)}`);
			}
		}
	}
	assert.ok(Math.abs(rgbToOklch({ r: 255, g: 255, b: 255 }).l - 1) < 1e-3 && rgbToOklch({ r: 90, g: 90, b: 90 }).c < 1e-3);
});

void test('a colour that no screen has gives up chroma, not lightness or hue', () => {
	for (let degree = 0; degree < 360; degree += 15) {
		const wanted = { l: 0.88, c: 0.3, h: (degree * Math.PI) / 180 };
		const color = oklchToRgb(wanted);
		for (const channel of [color.r, color.g, color.b]) assert.ok(channel >= 0 && channel <= 255, rgbToHex(color));
		const got = rgbToOklch(color);
		assert.ok(Math.abs(got.l - 0.88) < 0.01 && got.c < 0.3 && got.c > 0.03 && apart(got.h, wanted.h) < 3, `${degree}: ${JSON.stringify(got)}`);
	}
});

void test('a bright wallpaper takes dark text and a dark one light text, whatever the theme', () => {
	const pale = moodFrom([['#ffffff', 40], ['#e8c4c0', 35], ['#3a8fd8', 15], ['#22303f', 10]]);
	const night = moodFrom([['#10163f', 80], ['#2a2150', 17], ['#ffe9a0', 3]]);
	// Light text on a blue sky would need a dark line around every letter.
	const sky = moodFrom([['#3f82d0', 45], ['#86bbeb', 30], ['#3c7a4a', 25]]);
	for (const darkTheme of [true, false]) {
		assert.equal(takesLightText(pale, darkTheme), false);
		assert.equal(takesLightText(sky, darkTheme), false);
		assert.equal(takesLightText(night, darkTheme), true);
	}
	// Where both read about as well, it stays with the theme.
	const even = moodFrom([['#3f82d0', 40], ['#9cc4e4', 20], ['#1d4d28', 40]]);
	assert.deepEqual([takesLightText(even, true), takesLightText(even, false)], [true, false]);
	assert.ok(Math.abs(moodFrom([['#777777', 100]]).brightness) < 0.1, 'about the grey on which black and white read alike');
});

void test('a tint counts as far as it covers the picture, and only for light or dark', () => {
	const night = [['#10163f', 80], ['#2a2150', 17], ['#ffe9a0', 3]] as const;
	const pale = [['#ffffff', 40], ['#e8c4c0', 35], ['#3a8fd8', 15], ['#22303f', 10]] as const;
	const [white, navy] = [hexToRgb('#ffffff'), hexToRgb('#101828')];
	for (const darkTheme of [true, false]) {
		assert.deepEqual([0.12, 0.8, 1].map((strength) => takesLightText(moodFrom(night, { tint: white, strength }), darkTheme)), [true, false, false]);
		assert.deepEqual([0.12, 0.8, 1].map((strength) => takesLightText(moodFrom(pale, { tint: navy, strength }), darkTheme)), [false, true, true]);
	}
	const [bare, veiled] = [moodFrom(pale), moodFrom(pale, { tint: navy, strength: 0.8 })];
	assert.deepEqual([veiled.overall, veiled.striking], [bare.overall, bare.striking]);
});

void test('the accent is the colour that catches the eye, not the one there is most of', () => {
	const blue = rgbToOklch(hexToRgb('#1d78d0')).h;
	const portrait = moodFrom([['#ffffff', 45], ['#ecd0c8', 35], ['#1d78d0', 20]]);
	assert.ok(apart(portrait.striking.h, blue) < 6, `${degrees(portrait.striking.h)}`);
	// A speck is not enough, and neither is a grey that leans to one side.
	const speck = moodFrom([['#808080', 995], ['#ff0000', 1]]);
	assert.equal(speck.striking.c, 0);
	assert.equal(moodFrom([['#7c8084', 100]]).striking.c, 0);
	// Hues next to each other count together, also around the end of the circle.
	const pinks = moodFrom([['#c83a88', 12], ['#c4486c', 12], ['#2a60c0', 22], ['#dddddd', 54]]);
	assert.ok(apart(pinks.striking.h, rgbToOklch(hexToRgb('#c44878')).h) < 8, `${degrees(pinks.striking.h)}`);
});

void test('text, accent and glass go together in every hue', () => {
	for (const dark of [true, false]) {
		for (let degree = 0; degree < 360; degree += 10) {
			for (const c of [0, 0.03, 0.08, 0.15, 0.25]) {
				const h = (degree * Math.PI) / 180;
				const inks = inksFor({ brightness: 0, overall: { h, c: c * 0.6 }, striking: { h, c } }, null, dark);
				const where = `${dark ? 'light' : 'dark'} text, ${degree} at ${c}`;
				assert.ok(contrast(inks.text, inks.paper) > 11, `${where}: ${contrast(inks.text, inks.paper).toFixed(1)}`);
				assert.ok(contrast(inks.accent, inks.paper) > 6, `${where}, accent: ${contrast(inks.accent, inks.paper).toFixed(1)}`);
				assert.equal(rgbToOklch(inks.text).l > rgbToOklch(inks.paper).l, dark);
				// Tables and cards that a note brings along have a surface of the glass with a little of the text in it.
				assert.ok(contrast(inks.text, mix(inks.text, inks.paper, 0.1)) > 8, `${where}, on a surface`);
				assert.ok(contrast(inks.accent, mix(inks.text, inks.paper, 0.1)) > 4.5, `${where}, accent on a surface`);
				// The accent for places where the usual one does not read stands out from them as the text does.
				assert.ok(contrast(inks.firm, inks.paper) > contrast(inks.text, inks.paper) * 0.8, `${where}, firm`);
				// It is still text, not a splash of colour, and the accent has more of the colour than the text.
				assert.ok(rgbToOklch(inks.text).c <= 0.045, where);
				// Close to black a screen has little colour, and close to white hardly any, so there the second accent can be no more than text.
				for (const [color, more] of c > 0.05 ? ([[inks.accent, 1.5], [inks.firm, dark ? 1 : 1.3]] as const) : []) {
					assert.ok(rgbToOklch(color).c > rgbToOklch(inks.text).c * more - 1e-3 && apart(rgbToOklch(color).h, h) < 6, `${where}: ${rgbToHex(color)}`);
				}
			}
		}
	}
});

void test('a grey wallpaper gives neutral colours, and a tint gives its own', () => {
	const grey = moodFrom([['#808080', 60], ['#c8c8c8', 40]]);
	const isGrey = ({ r, g, b }: Rgb): boolean => Math.max(r, g, b) - Math.min(r, g, b) < 1;
	for (const dark of [true, false]) {
		const { text, accent, paper } = inksFor(grey, null, dark);
		assert.ok([text, accent, paper].every(isGrey), JSON.stringify([text, accent, paper]));
		const green = hexToRgb('#2f9e6e');
		const tinted = inksFor(grey, green, dark);
		for (const color of [tinted.text, tinted.accent, tinted.firm]) assert.ok(apart(rgbToOklch(color).h, rgbToOklch(green).h) < 8, rgbToHex(color));
		// The shadow around the letters stays in the colour of the picture, or it would show as a line around each of them.
		assert.deepEqual(tinted.paper, paper);
	}
});

void test('a part of a window can ask for the brightness alone, and gets the very same one', () => {
	const veil = { tint: hexToRgb('#7a3cff'), strength: 0.4 };
	for (const parts of [[['#0b1030', 60], ['#f4f1e4', 5], ['#c2185b', 35]], [['#ffffff', 100]], [['#203040', 1]]] as const) {
		for (const tint of [null, veil]) {
			const pixels = parts.flatMap(([color, count]) => Array.from({ length: count }, () => hexToRgb(color)));
			const picture = { data: Uint8ClampedArray.from(pixels.flatMap(({ r, g, b }) => [r, g, b, 255])), width: pixels.length, height: 1 };
			const boxes = [{ x: 0, y: 0, width: pixels.length, height: 1 }];
			const [whole, bright] = [moodOf(picture, boxes, tint), moodOf(picture, boxes, tint, false)];
			assert.ok(Object.is(bright.brightness, whole.brightness), JSON.stringify(parts));
			// The hues are left out, as those of a grey picture.
			assert.deepEqual([bright.overall, bright.striking], [{ h: 0, c: 0 }, { h: 0, c: 0 }]);
		}
	}
});

void test('nothing behind the page is no reason to fail', () => {
	const none = moodOf({ data: new Uint8ClampedArray(4), width: 1, height: 1 }, []);
	assert.deepEqual(none, { brightness: 0, overall: { h: 0, c: 0 }, striking: { h: 0, c: 0 } });
	// Boxes that reach beyond the picture count only where they lie on it.
	const white = { data: new Uint8ClampedArray(400).fill(255), width: 10, height: 10 };
	assert.ok(moodOf(white, [{ x: -5, y: -5, width: 40, height: 40 }]).brightness > 1);
});
