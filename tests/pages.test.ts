import assert from 'node:assert/strict';
import { test } from 'node:test';
import { behindText, capsuleInOwn, capsulesInOwn, capsuleVeil, capsuleVeils, coloursBehind, dressPage, haloCover, lightBehindText, readableTint, reliefFor, underText, veilFor, withMargin, type BakeResult, type Behind, type GlassFinish, type OnVeil, type PageVeil, type Veil, type VeilNeeds } from '../src/pages/bake';
import { ADAPTED_CLASS, CROSSED_CLASS, DEEP_CLASS, FIRM_CLASS, HALO_COVER as HALO, LIGHT_TEXT_CLASS, OWN_ACCENT_CLASS, OWN_TEXT_CLASS, drawnClasses, drawnColors, finishOf, moodSubject, recalled, sidesSubject } from '../src/pages/glass-pane';
import { accentChroma, moodOf, type Mood } from '../src/pages/palette';
import { followRename, ruleFor, ruleForAll, saysNothingNew, sharedRule } from '../src/pages/page-rules';
import { PAGE_STYLES, PAGE_STYLE_IDS, styleOf } from '../src/pages/page-styles';
import { LIMITS, MAX_PAGE_RULES, defaultPageGlass, type PageGlass, type PageRule, type PageRuleKind, type Range } from '../src/settings/model';
import { sanitizeData, sanitizePageGlass } from '../src/settings/sanitize';
import { contrast, hexToRgb, luminance, mix, rgbToHex, rgbToOklch, type Rgb } from '../src/style/color';
import { USUAL_THEME } from './support/environment';

const rule = (kind: PageRuleKind, path: string, glass: Partial<PageGlass> = {}): PageRule => ({
	id: `${kind}-${path.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
	kind,
	path,
	glass: { ...defaultPageGlass(), ...glass },
});

void test('a note rule applies to that note only', () => {
	const rules = [rule('note', 'home.md')];
	assert.equal(ruleFor(rules, 'home.md'), rules[0]);
	for (const path of ['Home.md', 'home.md.md', 'area/home.md', 'home']) assert.equal(ruleFor(rules, path), null, path);
});

void test('the note wins over its folder, and the closest folder over the ones around it', () => {
	const [outer, inner, note] = [rule('folder', 'a'), rule('folder', 'a/b'), rule('note', 'a/b/c.md')];
	const rules = [note, outer, inner];
	assert.equal(ruleFor(rules, 'a/b/c.md'), note);
	assert.equal(ruleFor(rules, 'a/b/d.md'), inner);
	assert.equal(ruleFor(rules, 'a/b/x/y.md'), inner);
	assert.equal(ruleFor(rules, 'a/e.md'), outer);
	assert.equal(ruleFor(rules, 'ab/e.md'), null);
	assert.equal(ruleFor([inner, outer].reverse(), 'a/b/d.md'), inner);
});

void test('the glass of all notes is for those that nothing else is about, wherever its rule stands', () => {
	const [all, folder, note] = [rule('vault', '', { image: 'pics/sky.jpg' }), rule('folder', 'a'), rule('note', 'home.md')];
	for (const rules of [[all, folder, note], [note, folder, all]]) {
		assert.equal(ruleFor(rules, 'home.md'), note);
		assert.equal(ruleFor(rules, 'a/b.md'), folder);
		for (const path of ['new.md', 'ab/home.md', '']) assert.equal(ruleFor(rules, path), all, path);
		assert.equal(ruleForAll(rules), all);
		// It lies nowhere, so it moves with nothing but its wallpaper.
		assert.equal(followRename(rules, 'home.md', 'a/home.md').find(({ kind }) => kind === 'vault'), all);
		assert.deepEqual(followRename(rules, 'pics', 'media/pics').find(({ kind }) => kind === 'vault'), { ...all, glass: { ...all.glass, image: 'media/pics/sky.jpg' } });
	}
	// A note in that folder keeps its own, in whatever order they are.
	const inside = rule('note', 'a/b.md');
	for (const rules of [[folder, inside, all], [all, folder, inside], [inside, folder, all], [folder, all, inside]]) assert.equal(ruleFor(rules, 'a/b.md'), inside);
	assert.equal(ruleForAll([folder, note]), null);
	assert.equal(ruleFor([folder, note], 'new.md'), null);
});

void test('a rule is only worth keeping when the page would look different without it', () => {
	const [all, folder, inner] = [rule('vault', '', { blur: 1 }), rule('folder', 'a', { blur: 2 }), rule('folder', 'a/b', { blur: 3 })];
	const copy = (kind: 'note' | 'folder', path: string, blur: number): ReturnType<typeof rule> => ({ ...rule(kind, path, { blur }), id: 'copy' });
	for (const [own, shared] of [
		[copy('note', 'home.md', 1), all],
		[copy('note', 'a/c.md', 2), folder],
		[copy('note', 'a/b/c.md', 3), inner],
		[copy('folder', 'a/b/c', 3), inner],
		[copy('folder', 'x', 1), all],
	] as const) {
		const rules = [own, all, folder, inner];
		assert.equal(sharedRule(rules, own), shared, own.path);
		assert.equal(saysNothingNew(rules, own), true, own.path);
		assert.equal(saysNothingNew(rules, { ...own, glass: { ...own.glass, blur: 9 } }), false, own.path);
		// Where there is nothing to share, everything is new.
		assert.equal(saysNothingNew([own], own), false, own.path);
	}
	// The folder itself shares what lies around it, not its own glass. And nothing lies around the glass of all notes.
	assert.equal(sharedRule([all, folder, inner], inner), folder);
	assert.equal(sharedRule([all, folder, inner], all), null);
	assert.equal(saysNothingNew([all, folder, inner], all), false);
});

void test('a file can name one glass for all notes, whatever else it says about that', () => {
	const read = (...pages: unknown[]): unknown[] => sanitizeData({ pages }).pages.map(({ id, kind, path }) => [id, kind, path]);
	const all = { ...rule('vault', ''), id: 'all' };
	assert.deepEqual(read(rule('note', 'home.md'), all, { ...all, id: 'second' }), [['note-home-md', 'note', 'home.md'], ['all', 'vault', '']]);
	for (const path of ['somewhere/else', '../up', 7, undefined]) assert.deepEqual(read({ ...all, path }), [['all', 'vault', '']], String(path));
	// A kind that this version does not know is not taken for all notes.
	assert.deepEqual(read({ ...all, kind: 'tag' }), []);
});

void test('rules follow notes, folders and wallpapers that move', () => {
	const rules = [rule('note', 'a/home.md', { image: 'a/pics/x.png' }), rule('folder', 'a'), rule('folder', 'ab'), rule('note', 'other.md')];
	const moved = followRename(rules, 'a', 'z/a');
	assert.deepEqual(moved.map(({ path }) => path), ['z/a/home.md', 'z/a', 'ab', 'other.md']);
	assert.equal(moved[0]?.glass.image, 'z/a/pics/x.png');
	assert.equal(moved[2], rules[2]);
	// The app reports the files inside a renamed folder as well.
	assert.equal(followRename(moved, 'a/home.md', 'z/a/home.md'), moved);
	assert.equal(followRename(rules, 'unrelated.md', 'x.md'), rules);
});

void test('a note that takes the place of another keeps its own glass', () => {
	const rules = [rule('note', 'old.md', { blur: 1 }), rule('note', 'new.md', { blur: 2 })];
	assert.deepEqual(followRename(rules, 'new.md', 'old.md').map(({ path, glass }) => [path, glass.blur]), [['old.md', 2]]);
});

void test('page settings from a file are checked like everything else', () => {
	const glass = sanitizePageGlass({ source: 'video', scene: 'nope', image: '../../secret.png', fit: 'stretch', zoom: '200', focusX: null, focusY: Number.NaN, fill: 'url(x)', fillColor: 'red', blur: 1e9, opacity: -5, tint: 'red', textColor: 'white', accentColor: 'rgb(0 0 0)', refraction: '50', highlight: null, shadow: [1], depth: 'deep', textShadow: 'yes', radius: Infinity, margin: Number.NaN, capsules: 'yes', cards: 1, extra: true });
	assert.deepEqual(glass, { ...defaultPageGlass(), blur: 60, opacity: 0 });
	assert.deepEqual([sanitizePageGlass({ textColor: '#FFE' }).textColor, sanitizePageGlass({ accentColor: '#7A1F3D' }).accentColor], ['#ffffee', '#7a1f3d']);
	const { pages } = sanitizeData({
		pages: [
			rule('note', 'home.md', { scene: 'orbs' }),
			{ ...rule('note', 'home.md'), id: 'twin' },
			{ ...rule('folder', 'home.md'), id: 'folder' },
			{ ...rule('note', 'x.md'), id: 'folder' },
			{ ...rule('note', '../up.md') },
			{ ...rule('note', 'y.md'), id: 'No Spaces' },
			null,
			'text',
		],
	});
	assert.deepEqual(pages.map(({ id, kind, path }) => [id, kind, path]), [['note-home-md', 'note', 'home.md'], ['folder', 'folder', 'home.md']]);
	assert.equal(pages[0]?.glass.scene, 'orbs');
	assert.deepEqual(sanitizeData({ pages: { 0: rule('note', 'a.md') } }).pages, []);
	const many = Array.from({ length: MAX_PAGE_RULES + 5 }, (_, index) => rule('note', `${index}.md`));
	assert.equal(sanitizeData({ pages: many }).pages.length, MAX_PAGE_RULES);
	const saved = sanitizeData({ pages });
	assert.deepEqual(sanitizeData(JSON.parse(JSON.stringify(saved))), saved);
});

void test('styles are clean, different, and recognised again', () => {
	assert.equal(styleOf(defaultPageGlass()), 'crystal');
	for (const id of PAGE_STYLE_IDS) {
		const glass = { ...defaultPageGlass(), ...PAGE_STYLES[id] };
		assert.deepEqual(sanitizePageGlass(glass), glass, id);
		assert.equal(styleOf(glass), id);
		assert.equal(styleOf({ ...glass, blur: glass.blur + 1 }), null);
		assert.equal(styleOf({ ...glass, margin: 0, scene: 'orbs' }), id, 'layout and wallpaper do not count');
	}
});

void test('a tint gives way until text can be read on it', () => {
	const text = hexToRgb('#dadada');
	const background = hexToRgb('#1e1e1e');
	const navy = hexToRgb('#101a44');
	assert.deepEqual(readableTint(navy, { text, background, ratio: 4.5 }), navy);
	for (const tint of ['#ffffff', '#dadada', '#ffcc00']) {
		const color = readableTint(hexToRgb(tint), { text, background, ratio: 4.5 });
		assert.ok(contrast(text, color) >= 4.5, tint);
	}
	assert.deepEqual(readableTint(hexToRgb('#ffffff'), { text, background, ratio: 0 }), hexToRgb('#ffffff'));
});

void test('every number of a page is held to its limits', () => {
	const ranges: Partial<Record<keyof PageGlass, Range>> = {
		blur: LIMITS.blur,
		opacity: LIMITS.opacity,
		refraction: LIMITS.refraction,
		highlight: LIMITS.highlight,
		shadow: LIMITS.shadow,
		depth: LIMITS.depth,
		margin: LIMITS.pageMargin,
		radius: LIMITS.pageRadius,
		zoom: LIMITS.zoom,
		focusX: LIMITS.focus,
		focusY: LIMITS.focus,
	};
	const numbers = Object.entries(defaultPageGlass()).filter(([, value]) => typeof value === 'number');
	assert.deepEqual(numbers.map(([key]) => key).sort(), Object.keys(ranges).sort());
	for (const [key, { min, max }] of Object.entries(ranges)) {
		const read = (value: number): unknown => sanitizePageGlass({ [key]: value })[key as keyof PageGlass];
		assert.deepEqual([min - 1, min, max, max + 1].map(read), [min, min, max, max], key);
	}
});

void test('unusual names of notes survive saving, unsafe ones do not', () => {
	const kept = [' Home.md', 'Meeting: plan.md', 're: hi/a.md', '桌面/首頁 (1).md', "it's 100%#a&b.md", 'a\\b.md'];
	const dropped = ['', '/a.md', 'a//b.md', '../a.md', 'a/./b.md', 'a\nb.md', 'x'.repeat(501), 7, null];
	const read = (path: unknown): string | undefined => sanitizeData({ pages: [{ id: 'a', kind: 'note', path, glass: {} }] }).pages[0]?.path;
	for (const path of kept) assert.equal(read(path), path);
	for (const path of dropped) assert.equal(read(path), undefined, String(path));
});

/** A picture made of `[r, g, b]` pixels. */
function pictureOf(width: number, height: number, colorAt: (x: number, y: number) => Rgb): Pick<ImageData, 'data' | 'width' | 'height'> {
	const pixels = Array.from({ length: width * height }, (_, index) => colorAt(index % width, Math.floor(index / width)));
	return { data: Uint8ClampedArray.from(pixels.flatMap(({ r, g, b }) => [r, g, b, 255])), width, height };
}

/** What a panel has behind it that lies on a strip of these colours, with one more pixel beside the panel that must not count. */
function strip(colors: readonly string[], beside = '#ff00ff'): Behind {
	const picture = pictureOf(colors.length + 1, 1, (x) => hexToRgb(colors[x] ?? beside));
	return coloursBehind(picture, [{ x: 0, y: 0, width: colors.length, height: 1 }], 1);
}

const NIGHT = hexToRgb('#10163f');
const WHITE = hexToRgb('#ffffff');
/** Nothing was made lighter or darker. */
const AS_CHOSEN = { text: false, accent: false };

void test('a bright line counts in full wherever it lies, and a single star does not', () => {
	const [width, height] = [24, 16];
	const whole = { x: 0, y: 0, width, height };
	const brightest = (lit: (x: number, y: number) => boolean, cell: number): number =>
		Math.max(...coloursBehind(pictureOf(width, height, (x, y) => (lit(x, y) ? WHITE : NIGHT)), [whole], cell).colors.map(({ r }) => r));
	for (const cell of [1, 2, 3, 4]) {
		for (let place = 0; place + cell <= height; place++) {
			assert.equal(brightest((x) => x >= place && x < place + cell, cell), 255, `upright, ${cell} wide, at ${place}`);
			assert.equal(brightest((_, y) => y >= place && y < place + cell, cell), 255, `lying, ${cell} wide, at ${place}`);
		}
	}
	// A line of half that width comes out half as bright, a star of one pixel a quarter.
	assert.ok(brightest((x) => x === 7, 2) < 144);
	assert.ok(brightest((x, y) => x === 7 && y === 5, 2) < 80);
});

void test('a square of a broken width counts its last row and column by the part that it covers', () => {
	// By the plain definition, place for place: the running sums must come to the same.
	const [width, height] = [9, 7];
	const picture = pictureOf(width, height, (x, y) => ({ r: (x * 89 + y * 151) % 256, g: (x * 211 + y * 37) % 256, b: (x * 61 + y * 173) % 256 }));
	const steps = (cell: number, box: { x: number; y: number; width: number; height: number }): Set<string> => {
		const span = Math.ceil(cell);
		// The first of them is the one that is covered in part.
		const weight = (index: number): number => (index === 0 ? cell - (span - 1) : 1);
		const found = new Set<string>();
		for (let top = box.y; top + span <= box.y + box.height; top++) {
			for (let left = box.x; left + span <= box.x + box.width; left++) {
				const sums = [0, 0, 0];
				for (let row = 0; row < span; row++) {
					for (let column = 0; column < span; column++) {
						const at = ((top + row) * width + left + column) * 4;
						for (const channel of [0, 1, 2]) sums[channel] = (sums[channel] ?? 0) + weight(row) * weight(column) * (picture.data[at + channel] ?? 0);
					}
				}
				found.add(sums.map((sum) => Math.floor(Math.round(sum / cell ** 2) / 8) * 8).join(' '));
			}
		}
		return found;
	};
	for (const cell of [1, 1.25, 1.5, 2, 2.5, 3.5, 4]) {
		for (const box of [{ x: 0, y: 0, width, height }, { x: 2, y: 1, width: 5, height: 5 }]) {
			const { colors } = coloursBehind(picture, [box], cell);
			const darker = colors.filter((_, index) => index % 2 === 0).map(({ r, g, b }) => `${r} ${g} ${b}`);
			assert.deepEqual(new Set(darker), steps(cell, box), `${cell}`);
		}
	}
	// Less than a pixel is a pixel.
	assert.deepEqual(coloursBehind(picture, [{ x: 0, y: 0, width, height }], 0.4), coloursBehind(picture, [{ x: 0, y: 0, width, height }], 1));
});

void test('only what lies behind the panels counts, and a panel beside the picture is judged by its nearest edge', () => {
	const picture = pictureOf(20, 10, (x) => (x < 10 ? NIGHT : WHITE));
	const reds = (boxes: Parameters<typeof coloursBehind>[1]): number[] => coloursBehind(picture, boxes, 2).colors.map(({ r }) => r);
	const [left, right] = [{ x: 1.4, y: 1.2, width: 8.6, height: 7 }, { x: 10, y: 0, width: 10, height: 10 }];
	assert.deepEqual(reds([left]), [16, 23]);
	assert.deepEqual(reds([right]), [248, 255]);
	assert.deepEqual(reds([left, right]), [16, 23, 248, 255]);
	assert.deepEqual(reds([{ x: 400, y: 3, width: 30, height: 12 }]), [248, 255]);
	assert.deepEqual(reds([{ x: -90, y: -90, width: 30, height: 12 }]), [16, 23]);
	// Thinner than the square, and thinner than a pixel.
	assert.deepEqual(reds([{ x: 12, y: 4, width: 0.2, height: 0.2 }]), [248, 255]);
	assert.deepEqual(coloursBehind(picture, [], 2), { colors: [], shares: [], average: { r: 0, g: 0, b: 0 } });
	// How much of the picture each colour has.
	assert.deepEqual(coloursBehind(picture, [{ x: 5, y: 0, width: 20, height: 10 }], 1).shares, [1 / 3, 2 / 3]);
	const { average } = coloursBehind(picture, [{ x: 0, y: 0, width: 20, height: 10 }], 1);
	assert.deepEqual([average.r, average.g, average.b].map(Math.round), [(16 + 255) / 2, (22 + 255) / 2, (63 + 255) / 2].map(Math.round));
});

void test('every colour of the picture lies between the two ends that stand for it', () => {
	const random = Array.from({ length: 300 }, (_, index) => ({ r: (index * 89) % 256, g: (index * 151) % 256, b: (index * 211) % 256 }));
	const { colors } = coloursBehind(pictureOf(300, 1, (x) => random[x] ?? NIGHT), [{ x: 0, y: 0, width: 300, height: 1 }], 1);
	for (const { r, g, b } of random) {
		const held = colors.some((low, index) => {
			const high = colors[index + 1];
			return index % 2 === 0 && high !== undefined && low.r <= r && r <= high.r && low.g <= g && g <= high.g && low.b <= b && b <= high.b;
		});
		assert.ok(held, `${r} ${g} ${b}`);
	}
	// Each step is there once, however many pixels fall into it.
	assert.equal(strip(['#101010', '#111111', '#171717', '#181818']).colors.length, 4);
});

void test('the veil is strong enough for the worst spot behind the glass, however small', () => {
	const night = Array.from({ length: 1000 }, () => '#141b4d');
	for (const dark of [true, false]) {
		const { text, background } = USUAL_THEME[dark ? 'dark' : 'light'];
		for (const tint of [null, hexToRgb('#3a1d55'), hexToRgb('#ffcc00')]) {
			for (const ratio of [3, 4.5, 7]) {
				for (const spot of ['#fff0cc', '#000000', '#808080']) {
					const { color, strength } = veilFor(strip([...night, spot]), { dark, text, background, ratio, tint, veil: 0.1, halo: null, marks: 0, lift: 0, dim: 0 });
					assert.ok(strength >= 0.1 && strength <= 1);
					for (const behind of [spot, '#141b4d']) {
						const reached = contrast(text, mix(color, hexToRgb(behind), strength));
						assert.ok(reached >= ratio - 0.05, `${dark ? 'dark' : 'light'} ${behind} at ${ratio}: ${reached.toFixed(2)}`);
					}
				}
			}
		}
	}
});

void test('the veil stays as chosen where nothing needs protecting', () => {
	const { text, background } = USUAL_THEME.dark;
	const base = { dark: true, text, background, tint: null, veil: 0.2, halo: null, marks: 0, lift: 0, dim: 0 };
	assert.equal(veilFor(strip(['#101010', '#181818']), { ...base, ratio: 4.5 }).strength, 0.2);
	assert.equal(veilFor(strip(['#ffffff', '#ffffff']), { ...base, ratio: 0 }).strength, 0.2);
});

/** What text with its shadow reaches in front of a colour of the wallpaper, and what a mark on its plate reaches there. */
function reachedOn(picture: Rgb, veil: Veil, needs: VeilNeeds, ink = needs.text): { text: number; mark: number } {
	const { lift, dim } = needs;
	const shade = 'natural' in veil ? (veil as PageVeil).natural : veil.color;
	const bare = behindText(picture, veil.color, veil.strength, { lift, dim, cover: 0, shade }, veil.relief);
	return {
		text: contrast(ink, behindText(picture, veil.color, veil.strength, { lift, dim, cover: haloCover(needs.halo?.text, veil.halo), shade }, veil.relief)),
		mark: contrast(ink, mix(shade, bare, veil.plate)),
	};
}

void test('text with a shadow keeps the veil that was chosen, and the wallpaper stays as it is', () => {
	const night = Array.from({ length: 1000 }, () => '#141b4d');
	for (const dark of [true, false]) {
		const { text, background } = USUAL_THEME[dark ? 'dark' : 'light'];
		// The contrast for text, and the lower one for icons and checkboxes, as the three levels of the guard pair them.
		for (const [ratio, marks] of [[3, 2], [4.5, 3], [7, 4.5]] as const) {
			const needs = { dark, text, background, ratio, marks, tint: null, veil: 0.12, halo: HALO, lift: dark ? 0.08 : 0, dim: dark ? 0 : 0.1 };
			const plain = veilFor(strip([...night, '#ffffff', '#000000']), { ...needs, halo: null });
			const shadowed = veilFor(strip([...night, '#ffffff', '#000000']), needs);
			assert.ok(plain.strength > 0.5, 'without a shadow the veil has to do it all');
			assert.deepEqual([plain.halo, plain.plate], [0, 0]);
			// Up to the usual level the shadow alone carries the text, even on white and on black.
			if (ratio <= 4.5) assert.equal(shadowed.strength, 0.12);
			assert.ok(shadowed.strength < plain.strength / 2);
			// Every colour a wallpaper can hold, as it is: nothing is toned down to get there.
			const steps = [0, 32, 64, 96, 128, 160, 192, 224, 255];
			for (const r of steps) {
				for (const g of steps) {
					for (const b of steps) {
						const where = `${dark ? 'dark' : 'light'} rgb(${r} ${g} ${b}) at ${ratio}`;
						const reached = reachedOn({ r, g, b }, shadowed, needs);
						assert.ok(reached.text >= ratio - 0.05, `${where}: ${reached.text.toFixed(2)}`);
						// An icon has no shadow to stand on, so it gets a plate.
						assert.ok(reached.mark >= marks - 0.05, `${where}, icons: ${reached.mark.toFixed(2)}`);
					}
				}
			}
		}
	}
});

void test('the shadow of the text is only as strong as the wallpaper calls for', () => {
	const { text, background } = USUAL_THEME.dark;
	const needs = { dark: true, text, background, ratio: 4.5, marks: 3, tint: null, veil: 0.12, halo: HALO, lift: 0.05, dim: 0 };
	const calm = veilFor(strip(['#101010', '#181818', '#20264a']), needs);
	const medium = veilFor(strip(['#101010', '#808080']), needs);
	const bright = veilFor(strip(['#101010', '#ffffff']), needs);
	assert.deepEqual([calm.strength, medium.strength, bright.strength], [0.12, 0.12, 0.12]);
	assert.ok(calm.halo > 0 && calm.halo < medium.halo && medium.halo < bright.halo && bright.halo <= 1, `${calm.halo} ${medium.halo} ${bright.halo}`);
	// A heading never needs more shadow than the text below it, and less where there is contrast to spare.
	for (const veil of [calm, medium, bright]) assert.ok(veil.large > 0 && veil.large <= Math.min(1, veil.halo), `${veil.large} ${veil.halo}`);
	assert.ok(bright.large < bright.halo);
	const [lift, dim] = [needs.lift, needs.dim];
	const behindHeading = behindText(hexToRgb('#ffffff'), bright.color, bright.strength, { lift, dim, cover: haloCover(HALO.heading, bright.large), shade: bright.natural }, bright.relief);
	assert.ok(contrast(text, behindHeading) >= 3);
	// A dark wallpaper under light text needs no plates either.
	assert.equal(calm.plate, 0);
	assert.ok(bright.plate > medium.plate);
	// With the guard off the shadow is simply there, as the page asked for it.
	const { color, natural, ...unguarded } = veilFor(strip(['#ffffff']), { ...needs, ratio: 0 });
	assert.deepEqual(unguarded, { strength: 0.12, halo: 1, large: 1, plate: 0, relief: 1, heading: text, link: text, accentShade: natural, linkHalo: 1, legible: { text: true, accent: true } });
	assert.deepEqual(color, natural);
	assert.equal(veilFor(strip(['#ffffff']), { ...needs, ratio: 0, halo: null }).halo, 0);
});

void test('where even the full shadow is not enough, the veil makes up for it', () => {
	// Dim text, as some themes have it: a wallpaper has to be all but black behind it.
	const [text, background] = [hexToRgb('#909090'), hexToRgb('#000000')];
	const needs = { dark: true, text, background, ratio: 6, marks: 4, tint: null, veil: 0, halo: HALO, lift: 0, dim: 0 };
	const veil = veilFor(strip(['#ffffff']), needs);
	// Both sets of layers at full strength.
	assert.equal(veil.halo, 2);
	assert.ok(veil.strength > 0.3 && veil.strength < 0.8, String(veil.strength));
	assert.ok(reachedOn(hexToRgb('#ffffff'), veil, needs).text >= 6);
	// One percent less would not do.
	assert.ok(reachedOn(hexToRgb('#ffffff'), { ...veil, strength: veil.strength - 0.01 }, needs).text < 6);
	// A lower target is within reach of the second set of layers, and then the veil stays as it was.
	const easier = veilFor(strip(['#ffffff']), { ...needs, ratio: 4.5, marks: 3 });
	assert.ok(easier.halo > 1 && easier.halo < 2 && easier.strength === 0, `${easier.halo} ${easier.strength}`);
});

void test('a veil that reads as chosen is not raised, even where contrast dips on the way to a coloured one', () => {
	// Dark text over green, under a magenta veil: half way between the two lies a colour darker than either.
	const { text, background } = USUAL_THEME.light;
	for (const halo of [null, HALO]) {
		const needs = { dark: false, text, background, ratio: 4.5, marks: 3, tint: hexToRgb('#ff00ff'), veil: 0.12, halo, lift: 0, dim: 0 };
		const veil = veilFor(strip(['#00ff00', '#a8c96a']), needs);
		assert.equal(veil.strength, 0.12);
		assert.ok(reachedOn(hexToRgb('#00ff00'), veil, needs).text >= 4.5);
		assert.ok(reachedOn(hexToRgb('#00ff00'), { ...veil, strength: 0.6 }, needs).text < 4.5, 'the dip is what makes this a test');
	}
});

void test('the relief of the glass gives way where a tint has no contrast to spare', () => {
	const { text, background } = USUAL_THEME.dark;
	const needs = { dark: true, text, background, ratio: 7, marks: 4.5, tint: hexToRgb('#3a3a3a'), veil: 0, halo: { text: [0.01, 0.02], heading: [0.01, 0.02] } as const, lift: 0.07, dim: 0 };
	const veil = veilFor(strip(['#ffffff']), needs);
	assert.ok(veil.relief < 1);
	assert.ok(reachedOn(hexToRgb('#ffffff'), veil, needs).text >= Math.min(7, contrast(text, veil.color)) - 0.05);
});

void test('the relief of the glass stays whole where the theme has contrast to spare', () => {
	for (const dark of [true, false]) {
		const { text, background } = USUAL_THEME[dark ? 'dark' : 'light'];
		const { relief } = veilFor(strip(['#141b4d', '#fff0cc']), { dark, text, background, ratio: 4.5, marks: 3, tint: null, veil: 0.12, halo: HALO, lift: dark ? 0.1 : 0, dim: dark ? 0 : 0.15 });
		assert.equal(relief, 1);
	}
});

void test('a capsule shows the ink that suits what lies behind it, and stays clear that way', () => {
	for (const dark of [true, false]) {
		const { text, background } = USUAL_THEME[dark ? 'dark' : 'light'];
		for (const [ratio, marks] of [[3, 2], [4.5, 3], [7, 4.5]] as const) {
			const needs = { dark, text, background, ratio, marks, tint: null, veil: 0.12, halo: HALO, lift: dark ? 0.08 : 0, dim: dark ? 0 : 0.1 };
			const page = veilFor(strip(['#141b4d', '#f4f4f4', '#4a90d9']), needs);
			const [suited, unsuited] = dark ? ['#0a0d20', '#f4f4f4'] : ['#f4f4f4', '#0a0d20'];
			const kept = capsuleVeil(strip([suited, suited]), needs, page);
			assert.deepEqual([kept.turned, kept.strength, kept.color], [false, 0.12, page.color]);
			const turned = capsuleVeil(strip([unsuited, unsuited]), needs, page);
			assert.deepEqual([turned.turned, turned.strength], [true, 0.12]);
			assert.deepEqual([kept.ink, turned.ink], [text, background]);
			// The veil of a turned capsule comes from the other end of the scale, like its ink.
			assert.equal(luminance(turned.color) > luminance(page.color), dark);
			// Icons have no shadow, and the title has all of it.
			for (const [capsule, ink, picture] of [[kept, text, suited], [turned, background, unsuited]] as const) {
				const lone = contrast(ink, mix(capsule.color, hexToRgb(picture), capsule.strength));
				assert.ok(lone >= marks - 0.05, `${dark ? 'dark' : 'light'} ${picture} at ${ratio}, icons: ${lone.toFixed(2)}`);
				// The title has the shadow that the capsule asked for, which is often none at all, and no more than it needs.
				const titled = (halo: number): number => contrast(ink, mix(capsule.color, mix(capsule.color, hexToRgb(picture), capsule.strength), haloCover(HALO.text, halo)));
				assert.ok(titled(capsule.halo) >= ratio - 0.05, `${dark ? 'dark' : 'light'} ${picture} at ${ratio}, title: ${titled(capsule.halo).toFixed(2)}`);
				assert.ok(capsule.halo >= 0 && capsule.halo <= 1);
				if (capsule.halo > 0) assert.ok(titled(capsule.halo - 0.05) < ratio + 0.2, 'no more shadow than the title needs');
			}
		}
	}
});

void test('a capsule over both ends of the scale gets as much veil as its icons need, and no ink is turned for a small gain', () => {
	const { text, background } = USUAL_THEME.dark;
	const needs = { dark: true, text, background, ratio: 4.5, marks: 3, tint: null, veil: 0.12, halo: HALO, lift: 0, dim: 0 };
	const page = veilFor(strip(['#141b4d', '#f4f4f4']), needs);
	const mixed = capsuleVeil(strip(['#ffffff', '#101010']), needs, page);
	assert.ok(mixed.strength > 0.12 && mixed.strength < 1);
	const ink = mixed.turned ? background : text;
	for (const picture of ['#ffffff', '#101010']) assert.ok(contrast(ink, mix(mixed.color, hexToRgb(picture), mixed.strength)) >= 2.95, picture);
	// A little brighter than the theme's ink likes: more veil is the smaller change.
	const slight = capsuleVeil(strip(['#5a5a5a', '#606060']), { ...needs, ratio: 3, marks: 2 }, page);
	assert.equal(slight.turned, false);
	assert.ok(slight.strength >= 0.12 && slight.strength < 0.3, String(slight.strength));
	// The other ink would save a tenth here, which is not enough either.
	const relaxed = { ...needs, ratio: 3, marks: 2 };
	const middling = capsuleVeil(strip(['#4a90d9', '#86c2f0']), relaxed, veilFor(strip(['#141b4d', '#f4f4f4']), relaxed));
	assert.equal(middling.turned, false);
	assert.ok(middling.strength > 0.18 && middling.strength < 0.27, String(middling.strength));
	// Where a tint leaves a title little contrast, its veil has to carry the title as well, not only the icons.
	const greyed = { ...needs, tint: hexToRgb('#808080') };
	const titled = capsuleVeil(strip(['#f4f4f4', '#101010']), greyed, veilFor(strip(['#141b4d', '#f4f4f4']), greyed));
	const titleInk = titled.turned ? background : text;
	for (const picture of ['#f4f4f4', '#101010']) {
		const reached = contrast(titleInk, behindText(hexToRgb(picture), titled.color, titled.strength, { lift: 0, dim: 0, cover: haloCover(HALO.text, titled.halo), shade: titled.natural }));
		assert.ok(reached >= Math.min(4.5, contrast(titleInk, titled.color)) - 0.05, `${picture}: ${reached.toFixed(2)}`);
	}
	// With the guard off nothing is judged, so nothing turns.
	assert.deepEqual(capsuleVeil(strip(['#ffffff']), { ...needs, ratio: 0 }, page), { color: page.color, strength: 0.12, halo: 1, large: 1, plate: 0, relief: page.relief, turned: false, ink: text, natural: page.natural });
});

void test('the relief counts against text only where it costs contrast, and in step with what is left of it', () => {
	const look = { depth: 0.75, shadow: 0.65, highlight: 0.9 };
	const dark = reliefFor({ ...look, dark: true });
	const light = reliefFor({ ...look, dark: false });
	// A white reflection would not show on light glass.
	assert.ok(dark.sheen > 0 && dark.shade > 0 && dark.glow > 0);
	assert.ok(light.sheen === 0 && light.shade > 0 && light.glow > 0);
	// Light text loses to what is white, dark text to what is black.
	const [underLight, underDark] = [underText(dark, { ...look, dark: true }), underText(light, { ...look, dark: false })];
	assert.ok(underLight.lift > 0 && underLight.lift < 0.2 && underLight.dim === 0, JSON.stringify(underLight));
	assert.ok(underDark.dim > 0 && underDark.dim < 0.2 && underDark.lift === 0, JSON.stringify(underDark));
	// The reflection and the light at the far edge lie apart, so text has the larger of the two behind it, not their sum.
	// With these values that is the reflection, and what of the far light reaches text is less than it.
	assert.ok(Math.abs(underLight.lift - dark.sheen) < 1e-12, `${underLight.lift} ${dark.sheen}`);
	const half = reliefFor({ ...look, dark: true }, 0.5);
	for (const part of ['shade', 'glow', 'sheen'] as const) assert.ok(Math.abs(half[part] - dark[part] / 2) < 1e-12, part);
	assert.deepEqual(reliefFor({ ...look, depth: 0, dark: true }), { shade: 0, glow: 0, sheen: 0 });
});

void test('a colour between the darkest and the lightest is held to the same contrast', () => {
	// Under a magenta veil a pink reads worse than either end of this wallpaper does.
	const { text, background } = USUAL_THEME.dark;
	const needs = { dark: true, text, background, ratio: 4.5, marks: 3, tint: hexToRgb('#ca0d7b'), veil: 0.12, halo: HALO, lift: 0, dim: 0 };
	const wallpaper = ['#23473d', '#f36b9f', '#05c20b', '#ab883b'];
	const veil = veilFor(strip(wallpaper), needs);
	for (const picture of wallpaper) {
		const reached = reachedOn(hexToRgb(picture), veil, needs);
		assert.ok(reached.text >= Math.min(4.5, contrast(text, veil.color)) - 0.02, `${picture}: ${reached.text.toFixed(2)}`);
		assert.ok(reached.mark >= Math.min(3, contrast(text, veil.color)) - 0.02, `${picture}, icons: ${reached.mark.toFixed(2)}`);
	}
});

void test('the relief gives way before it costs the wallpaper more than a little veil', () => {
	const { text, background } = USUAL_THEME.dark;
	// A tint that leaves text just enough contrast: any white on it has to be paid for with veil.
	const needs = { dark: true, text, background, ratio: 4.5, marks: 3, tint: hexToRgb('#7b4dff'), veil: 0.38, halo: null, lift: 0.1, dim: 0 };
	const wallpaper = ['#1b1040', '#6d3fd0', '#f0c0ff'];
	const kept = veilFor(strip(wallpaper), needs);
	const bare = veilFor(strip(wallpaper), { ...needs, lift: 0 });
	assert.ok(kept.strength <= bare.strength + 0.03 + 1e-9, `${kept.strength} against ${bare.strength}`);
	assert.ok(kept.relief < 1 || kept.strength === bare.strength);
});

void test('a heading gets the second eight layers too where a theme has faint text, and costs the wallpaper no veil', () => {
	for (const [dark, ink, paper, spot] of [[true, '#787878', '#1e1e1e', '#ffffff'], [false, '#707070', '#ffffff', '#000000']] as const) {
		const [faint, picture] = [hexToRgb(ink), hexToRgb(spot)];
		const needs = { dark, text: faint, background: hexToRgb(paper), ratio: 3, marks: 2, tint: null, veil: 0.12, halo: HALO, lift: 0, dim: 0 };
		const found = veilFor(strip(['#808080', spot]), needs);
		const headed = (large: number): number => contrast(faint, behindText(picture, found.color, found.strength, { lift: 0, dim: 0, cover: haloCover(HALO.heading, large), shade: found.natural }, found.relief));
		assert.equal(found.strength, 0.12);
		assert.ok(found.large > 1 && found.large < found.halo, `${found.large} ${found.halo}`);
		assert.ok(headed(found.large) >= 3 && headed(1) < 2.8, `${headed(found.large).toFixed(2)} ${headed(1).toFixed(2)}`);
		assert.ok(reachedOn(picture, found, needs).text >= 3);
	}
	// At the usual level a heading is held to 3, not to two thirds of nothing.
	const { text, background } = USUAL_THEME.dark;
	const usual = { dark: true, text, background, ratio: 4.5, marks: 3, tint: null, veil: 0.12, halo: HALO, lift: 0, dim: 0 };
	const found = veilFor(strip(['#101010', '#ffffff']), usual);
	const headed = (large: number): number => contrast(text, behindText(WHITE, found.color, found.strength, { lift: 0, dim: 0, cover: haloCover(HALO.heading, large), shade: found.natural }, found.relief));
	assert.ok(headed(found.large) >= 3);
	assert.ok(headed(found.large - 0.05) < 3, 'and no more shadow than that takes');
});

void test('a tint gets darker or lighter instead of making the glass solid', () => {
	const night = ['#141b4d', '#20264a'];
	// In front of the last one a pink reads better mixed with the picture than alone, which must not lower the target.
	const wallpapers = [night, ['#101010', '#ffd9a0', '#ffffff'], ['#101010', '#4a90d9', '#f0c0ff'], ['#2a5fb0', '#3f7fd0']];
	for (const dark of [true, false]) {
		const { text, background } = USUAL_THEME[dark ? 'dark' : 'light'];
		for (const [ratio, marks] of [[3, 2], [4.5, 3], [7, 4.5]] as const) {
			for (const [halo, veil] of [[HALO, 0.12], [null, 0.38]] as const) {
				for (const wallpaper of wallpapers) {
					const needs = { dark, text, background, ratio, marks, tint: null, veil, halo, lift: 0, dim: 0 };
					const auto = veilFor(strip(wallpaper), needs);
					for (const tint of ['#0e7efb', '#808080', '#0a1a3a', '#ffd6e8', '#7b4dff', '#ff00ff', '#ea1882'].map(hexToRgb)) {
						const where = `${dark ? 'dark' : 'light'} ${ratio} ${halo ? 'with' : 'without'} shadow, ${JSON.stringify(tint)} on ${wallpaper.join(' ')}`;
						const own = veilFor(strip(wallpaper), { ...needs, tint });
						// With a shadow a tint costs no veil at all. Without one it may take a little, and none where the picture is dark enough for light text.
						assert.ok(own.strength <= auto.strength + (halo ? 0 : 0.1) + 1e-9, `${where}: ${own.strength} against ${auto.strength}`);
						if (dark && wallpaper === night) assert.equal(own.strength, veil, where);
						assert.ok(own.halo <= Math.max(auto.halo, Math.min(1, auto.halo + 0.15)) + 1e-9, `${where}: shadow ${own.halo} against ${auto.halo}`);
						// The shadow keeps the colour of the picture. In that of the tint it would show as a glow.
						assert.deepEqual(own.natural, auto.natural);
						for (const picture of wallpaper) assert.ok(reachedOn(hexToRgb(picture), own, needs).text >= ratio - 0.05, `${where}: ${reachedOn(hexToRgb(picture), own, needs).text.toFixed(2)}`);
						// It is the same hue, darker under light text and lighter under dark text.
						const share = dark ? own.color.b / tint.b : (255 - own.color.b) / Math.max(1, 255 - tint.b);
						for (const channel of ['r', 'g', 'b'] as const) {
							const expected = dark ? tint[channel] * share : 255 - (255 - tint[channel]) * (tint.b === 255 ? (255 - own.color.g) / (255 - tint.g) : share);
							assert.ok(Math.abs(own.color[channel] - expected) < 0.01, `${where}: ${JSON.stringify(own.color)}`);
						}
					}
				}
			}
		}
	}
});

void test('a tint is left alone on a dark picture, and costs the glass none of its relief', () => {
	const [text, background] = [hexToRgb('#cdd6f4'), hexToRgb('#1e1e2e')];
	const dim = strip(['#141820', '#2a2f45', '#473f5f']);
	const needs = { dark: true, text, background, ratio: 4.5, marks: 3, tint: null, veil: 0.12, halo: HALO, lift: 0.03, dim: 0 };
	const olive = veilFor(dim, { ...needs, tint: hexToRgb('#828217') });
	assert.deepEqual([olive.color, olive.relief, olive.strength], [hexToRgb('#828217'), 1, 0.12]);
	// Text never lies on the bare tint, so it only has to read through the veil.
	const brick = { ...needs, halo: null, veil: 0.4, tint: hexToRgb('#d0563a') };
	assert.ok(contrast(text, hexToRgb('#d0563a')) < 4.5, 'text would not read on the tint alone');
	const through = veilFor(dim, brick);
	assert.deepEqual([through.color, through.strength, through.relief], [brick.tint, 0.4, 1]);
	for (const picture of ['#141820', '#2a2f45', '#473f5f']) assert.ok(reachedOn(hexToRgb(picture), through, brick).text >= 4.5, picture);
	// A tint that text would not read on alone does not lower what text has to reach on the glass.
	const usual = { ...brick, ...USUAL_THEME.dark, veil: 0.2, tint: hexToRgb('#ef052f'), lift: 0 };
	const red = veilFor(strip(['#470bd2', '#258b8c']), usual);
	assert.ok(contrast(usual.text, red.color) < 4, 'text would not read on the tint alone');
	for (const picture of ['#470bd2', '#258b8c']) assert.ok(reachedOn(hexToRgb(picture), red, usual).text >= 4.5, picture);
	// Relief does give way where text would not read with it on any veil.
	const tight = veilFor(strip(['#ffffff']), { ...needs, text: hexToRgb('#8f8f8f'), background: hexToRgb('#101010'), ratio: 7, marks: 4.5, halo: null, lift: 0.1 });
	assert.ok(tight.relief < 1, String(tight.relief));
});

void test('a tint that text reads on stays exactly as it was chosen, and so does any while the guard is off', () => {
	const { text, background } = USUAL_THEME.dark;
	const needs = { dark: true, text, background, ratio: 4.5, marks: 3, tint: hexToRgb('#0a1a3a'), veil: 0.12, halo: HALO, lift: 0, dim: 0 };
	assert.deepEqual(veilFor(strip(['#101010', '#ffd9a0']), needs).color, needs.tint);
	const loud = hexToRgb('#ff00ff');
	assert.deepEqual(veilFor(strip(['#ffffff']), { ...needs, ratio: 0, tint: loud }).color, loud);
	// Without a shadow a tint takes the little veil more that it may, since hardly a hint of it would be left otherwise.
	const plain = { ...needs, halo: null, veil: 0.38 };
	const [auto, blue] = [null, hexToRgb('#0e7efb')].map((tint) => veilFor(strip(['#101010', '#ffffff']), { ...plain, tint }).strength);
	assert.ok(auto !== undefined && blue !== undefined && blue > auto + 0.05 && blue <= auto + 0.1 + 1e-9, `${blue} ${auto}`);
	// With one it takes none, not even in a theme whose faint text needs more veil than was chosen anyway.
	const faint = { ...needs, dark: false, text: hexToRgb('#6a6a6a'), background: WHITE };
	const [raised, orange] = [null, hexToRgb('#ff5a1f')].map((tint) => veilFor(strip(['#4a90d9', '#86c2f0']), { ...faint, tint }).strength);
	assert.ok(raised !== undefined && orange !== undefined && raised > 0.2 && orange <= raised, `${orange} ${raised}`);
	// The more veil is chosen, the more of the colour is left, and the veil in use never goes back on the way.
	let [green, strength] = [0, 0];
	for (let percent = 0; percent <= 100; percent += 5) {
		const veil = veilFor(strip(['#101010', '#ffffff']), { ...needs, tint: hexToRgb('#2f9e6e'), halo: null, veil: percent / 100 });
		assert.ok(veil.color.g >= green && veil.strength >= strength - 0.011 && veil.strength >= percent / 100, `${percent}: ${veil.color.g} ${veil.strength}`);
		[green, strength] = [veil.color.g, veil.strength];
	}
	// Even a solid one is only as bright as text can do with.
	const { color } = veilFor(strip(['#101010', '#ffffff']), { ...needs, tint: hexToRgb('#2f9e6e'), halo: null, veil: 1 });
	assert.ok(contrast(text, color) >= 4.5 && contrast(text, color) < 4.8, contrast(text, color).toFixed(2));
});

void test('capsules take the tint of the page, or as much of it as the other ink can do with', () => {
	for (const dark of [true, false]) {
		const { text, background } = USUAL_THEME[dark ? 'dark' : 'light'];
		const needs = { dark, text, background, ratio: 4.5, marks: 3, tint: hexToRgb('#0e7efb'), veil: 0.12, halo: HALO, lift: 0, dim: 0 };
		const page = veilFor(strip(['#101010', '#808080', '#ffffff']), needs);
		const [suited, unsuited] = dark ? ['#0a0d20', '#f4f4f4'] : ['#f4f4f4', '#0a0d20'];
		const kept = capsuleVeil(strip([suited, suited]), needs, page);
		assert.deepEqual([kept.turned, kept.strength, kept.color], [false, 0.12, page.color]);
		const turned = capsuleVeil(strip([unsuited, unsuited]), needs, page);
		assert.deepEqual([turned.turned, turned.strength], [true, 0.12]);
		assert.ok(contrast(background, mix(turned.color, hexToRgb(unsuited), turned.strength)) >= 3 - 0.05);
	}
});

void test('titles and icons in capsules keep their contrast in every tint, with and without a shadow', () => {
	const skies = [['#4a90d9', '#6ab0e8'], ['#4a90d9', '#86c2f0'], ['#2a5fb0', '#3f7fd0'], ['#101010', '#ffffff'], ['#0a0d20', '#141b4d']];
	for (const dark of [true, false]) {
		const { text, background } = USUAL_THEME[dark ? 'dark' : 'light'];
		for (const [ratio, marks] of [[3, 2], [4.5, 3], [7, 4.5]] as const) {
			for (const [halo, veil] of [[HALO, 0.12], [null, 0.38]] as const) {
				for (const tint of [null, '#ea1882', '#33a50d', '#0e7efb', '#5af2f2', '#80d926']) {
					const needs = { dark, text, background, ratio, marks, tint: tint === null ? null : hexToRgb(tint), veil, halo, lift: 0, dim: 0 };
					const page = veilFor(strip(['#141b4d', '#f4f4f4']), needs);
					for (const sky of skies) {
						const capsule = capsuleVeil(strip(sky), needs, page);
						const ink = capsule.turned ? background : text;
						const reached = (shadow: number): number =>
							Math.min(...sky.map((picture) => contrast(ink, behindText(hexToRgb(picture), capsule.color, capsule.strength, { lift: 0, dim: 0, cover: haloCover(halo?.text, shadow), shade: capsule.natural }))));
						const where = `${dark ? 'dark' : 'light'} ${ratio} ${halo ? 'with' : 'without'} shadow, ${tint ?? 'auto'} on ${sky.join(' ')}`;
						assert.ok(reached(capsule.halo) >= ratio - 0.05, `${where}, title: ${reached(capsule.halo).toFixed(2)}`);
						assert.ok(reached(0) >= marks - 0.05, `${where}, icons: ${reached(0).toFixed(2)}`);
						// Right beside the strokes a letter has the bare colour of its shadow around it.
						if (halo) assert.ok(contrast(ink, capsule.natural) >= ratio - 0.05, `${where}, on its shadow alone: ${contrast(ink, capsule.natural).toFixed(2)}`);
					}
				}
			}
		}
	}
});

void test('a tint has no say in which ink a capsule shows', () => {
	// The picture alone decides that. A sky that the theme's ink reads on with some veil, in every tint alike.
	const { text, background } = USUAL_THEME.dark;
	for (const [halo, veil] of [[HALO, 0.12], [null, 0.38]] as const) {
		const needs = { dark: true, text, background, ratio: 4.5, marks: 3, tint: null, veil, halo, lift: 0, dim: 0 };
		const wallpaper = strip(['#141b4d', '#f4f4f4']);
		for (const sky of [['#2f6fc4', '#6ab0e8'], ['#4a90d9', '#6ab0e8'], ['#e9eff6', '#ffffff'], ['#0a0d20', '#141b4d']].map((colors) => strip(colors))) {
			const { turned } = capsuleVeil(sky, needs, veilFor(wallpaper, needs));
			for (const tint of ['#ea1882', '#33a50d', '#0e7efb', '#ff5a1f'].map(hexToRgb)) assert.equal(capsuleVeil(sky, { ...needs, tint }, veilFor(wallpaper, { ...needs, tint })).turned, turned, JSON.stringify(tint));
		}
	}
	// Close to the limit it matters in which colour the theme's ink is weighed: always in that of the page.
	const close = { dark: true, text, background, ratio: 4.5, marks: 3, tint: null, veil: 0.12, halo: HALO, lift: 0, dim: 0 };
	const [grey, pink] = [strip(['#1e1e1e']), strip(['#e7828a'])];
	const plain = capsuleVeil(pink, close, veilFor(grey, close));
	assert.ok(!plain.turned && plain.strength > 0.2, String(plain.strength));
	for (const tint of ['#0e0e11', '#ea1882', '#33a50d'].map(hexToRgb)) assert.equal(capsuleVeil(pink, { ...close, tint }, veilFor(grey, { ...close, tint })).turned, false, JSON.stringify(tint));
});

void test('the order of the pixels makes no difference to what is found', () => {
	// A run from green to violet: the worst colour for dark text under a green veil is not the darkest one.
	const { text, background } = USUAL_THEME.light;
	const needs = { dark: false, text, background, ratio: 7, marks: 4.5, tint: hexToRgb('#9cfa1c'), veil: 0.12, halo: HALO, lift: 0, dim: 0 };
	const from = hexToRgb('#88f611');
	const to = hexToRgb('#8b02ab');
	const run = Array.from({ length: 400 }, (_, index) => mix(to, from, index / 399));
	const hex = (color: Rgb): string => `#${[color.r, color.g, color.b].map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
	const forwards = veilFor(strip(run.map(hex)), needs);
	const backwards = veilFor(strip(run.map(hex).reverse()), needs);
	assert.deepEqual(forwards, backwards);
	const target = Math.min(7, contrast(text, forwards.color));
	for (const color of run) assert.ok(reachedOn(color, forwards, needs).text >= target - 0.02, hex(color));
});

void test('a capsule follows a neighbour that has turned, but does not turn on its own for a small gain', () => {
	const { text, background } = USUAL_THEME.dark;
	const needs = { dark: true, text, background, ratio: 3, marks: 2, tint: null, veil: 0.12, halo: HALO, lift: 0, dim: 0 };
	const page = veilFor(strip(['#141b4d', '#f4f4f4']), needs);
	// A sky that the theme's ink reads on with a little more veil, and the other ink with none.
	const sky = strip(['#4a90d9', '#6ab0e8']);
	const alone = capsuleVeil(sky, needs, page);
	assert.equal(alone.turned, false);
	assert.ok(alone.strength > 0.12 && alone.strength < 0.12 + 0.15, String(alone.strength));
	// Its veil is enough for icons but not for the title, which gets a shadow for that.
	const titled = (halo: number): number =>
		Math.min(...['#4a90d9', '#6ab0e8'].map((picture) => contrast(text, behindText(hexToRgb(picture), alone.color, alone.strength, { lift: 0, dim: 0, cover: haloCover(HALO.text, halo), shade: alone.natural }))));
	assert.ok(alone.halo > 0 && alone.halo < 1, String(alone.halo));
	assert.ok(titled(0) < 2.5 && titled(alone.halo) >= 3 && titled(alone.halo - 0.05) < 3.2, `${titled(0).toFixed(2)} ${titled(alone.halo).toFixed(2)}`);
	const following = capsuleVeil(sky, needs, page, 0);
	assert.equal(following.turned, true);
	assert.ok(following.strength <= alone.strength);
	// Following costs nothing, so a capsule that would need more veil with the other ink stays as it is.
	const dark = strip(['#0a0d20', '#141b4d']);
	assert.equal(capsuleVeil(dark, needs, page, 0).turned, false);
	// A capsule is drawn without the relief of the page, so the relief does not count against it. White alone, because
	// white and black together would even out here.
	assert.deepEqual(capsuleVeil(sky, { ...needs, lift: 0.3 }, page), alone);
	assert.deepEqual(capsuleVeil(sky, { ...needs, lift: 0.3, dim: 0.3 }, page), alone);
});

void test('capsules side by side share one ink where that costs no veil', () => {
	const { text, background } = USUAL_THEME.dark;
	const needs = { dark: true, text, background, ratio: 3, marks: 2, tint: null, veil: 0.12, halo: HALO, lift: 0, dim: 0 };
	const page = veilFor(strip(['#141b4d', '#f4f4f4']), needs);
	const [sky, cloud, night] = [strip(['#4a90d9', '#6ab0e8']), strip(['#f4f4f4', '#ffffff']), strip(['#0a0d20', '#141b4d'])];
	const turned = (row: readonly Behind[]): boolean[] => capsuleVeils(row, needs, page).map((veil) => veil.turned);
	// Alone the sky keeps the theme's ink. Beside a cloud, which cannot, it follows.
	assert.deepEqual(turned([sky, sky]), [false, false]);
	assert.deepEqual(turned([sky, cloud]), [true, true]);
	assert.deepEqual(turned([cloud, night, sky]), [true, false, true]);
	assert.deepEqual(turned([]), []);
	// Whoever follows pays nothing for it.
	const plain = { ...needs, ratio: 4.5, marks: 3, halo: null, veil: 0.38 };
	const paid = [needs, plain, { ...plain, tint: hexToRgb('#824d17') }, { ...needs, tint: hexToRgb('#824d17') }].flatMap((wanted) => {
		const row = [sky, night, cloud, strip(['#ad1f66']), strip(['#5a7ab0', '#7a5ab0'])];
		const wallpaper = veilFor(strip(['#141b4d', '#f4f4f4']), wanted);
		return capsuleVeils(row, wanted, wallpaper).map((veil, index) => veil.strength - capsuleVeil(row[index] ?? sky, wanted, wallpaper).strength);
	});
	assert.ok(Math.max(...paid) <= 0, paid.map((more) => more.toFixed(2)).join(' '));
});

void test('a small bright spot does not give the whole page a heavier shadow, but text still reads on it', () => {
	const { text, background } = USUAL_THEME.dark;
	const needs = { dark: true, text, background, ratio: 4.5, marks: 3, tint: null, veil: 0.12, halo: HALO, lift: 0, dim: 0 };
	const evening = (bright: number): Behind => strip(Array.from({ length: 100 }, (_, index) => (index < bright ? '#fff0cc' : '#6a4478')));
	const [all, eased] = [veilFor(evening(3), needs), veilFor(evening(3), { ...needs, spared: 0.05 })];
	assert.ok(eased.halo < all.halo - 0.1, `${eased.halo} ${all.halo}`);
	assert.ok(eased.plate <= all.plate);
	const sun = hexToRgb('#fff0cc');
	assert.ok(reachedOn(sun, all, needs).text >= 4.5);
	assert.ok(reachedOn(sun, eased, needs).text >= 3 && reachedOn(sun, eased, needs).mark >= 2, reachedOn(sun, eased, needs).text.toFixed(2));
	assert.ok(reachedOn(hexToRgb('#6a4478'), eased, needs).text >= 4.5);
	// More than a spot counts in full.
	assert.equal(veilFor(evening(8), { ...needs, spared: 0.05 }).halo, all.halo);
	// In a capsule the whole title can lie on the spot, so there it always does.
	const lamp = strip(Array.from({ length: 100 }, (_, index) => (index < 3 ? '#fff0cc' : '#141b4d')));
	const page = veilFor(lamp, needs);
	assert.deepEqual(capsuleVeil(lamp, { ...needs, spared: 0.05 }, page), capsuleVeil(lamp, needs, page));
});

void test('a spot is not spared where the shadow hardly shows', () => {
	const inks = { dark: true, text: hexToRgb('#f1f3ff'), ratio: 4.5, marks: 3, tint: null, veil: 0.12, halo: HALO, lift: 0, dim: 0 };
	const [night, dusk] = [{ ...inks, background: hexToRgb('#1b1c48'), paper: hexToRgb('#1b1c48') }, { ...inks, background: hexToRgb('#391629'), paper: hexToRgb('#391629') }];
	const withSpot = (rest: readonly string[], spot: string): Behind => strip(Array.from({ length: 100 }, (_, index) => (index < 3 ? spot : (rest[index % rest.length] ?? spot))));
	// The shadow has the colour of the night, so text may as well read on the moon too.
	const moonlit = withSpot(['#141b4d', '#1b2250', '#0f1436'], '#e4e2d8');
	assert.deepEqual(veilFor(moonlit, { ...night, spared: 0.05 }), veilFor(moonlit, night));
	// Not at the price of a stronger veil, though, which lies on all of the picture.
	const faint = { ...night, halo: { text: [0.1, 0.2], heading: [0.1, 0.2] } as const };
	const [thin, thick] = [veilFor(moonlit, { ...faint, spared: 0.05 }).strength, veilFor(moonlit, faint).strength];
	assert.ok(thin < thick - 0.1, `${thin} ${thick}`);
	// Around letters on a red sky it is a line, and there every bit of it counts.
	const sunset = withSpot(['#a8506a', '#8c4a78', '#b8604a'], '#ffe0a0');
	const [eased, strict] = [veilFor(sunset, { ...dusk, spared: 0.05 }), veilFor(sunset, dusk)];
	assert.ok(eased.halo < strict.halo, `${eased.halo} ${strict.halo}`);
	// From one to the other it goes by steps, for a slider to move through.
	const between = Array.from({ length: 21 }, (_, index) => veilFor(withSpot([rgbToHex(mix(hexToRgb('#a8506a'), hexToRgb('#1b2250'), index / 20))], '#e4e2d8'), { ...night, spared: 0.05 }).halo);
	const jumps = between.slice(1).map((halo, index) => Math.abs(halo - (between[index] ?? halo)));
	assert.ok(Math.max(...jumps) < 0.2 && Math.max(...between) - Math.min(...between) > 0.2, between.map((halo) => halo.toFixed(2)).join(' '));
});

void test('the short way to the light behind text gives what the layers give one by one', () => {
	const shares = [0, 0.13, 0.5, 1];
	const colors = ['#000000', '#ffffff', '#d0202a', '#1a2b3c'].map(hexToRgb);
	for (const picture of colors) {
		for (const veil of colors) {
			for (const strength of shares) {
				for (const cover of shares) {
					for (const [lift, dim, relief] of [[0, 0, 1], [0.2, 0, 1], [0, 0.3, 0.5], [0.1, 0.25, 0.7]] as const) {
						const on = { lift, dim, cover, shade: hexToRgb('#f8f5f9') };
						const [short, long] = [lightBehindText(veil, strength, on, relief)(picture), luminance(behindText(picture, veil, strength, on, relief))];
						assert.ok(Math.abs(short - long) < 1e-12, `${short} ${long}`);
					}
				}
			}
		}
	}
});

void test('sparing a spot or not does not change the colour of tinted glass', () => {
	const tint = hexToRgb('#d0202a');
	const needs = { dark: false, text: hexToRgb('#23121a'), background: hexToRgb('#fbf5f7'), paper: hexToRgb('#fbf5f7'), ratio: 4.5, marks: 3, tint, veil: 0.38, halo: HALO, lift: 0, dim: 0, spared: 0.05 };
	// From a picture on which the shadow is hardly seen to one on which it shows. A small dark part of it is what may be spared.
	const pages = Array.from({ length: 25 }, (_, index) => {
		const rest = mix(hexToRgb('#a08a90'), hexToRgb('#fdf6f6'), index / 24);
		const veil = veilFor(strip(Array.from({ length: 100 }, (_, at) => (at < 4 ? '#1a2230' : rgbToHex(rest)))), needs);
		return { picture: rest, page: mix(veil.color, rest, veil.strength), halo: veil.halo };
	});
	const far = (one: Rgb, other: Rgb): number => Math.hypot(one.r - other.r, one.g - other.g, one.b - other.b);
	pages.slice(1).forEach(({ picture, page }, index) => {
		const before = pages[index];
		assert.ok(before && far(page, before.page) < far(picture, before.picture) + 6, `step ${index}: ${rgbToHex(before?.page ?? page)} to ${rgbToHex(page)}`);
	});
});

void test('the wallpaper is judged with the space around the glass, so that space has no say', () => {
	// A page of 900 by 700 below a header of 46 px or without one, in a window with a status bar, for which 34 px stay free, or without.
	for (const header of [0, 46]) {
		for (const status of [0, 34]) {
			for (const margin of [0, 6, 18, 80]) {
				const glass = { x: margin, y: header + margin, width: 900 - margin * 2, height: 700 - header - margin - Math.max(margin, status) };
				assert.deepEqual(withMargin(glass, 700), { x: 0, y: header, width: 900, height: 700 - header }, `${header} ${status} ${margin}`);
			}
		}
	}
});

void test('tinted glass takes the side of the text on which it can stay thin', () => {
	const finish: GlassFinish = { blur: 32, veil: 0.25, tint: null, highlight: 0.45, shadow: 0.4, depth: 0.2, halo: null, adapt: true, dark: true, ...USUAL_THEME.dark, ratio: 4.5, marks: 3, spared: 0.05 };
	const meadow = ['#7fb4e0', '#a9d2ec', '#3f7a4c', '#2f5f3c', '#8fb7a0'];
	const picture = pictureOf(meadow.length, 1, (x) => hexToRgb(meadow[x] ?? '#000000'));
	const behind = strip(meadow);
	const box = [{ x: 0, y: 0, width: meadow.length, height: 1 }];
	for (const color of ['#d0202a', '#101828', '#922452', '#ffffff']) {
		const tint = hexToRgb(color);
		for (const dark of [true, false]) {
			const path = Array.from({ length: 19 }, (_, index) => {
				const veil = 0.1 + index * 0.05;
				const { finish: worn, page } = dressPage(behind, { ...finish, tint, veil, dark }, moodOf(picture, box, { tint, strength: veil }));
				return { light: worn.dark, veil: page.strength };
			});
			const steps = `${color}: ${path.map((step) => `${step.light ? 'light' : 'dark'} ${step.veil.toFixed(2)}`).join(', ')}`;
			// No more than what the other side has to save, and the step of the slider.
			path.slice(1).forEach(({ veil }, index) => assert.ok(veil - (path[index]?.veil ?? veil) < 0.21, steps));
			// Thin, the glass shows the meadow, and dark text does better on that. Solid, it is all tint, and on the first of these reds both do about as well.
			assert.deepEqual([path[2]?.light, path.at(-1)?.light], [false, color === '#ffffff' ? false : color === '#d0202a' ? dark : true], steps);
		}
	}
	// Without a tint the mood alone decides, whatever the veil, and with the theme's own colours the theme.
	const mood = (brightness: number): Mood => ({ brightness, overall: { h: 0, c: 0 }, striking: { h: 0, c: 0 } });
	assert.equal(dressPage(behind, { ...finish, dark: false }, mood(-2)).finish.dark, true);
	assert.equal(dressPage(behind, finish, mood(-0.05)).finish.dark, true);
	assert.ok(dressPage(behind, finish, mood(2)).page.strength < dressPage(behind, finish, mood(-0.05)).page.strength - 0.1, 'though dark text would need less');
	assert.equal(dressPage(behind, { ...finish, dark: false }, null).finish.dark, false);
});

void test('a draft goes by what the last drawing found, as long as it is about the same picture', () => {
	const [mood, picture] = [{ brightness: 1, overall: { h: 1, c: 0.1 }, striking: { h: 2, c: 0.1 } }, { scene: 'orbs', dark: true } as const];
	const plain = moodSubject(picture, { tint: null, opacity: 20 });
	const glass: PageGlass = { ...defaultPageGlass(), source: 'scene', scene: 'orbs', textColor: '#808080' };
	const [chosen, sides] = [sidesSubject(glass), { text: true, accent: false, glass: true, fitted: AS_CHOSEN }];
	const known = { subject: plain, chosen, mood, sides };
	assert.deepEqual(recalled(known, plain, chosen), { mood, sides });
	assert.deepEqual(recalled(null, plain, chosen), { mood: null, sides: null });
	// The mood is that of the picture, whatever colour the user picks meanwhile. The sides are those of the colours on this wallpaper.
	for (const change of [{ textColor: '#ffffff' }, { accentColor: '#ffffff' }, { adaptText: false }, { scene: 'ridge' }, { source: 'image', image: 'a.png' }] as const) assert.deepEqual(recalled(known, plain, sidesSubject({ ...glass, ...change })), { mood, sides: null }, JSON.stringify(change));
	// And nothing that is dragged has a say in them.
	const dragged = { opacity: 70, tint: '#d0202a', focusX: 3, focusY: 90, zoom: 220, blur: 30, depth: 5 };
	assert.equal(sidesSubject({ ...glass, ...dragged }), chosen);
	const picture1 = sidesSubject({ ...glass, source: 'image', image: 'a.png' });
	assert.deepEqual([sidesSubject({ ...glass, ...dragged, source: 'image', image: 'a.png', scene: 'ridge' }), sidesSubject({ ...glass, source: 'image', image: 'b.png' }) === picture1], [picture1, false]);
	// The strength of the veil has no say in it, unless the veil has a colour of its own.
	assert.equal(moodSubject(picture, { tint: null, opacity: 60 }), plain);
	const tinted = moodSubject(picture, { tint: '#ffffff', opacity: 20 });
	for (const other of [tinted, moodSubject({ scene: 'orbs', dark: false }, { tint: null, opacity: 20 })]) assert.deepEqual(recalled(known, other, chosen), { mood: null, sides });
	assert.notEqual(moodSubject(picture, { tint: '#ffffff', opacity: 60 }), tinted);
});

void test('a chosen colour is used exactly as it is only together with the colours of the theme', () => {
	const tone = { ...USUAL_THEME.dark, dark: true, ratio: 4.5, marks: 3, spared: 0.05 };
	const look = (glass: Partial<PageGlass>): ReturnType<typeof finishOf> => {
		const all = { ...defaultPageGlass(), textColor: '#073283', ...glass };
		return finishOf({ glass: all, tone, picture: { scene: 'ridge', dark: true }, fallback: { scene: 'ridge', dark: true } });
	};
	assert.deepEqual([look({ adaptText: true }), look({ adaptText: false })].map(({ adapt, own }) => [adapt, own?.exact]), [[true, false], [false, true]]);
	assert.deepEqual(look({}).own, { text: hexToRgb('#073283'), accent: null, exact: false });
});

void test('a page is told the colours and the side of its text', () => {
	const { text, background } = USUAL_THEME.dark;
	const ink = (hex: string): Rgb => hexToRgb(hex);
	const result: Omit<BakeResult, 'dress'> = { veil: 0.12, color: ink('#f8f5f9'), halo: 1.4, haloLarge: 0.5, plate: 0.25, dark: false, deep: false, text: ink('#0d1926'), heading: ink('#003f71'), link: ink('#002e55'), accentShade: ink('#f8f5f9'), haloLink: 1.4, legible: { text: true, accent: true }, mood: null, sides: null, capsules: [], plain: null };
	const colors = drawnColors(result, { text, background });
	assert.deepEqual(
		[colors['--gp-page-text'], colors['--gp-page-heading'], colors['--gp-page-link'], colors['--gp-page-paper']],
		['#0d1926', '#003f71', '#002e55', '#f8f5f9'],
	);
	assert.deepEqual([colors['--gp-page-theme-text'], colors['--gp-page-theme-paper']], [rgbToHex(text), rgbToHex(background)]);
	assert.deepEqual([colors['--gp-page-halo'], colors['--gp-page-halo-more'], colors['--gp-page-halo-large'], colors['--gp-page-halo-large-more']], ['100%', '40%', '50%', '0%'].map((share) => `rgb(248 245 249 / ${share})`));
	assert.equal(colors['--gp-page-plate'], 'rgb(248 245 249 / 25%)');
	// Dark text in a dark theme has crossed over, and light text in a light one.
	const [auto, theme] = [{ adaptText: true, textColor: null, accentColor: null }, { adaptText: false, textColor: null, accentColor: null }];
	const quiet = { dark: true, deep: true, halo: 0.4, haloLarge: 0.3, haloLink: 0.4 };
	assert.deepEqual(drawnClasses(result, { dark: true }, auto), [FIRM_CLASS, ADAPTED_CLASS, CROSSED_CLASS]);
	assert.deepEqual(drawnClasses({ ...result, halo: 1, haloLink: 1 }, { dark: false }, auto), [ADAPTED_CLASS]);
	assert.deepEqual(drawnClasses(quiet, { dark: false }, auto), [ADAPTED_CLASS, LIGHT_TEXT_CLASS, DEEP_CLASS, CROSSED_CLASS]);
	assert.deepEqual(drawnClasses(quiet, { dark: true }, theme), [LIGHT_TEXT_CLASS, DEEP_CLASS]);
	// White on a bright picture is light text on pale glass.
	assert.deepEqual(drawnClasses({ ...quiet, deep: false }, { dark: true }, { ...auto, textColor: '#ffffff' }), [ADAPTED_CLASS, LIGHT_TEXT_CLASS, OWN_TEXT_CLASS]);
	// A colour of the user's own needs surfaces that go with it, and headings and links in one need a shadow of their own.
	assert.deepEqual(drawnClasses(quiet, { dark: true }, { ...theme, textColor: '#ffffff' }), [ADAPTED_CLASS, LIGHT_TEXT_CLASS, DEEP_CLASS, OWN_TEXT_CLASS]);
	assert.deepEqual(drawnClasses(quiet, { dark: true }, { ...theme, accentColor: '#ffffff' }), [ADAPTED_CLASS, LIGHT_TEXT_CLASS, DEEP_CLASS, OWN_ACCENT_CLASS]);
	assert.deepEqual(drawnClasses({ ...quiet, haloLink: 1.2 }, { dark: true }, auto), [FIRM_CLASS, ADAPTED_CLASS, LIGHT_TEXT_CLASS, DEEP_CLASS]);
	const split = drawnColors({ ...result, accentShade: ink('#102030'), haloLarge: 1.2, haloLink: 0.7 }, { text, background });
	assert.deepEqual([colors['--gp-page-accent-paper'], split['--gp-page-paper'], split['--gp-page-accent-paper']], ['#f8f5f9', '#f8f5f9', '#102030']);
	assert.deepEqual([split['--gp-page-halo'], split['--gp-page-halo-large'], split['--gp-page-halo-large-more'], split['--gp-page-halo-link'], split['--gp-page-halo-link-more']], ['rgb(248 245 249 / 100%)', 'rgb(16 32 48 / 100%)', 'rgb(16 32 48 / 20%)', 'rgb(16 32 48 / 70%)', 'rgb(16 32 48 / 0%)']);
});

void test('where that is asked for, a colour of the user\'s own is used exactly, and the glass stays what it was', () => {
	const pages = { bright: ['#fdfdfe', '#e8eaf2', '#f2d8d4', '#c8d4ea', '#ffffff'], dark: ['#0b1030', '#1c1840', '#301c48', '#05081a', '#242050'], mixed: ['#fdfdfe', '#a14f63', '#3a4a90', '#e8b0a0', '#101828'] };
	const glassOf = ({ color, strength, relief }: Veil): Pick<Veil, 'color' | 'strength' | 'relief'> => ({ color, strength, relief });
	let flattened = 0;
	for (const [name, colors] of Object.entries(pages)) {
		const [behind, picture] = [strip(colors), pictureOf(colors.length, 1, (x) => hexToRgb(colors[x] ?? '#000000'))];
		const mood = moodOf(picture, [{ x: 0, y: 0, width: colors.length, height: 1 }]);
		const places = colors.map((color) => strip([color]));
		for (const [halo, tint, adapt, ratio] of [HALO, null].flatMap((halo) => [null, hexToRgb('#7a4fd0')].flatMap((tint) => [true, false].flatMap((adapt) => [0, 4.5].map((ratio) => [halo, tint, adapt, ratio] as const))))) {
			const finish: GlassFinish = { blur: 0, veil: 0.12, tint, highlight: 1, shadow: 1, depth: 1, halo, adapt, own: { text: null, accent: null, exact: true }, dark: true, ...USUAL_THEME.dark, ratio, marks: ratio && 3, spared: 0.05 };
			const usual = dressPage(behind, finish, mood);
			assert.deepEqual(usual.usual, { finish: usual.finish, needs: usual.needs, page: usual.page });
			// What the wallpaper would like has no say where the theme has it.
			if (!adapt) assert.deepEqual([usual.needs.text, usual.needs.dark], [finish.text, finish.dark]);
			if (usual.page.relief < 1) flattened += 1;
			const capsules = capsuleVeils(places, usual.needs, usual.page);
			for (const hex of ['#ffffff', '#000000', '#ffd8e4', '#7a1f3d', '#1f5fd0', '#0066cc', '#808080', '#ff8800', '#e05070']) {
				const said = `${name} ${halo ? 'with' : 'without'} shadow, ${tint ? 'tinted' : 'plain'}, ${adapt ? 'wallpaper' : 'theme'}, ${ratio}, ${hex}`;
				const text = hexToRgb(hex);
				const { finish: glass, needs, page, usual: without } = dressPage(behind, { ...finish, own: { text, accent: null, exact: true } }, mood);
				assert.deepEqual(needs.text, text, said);
				assert.deepEqual({ ...glass, own: usual.finish.own }, usual.finish, said);
				assert.deepEqual([glassOf(page), glassOf(without.page)], [glassOf(usual.page), glassOf(usual.page)], said);
				// Its shadow is the one that goes with the glass, if it reads there, and otherwise the one that it reads better on.
				const [shade, against] = [luminance(page.natural), luminance(text)];
				assert.equal(shade < 0.18, needs.dark, said);
				if (adapt && contrast(text, usual.page.natural) >= 3.3) assert.deepEqual([page.natural, needs.dark], [usual.page.natural, usual.needs.dark], said);
				else if (against > 0.4) assert.ok(needs.dark, said);
				else if (against < 0.12) assert.ok(!needs.dark, said);
				if (halo && ratio > 0 && name !== 'mixed') assert.ok(page.legible.text, `${said}: it reads`);
				// The glass of a capsule stays as well, and where the colour is lost on that, so does its ink.
				capsules.forEach((capsule, index) => {
					const own = capsuleInOwn(places[index] ?? behind, capsule, needs);
					assert.deepEqual(glassOf(own), glassOf(capsule), said);
					assert.deepEqual([own.ink, own.natural], own.turned ? [capsule.ink, capsule.natural] : [text, page.natural], said);
					const place = hexToRgb(colors[index] ?? '#000000');
					const bare = contrast(text, mix(own.color, place, own.strength));
					if (own.turned) assert.ok(bare < 4.5, `${said}, place ${index}: it would read`);
					else {
						const most = contrast(text, own.natural);
						const title = contrast(text, behindText(place, own.color, own.strength, { lift: 0, dim: 0, cover: haloCover(halo?.text, own.halo), shade: own.natural }));
						assert.ok(bare >= 3 - 0.05, `${said}, place ${index}: icons ${bare.toFixed(2)}`);
						assert.ok(own.halo <= (halo ? 1 : 0) && title >= Math.min(ratio || 3, Math.max(Math.min(3, most), 1 + (most - 1) * 0.75)) - 0.05, `${said}, place ${index}: title ${title.toFixed(2)}`);
					}
				});
			}
		}
	}
	assert.ok(flattened > 0, 'some of these pages have given up a part of their relief');
});

void test('a colour in the middle of the scale keeps the shadow of the glass, and gets the other one only where it would be lost', () => {
	const bright = ['#fdfdfe', '#e8eaf2', '#f2d8d4', '#c8d4ea', '#ffffff'];
	const night = ['#0b1030', '#1c1840', '#301c48', '#05081a', '#242050'];
	const dusk = ['#2b1a40', '#6a4478', '#b0506a', '#3b2a55', '#c8705a'];
	const portrait = ['#fdfdfe', '#e8eaf2', '#8a5a62', '#c8d4ea', '#3a4a80'];
	const finish: GlassFinish = { blur: 0, veil: 0.12, tint: null, highlight: 0.9, shadow: 0.6, depth: 0.7, halo: HALO, adapt: true, dark: true, ...USUAL_THEME.dark, ratio: 4.5, marks: 3, spared: 0.05 };
	const wear = (colors: readonly string[], own: { text: string | null; accent: string | null }, change: Partial<GlassFinish> = {}): PageVeil => {
		const picture = pictureOf(colors.length, 1, (x) => hexToRgb(colors[x] ?? '#000000'));
		const read = (hex: string | null): Rgb | null => (hex === null ? null : hexToRgb(hex));
		return dressPage(strip(colors), { ...finish, ...change, own: { text: read(own.text), accent: read(own.accent), exact: true } }, moodOf(picture, [{ x: 0, y: 0, width: colors.length, height: 1 }])).page;
	};
	const isPale = (shade: Rgb | undefined): boolean => shade !== undefined && luminance(shade) > 0.5;
	// A rose heading would get a black outline otherwise, only because black is a little further from it than white.
	for (const accent of ['#e05070', '#dc4868', '#a060ff', '#808080']) {
		const page = wear(bright, { text: null, accent });
		assert.ok(luminance(page.accentShade) > 0.5 && page.legible.accent, accent);
		const both = wear(bright, { text: '#ffffff', accent });
		assert.ok(luminance(both.accentShade) > 0.5 && luminance(both.natural) < 0.18, `${accent} beside white text`);
	}
	for (const text of ['#757575', '#808080']) assert.ok(luminance(wear(bright, { text, accent: null }).natural) > 0.5, text);
	// On a night picture each of these has more contrast with a pale outline. But they read in the dark one, and that leaves the night alone.
	const middle = ['#008080', '#c000ff', '#6366f1', '#e91e63', '#7272b8', '#708500'];
	for (const color of middle) {
		const [text, accent] = [wear(night, { text: color, accent: null }), wear(night, { text: null, accent: color })];
		assert.deepEqual([isPale(text.natural), text.legible.text, isPale(accent.accentShade), accent.legible.accent], [false, true, false, true], color);
	}
	// At dusk teal would be a dark smudge in it, and lilac a pale one on a picture with bright and dark parts.
	for (const [picture, lost, side] of [[dusk, '#008080', true], [portrait, '#8080c8', false]] as const) {
		const [text, accent] = [wear(picture, { text: lost, accent: null }), wear(picture, { text: null, accent: lost })];
		assert.deepEqual([isPale(text.natural), text.legible.text, isPale(accent.accentShade), accent.legible.accent], [side, true, side, true], lost);
		// Each of the two goes by itself.
		const beside = wear(picture, { text: side ? '#ffffff' : '#000000', accent: lost });
		assert.deepEqual([isPale(beside.natural), isPale(beside.accentShade), beside.legible.text, beside.legible.accent], [!side, side, true, true], lost);
		const both = wear(picture, { text: lost, accent: lost });
		assert.deepEqual([isPale(both.natural), isPale(both.accentShade), both.legible.text, both.legible.accent], [side, side, true, true], lost);
		// Without a shadow there is none to change, and what goes with one side stays there.
		assert.equal(isPale(wear(picture, { text: lost, accent: null }, { halo: null }).natural), !side, lost);
	}
	for (const color of middle.slice(1)) assert.deepEqual([isPale(wear(dusk, { text: color, accent: null }).natural), wear(dusk, { text: color, accent: null }).legible.text], [false, true], color);
});

void test('a draft leaves the outline of a chosen colour as it is, also where the finished drawing will change it', () => {
	const dusk = strip(['#2b1a40', '#6a4478', '#b0506a', '#3b2a55', '#c8705a']);
	const teal = hexToRgb('#008080');
	const finish: GlassFinish = { blur: 0, veil: 0.12, tint: null, highlight: 0.9, shadow: 0.6, depth: 0.7, halo: HALO, adapt: true, dark: true, ...USUAL_THEME.dark, ratio: 4.5, marks: 3, spared: 0.05, own: { text: teal, accent: teal, exact: true } };
	const mood = moodOf(pictureOf(1, 1, () => hexToRgb('#6a4478')), [{ x: 0, y: 0, width: 1, height: 1 }]);
	const settled = dressPage(dusk, finish, mood);
	assert.deepEqual(settled.sides, { text: false, accent: false, glass: true, fitted: AS_CHOSEN }, 'teal would be lost in a dark outline there');
	for (const [text, accent] of [[true, true], [true, false], [false, true]] as const) {
		const sides = { text, accent, glass: true, fitted: AS_CHOSEN };
		const draft = dressPage(dusk, finish, mood, sides);
		assert.deepEqual(draft.sides, sides);
		assert.deepEqual([luminance(draft.page.natural) < 0.18, luminance(draft.page.accentShade) < 0.18], [sides.text, sides.accent]);
		assert.deepEqual([draft.usual.page, draft.deep], [settled.usual.page, settled.deep], 'the glass has no part in it');
	}
	// What it is told about one colour does not matter where only the other is chosen.
	const alone = dressPage(dusk, { ...finish, own: { text: teal, accent: null, exact: true } }, mood, { text: false, accent: true, glass: true, fitted: AS_CHOSEN });
	assert.deepEqual(alone.page, dressPage(dusk, { ...finish, own: { text: teal, accent: null, exact: true } }, mood).page);
	assert.equal(dressPage(dusk, { ...finish, own: { text: null, accent: null, exact: true } }, mood, { text: false, accent: false, glass: true, fitted: AS_CHOSEN }).sides, null);
	// What was found on glass that has turned since then says nothing about it.
	for (const text of [true, false]) assert.deepEqual(dressPage(dusk, finish, mood, { text, accent: true, glass: false, fitted: AS_CHOSEN }), settled);
});

void test('a chosen colour that would be lost gets lighter or darker in its own hue, and never an outline of the other kind', () => {
	const pages = {
		night: ['#0b1030', '#1c1840', '#301c48', '#05081a', '#242050'],
		bright: ['#fdfdfe', '#e8eaf2', '#f2d8d4', '#c8d4ea', '#ffffff'],
		dusk: ['#2b1a40', '#6a4478', '#b0506a', '#3b2a55', '#c8705a'],
		portrait: ['#fdfdfe', '#e8eaf2', '#8a5a62', '#c8d4ea', '#3a4a80'],
	};
	const lightness = (color: Rgb): number => rgbToOklch(color).l;
	const [kept, moved] = [new Set<string>(), new Set<string>()];
	for (const [name, colors] of Object.entries(pages)) {
		const mood = moodOf(pictureOf(colors.length, 1, (x) => hexToRgb(colors[x] ?? '#000000')), [{ x: 0, y: 0, width: colors.length, height: 1 }]);
		for (const [halo, tint, ratio] of [HALO, null].flatMap((halo) => [null, hexToRgb('#7a4fd0')].flatMap((tint) => [0, 4.5, 7].map((ratio) => [halo, tint, ratio] as const)))) {
			const finish: GlassFinish = { blur: 0, veil: 0.12, tint, highlight: 0.9, shadow: 0.6, depth: 0.7, halo, adapt: true, dark: true, ...USUAL_THEME.dark, ratio, marks: ratio && 3, spared: 0.05 };
			const usual = dressPage(strip(colors), finish, mood);
			for (const hex of ['#073283', '#6693e5', '#ffffff', '#000000', '#8b0000', '#ffd060', '#d4527a', '#2e8b57', '#808080']) {
				const said = `${name} ${halo ? 'with' : 'without'} shadow, ${tint ? 'tinted' : 'plain'}, ${ratio}, ${hex}`;
				const asked = hexToRgb(hex);
				const { needs, page, sides, deep } = dressPage(strip(colors), { ...finish, own: { text: asked, accent: asked, exact: false } }, mood);
				assert.deepEqual([page.natural, page.accentShade, needs.dark, deep], [usual.page.natural, usual.page.natural, usual.needs.dark, usual.deep], `${said}: the shadow is that of the glass`);
				assert.deepEqual([page.color, page.strength, page.relief], [usual.page.color, usual.page.strength, usual.page.relief], `${said}: and so is the glass`);
				for (const [ink, isFitted] of [[needs.text, sides?.fitted.text], [page.heading, sides?.fitted.accent]] as const) {
					if (halo && !tint && ratio === 4.5) (isFitted ? moved : kept).add(`${name} ${hex}`);
					if (!isFitted) {
						assert.equal(rgbToHex(ink), hex, `${said}: as it was chosen`);
						continue;
					}
					// Towards the text of the page, and not beyond it. Grey stays grey, and any other colour keeps its hue.
					const [from, to, end] = [asked, ink, usual.needs.text].map(lightness) as [number, number, number];
					assert.ok(needs.dark ? to >= from - 0.01 && to <= Math.max(from, end) + 0.01 : to <= from + 0.01 && to >= Math.min(from, end) - 0.01, `${said}: ${rgbToHex(ink)}`);
					const [before, after] = [rgbToOklch(asked), rgbToOklch(ink)];
					if (after.c > 0.04) assert.ok(Math.abs(Math.sin((after.h - before.h) / 2)) < 0.05, `${said}: ${rgbToHex(ink)} has another hue`);
					assert.ok(after.c <= (needs.dark ? before.c : Math.max(before.c, accentChroma(before.c))) + 0.01, `${said}: ${rgbToHex(ink)} is no more vivid than the headings of a page can be`);
				}
				if (halo) assert.deepEqual(page.legible, { text: true, accent: true }, `${said}: it reads`);
			}
		}
	}
	// Navy headings looked like stickers on the night. The blue of the text beside them read as it was.
	const both = ['#073283', '#6693e5', '#ffffff', '#000000'].flatMap((hex) => ['night', 'bright'].map((name) => [`${name} ${hex}`, kept.has(`${name} ${hex}`), moved.has(`${name} ${hex}`)]));
	assert.deepEqual(both, [
		['night #073283', false, true],
		['bright #073283', true, false],
		['night #6693e5', true, false],
		['bright #6693e5', false, true],
		['night #ffffff', true, false],
		['bright #ffffff', false, true],
		['night #000000', false, true],
		['bright #000000', true, false],
	]);
});

void test('what a chosen colour needs of an outline is seen only where the wallpaper has its colour anyway', () => {
	const dressed = (colors: readonly string[], hex: string, ratio: number, halo: typeof HALO | null = HALO): ReturnType<typeof dressPage> => {
		const mood = moodOf(pictureOf(colors.length, 1, (x) => hexToRgb(colors[x] ?? '#000000')), [{ x: 0, y: 0, width: colors.length, height: 1 }]);
		const own = { text: hexToRgb(hex), accent: hexToRgb(hex), exact: false };
		return dressPage(strip(colors), { blur: 0, veil: halo ? 0.12 : 0.62, tint: null, highlight: 0.9, shadow: 0.6, depth: 0.7, halo, adapt: true, dark: true, ...USUAL_THEME.dark, ratio, marks: ratio && 3, spared: 0.05, own }, mood);
	};
	const [dusk, portrait] = [['#2b1a40', '#6a4478', '#b0506a', '#3b2a55', '#c8705a'], ['#fdfdfe', '#e8eaf2', '#8a5a62', '#c8d4ea', '#3a4a80']];
	for (const colors of [dusk, portrait]) {
		for (const hex of ['#6693e5', '#073283', '#c2185b', '#2e8b57', '#ffd060', '#808080']) {
			const { page } = dressed(colors, hex, 4.5);
			assert.ok(page.halo <= 1 && page.linkHalo <= 1, `${hex} on ${colors[0]}: ${page.halo} and ${page.linkHalo}`);
		}
	}
	// Someone who asks for more gets it, for colours of their own as for all others.
	for (const colors of [dusk, portrait]) {
		for (const hex of ['#6693e5', '#c2185b', '#2e8b57']) {
			const { needs, page } = dressed(colors, hex, 7);
			const on: OnVeil = { lift: needs.lift, dim: needs.dim, cover: haloCover(HALO.text, page.halo), shade: page.natural };
			const reached = colors.map((color) => contrast(needs.text, behindText(hexToRgb(color), page.color, page.strength, on, page.relief)));
			assert.ok(Math.min(...reached) > 6.9, `${hex} on ${colors[0]}: ${Math.min(...reached).toFixed(2)}`);
		}
	}
	// On black a green reads by itself, though it is no lighter than the shadow of the glass by as much as elsewhere.
	const black = dressed(['#000000', '#050506'], '#0fa04c', 4.5);
	assert.deepEqual([rgbToHex(black.needs.text), black.sides?.fitted.text], ['#0fa04c', false]);
	// Without a guard the shadow is there in full. White that reads by itself on teal would drown in one that is nearly white.
	const teal = dressed(['#37888f'], '#ffffff', 0);
	assert.ok(teal.deep || rgbToHex(teal.needs.text) !== '#ffffff', 'white on pale glass');
	assert.deepEqual(teal.page.legible, { text: true, accent: true });
	// And without a shadow the glass alone has to do, whatever the guard asks for.
	const bare = dressed(dusk, '#c2185b', 4.5, null);
	const reached = dusk.map((color) => contrast(bare.needs.text, behindText(hexToRgb(color), bare.page.color, bare.page.strength, { lift: bare.needs.lift, dim: bare.needs.dim, cover: 0, shade: bare.page.natural }, bare.page.relief)));
	assert.ok(Math.min(...reached) > 4.4, `${rgbToHex(bare.needs.text)} ${Math.min(...reached).toFixed(2)}`);
	// Without a guard the few stars of a night do not make a colour one that cannot be read.
	const stars = [...Array.from({ length: 120 }, (_, index) => (index % 2 ? '#0b1030' : '#1c1840')), '#ffffff'];
	assert.deepEqual(dressed(stars, '#073283', 0).page.legible, { text: true, accent: true });
	// A pastel stays a colour when it has to get dark.
	const pink = rgbToOklch(dressed(['#fdfdfe', '#ffffff', '#f2d8d4'], '#ffd8e4', 4.5).needs.text);
	assert.ok(pink.l < 0.55 && pink.c > rgbToOklch(hexToRgb('#ffd8e4')).c + 0.01, `${pink.l.toFixed(2)} ${pink.c.toFixed(3)}`);
});

void test('a chosen blue is the same all over a window, and stays that when the piece of night behind the page changes', () => {
	/** So many of a hundred spots are as bright as the moon. */
	const night = (bright: number): string[] => Array.from({ length: 100 }, (_, index) => (index < bright ? '#f4f1e4' : (['#0b1030', '#1c1840', '#301c48', '#141a3c', '#242050'][index % 5] ?? '')));
	const on = (colors: readonly string[], ratio: number, more: Parameters<typeof dressPage>[4] = {}): ReturnType<typeof dressPage> => {
		const mood = moodOf(pictureOf(colors.length, 1, (x) => hexToRgb(colors[x] ?? '#000000')), [{ x: 0, y: 0, width: colors.length, height: 1 }]);
		const own = { text: hexToRgb('#6693e5'), accent: null, exact: false };
		return dressPage(strip(colors), { blur: 0, veil: 0.12, tint: null, highlight: 0.9, shadow: 0.6, depth: 0.7, halo: HALO, adapt: true, dark: true, ...USUAL_THEME.dark, ratio, marks: 3, spared: 0.05, own }, mood, null, more);
	};
	for (const ratio of [3, 4.5]) assert.equal(rgbToHex(on(night(3), ratio).needs.text), '#6693e5', String(ratio));
	// With more and more moon there comes a point where it has to change. It does so later on the way there than on the way back.
	const turns = (wasFitted: boolean): number => Array.from({ length: 30 }, (_, bright) => bright).findIndex((bright) => on(night(bright), 4.5, { wasFitted: { text: wasFitted, accent: false } }).sides?.fitted.text === true);
	assert.ok(turns(false) > turns(true) && turns(true) > 0, `${turns(false)} and ${turns(true)}`);
	// Around the page it has the shade that it has there, unless the glass is of the other kind.
	const shade = { text: hexToRgb('#94baff'), accent: hexToRgb('#ffffff') };
	const mood = moodOf(pictureOf(1, 1, () => hexToRgb('#141a3c')), [{ x: 0, y: 0, width: 1, height: 1 }]);
	assert.equal(rgbToHex(on(night(3), 4.5, { lead: { mood, dark: true, own: { ...shade, dark: true } } }).needs.text), '#94baff');
	assert.equal(rgbToHex(on(night(3), 4.5, { lead: { mood, dark: true, own: { ...shade, dark: false } } }).needs.text), '#6693e5');
	// The same shade is not another one, whoever has found it.
	assert.equal(on(night(3), 4.5, { lead: { mood, dark: true, own: { text: hexToRgb('#6693e5'), accent: null, dark: true } } }).sides?.fitted.text, false);
	// Where it would be lost, it goes on from there. Without a shadow of the text that happens on glass that is not much brighter.
	const [dim, glow] = [['#0b1030', '#141a3c'], ['#0b1030', '#141a3c', '#5a78b4']].map((colors) => (text: string): ReturnType<typeof dressPage> => {
		const around = moodOf(pictureOf(colors.length, 1, (x) => hexToRgb(colors[x] ?? '#000000')), [{ x: 0, y: 0, width: colors.length, height: 1 }]);
		const own = { text: hexToRgb('#6693e5'), accent: null, exact: false };
		const finish = { blur: 0, veil: 0.12, tint: null, highlight: 0.9, shadow: 0.6, depth: 0.7, halo: null, adapt: true, dark: true, ...USUAL_THEME.dark, ratio: 4.5, marks: 3, spared: 0.05, own };
		return dressPage(strip(colors), finish, around, null, { lead: { mood: around, dark: true, own: { text: hexToRgb(text), accent: null, dark: true } } });
	});
	assert.equal(rgbToHex(dim?.('#6693e5').needs.text ?? hexToRgb('#000000')), '#6693e5');
	const lost = glow?.('#6693e5');
	assert.ok(lost && rgbToHex(lost.needs.text) !== '#6693e5' && lost.page.legible.text, rgbToHex(lost?.needs.text ?? hexToRgb('#000000')));
});

void test('while something is dragged, a chosen colour stays as it is, or stays fitted', () => {
	const colors = ['#0b1030', '#1c1840', '#301c48', '#05081a', '#242050'];
	const [night, mood] = [strip(colors), moodOf(pictureOf(colors.length, 1, (x) => hexToRgb(colors[x] ?? '#000000')), [{ x: 0, y: 0, width: colors.length, height: 1 }])];
	const finish: GlassFinish = { blur: 0, veil: 0.12, tint: null, highlight: 0.9, shadow: 0.6, depth: 0.7, halo: HALO, adapt: true, dark: true, ...USUAL_THEME.dark, ratio: 4.5, marks: 3, spared: 0.05 };
	const [navy, sky] = [hexToRgb('#073283'), hexToRgb('#6693e5')];
	const own = { text: sky, accent: navy, exact: false };
	const settled = dressPage(night, { ...finish, own }, mood);
	assert.deepEqual(settled.sides?.fitted, { text: false, accent: true });
	assert.deepEqual(dressPage(night, { ...finish, own }, mood, settled.sides), settled);
	// Told the opposite, both do that for as long as the drag goes on, and the finished drawing settles it.
	const other = dressPage(night, { ...finish, own }, mood, { text: true, accent: true, glass: true, fitted: { text: true, accent: false } });
	assert.deepEqual(other.sides?.fitted, { text: true, accent: false });
	assert.ok(rgbToOklch(other.needs.text).l > rgbToOklch(sky).l + 0.03);
	assert.deepEqual(other.page.heading, navy);
	// Not on glass that has turned since.
	assert.deepEqual(dressPage(night, { ...finish, own }, mood, { text: false, accent: false, glass: false, fitted: { text: true, accent: false } }), settled);
});

void test('the capsules of one title bar show a chosen colour together, or none of them does', () => {
	const bright = ['#fdfdfe', '#e8eaf2', '#f2d8d4', '#c8d4ea', '#ffffff'];
	const picture = pictureOf(bright.length, 1, (x) => hexToRgb(bright[x] ?? '#000000'));
	const mood = moodOf(picture, [{ x: 0, y: 0, width: bright.length, height: 1 }]);
	const finish: GlassFinish = { blur: 0, veil: 0.12, tint: null, highlight: 0.9, shadow: 0.6, depth: 0.7, halo: HALO, adapt: true, dark: true, ...USUAL_THEME.dark, ratio: 4.5, marks: 3, spared: 0.05 };
	let [together, apart] = [0, 0];
	// White paper behind one of them, dark hair behind another, a cheek behind the third. Then a calm part of the picture.
	for (const colors of [['#ffffff', '#5a2030', '#d8a8a0'], ['#ffffff', '#f2d8d4', '#c8d4ea']]) {
		const places = colors.map((color) => strip([color]));
		for (const hex of ['#ffffff', '#d4527a', '#1a237e', '#808080', '#8b0000', '#000000', '#14233f']) {
			const { needs, usual } = dressPage(strip(bright), { ...finish, own: { text: hexToRgb(hex), accent: null, exact: true } }, mood);
			const plain = capsuleVeils(places, usual.needs, usual.page);
			const own = capsulesInOwn(places, plain, needs);
			const alone = plain.map((veil, index) => capsuleInOwn(places[index] ?? strip(bright), veil, needs).turned);
			assert.equal(own === null, alone.some(Boolean), hex);
			own?.forEach((veil, index) => assert.deepEqual([veil.color, veil.strength, veil.turned, rgbToHex(veil.ink)], [plain[index]?.color, plain[index]?.strength, false, hex], hex));
			if (new Set(alone).size > 1) apart += 1;
			if (own) together += 1;
		}
	}
	assert.ok(apart > 0 && together > 0, `${apart} would fall apart, ${together} show the colour`);
});

void test('without a shadow, headings do not follow a text that cannot be read', () => {
	const bright = ['#fdfdfe', '#e8eaf2', '#f2d8d4', '#c8d4ea', '#ffffff'];
	const picture = pictureOf(bright.length, 1, (x) => hexToRgb(bright[x] ?? '#000000'));
	const mood = moodOf(picture, [{ x: 0, y: 0, width: bright.length, height: 1 }]);
	const finish: GlassFinish = { blur: 0, veil: 0.12, tint: null, highlight: 0.9, shadow: 0.6, depth: 0.7, halo: null, adapt: true, dark: true, ...USUAL_THEME.dark, ratio: 4.5, marks: 3, spared: 0.05 };
	const usual = dressPage(strip(bright), finish, mood).page;
	const { page } = dressPage(strip(bright), { ...finish, own: { text: hexToRgb('#ffffff'), accent: null, exact: true } }, mood);
	assert.equal(page.legible.text, false);
	assert.deepEqual([page.heading, page.link], [usual.heading, usual.link]);
	assert.deepEqual(page.accentShade, usual.accentShade, 'the tick in a box lies on their colour');
	const gold = dressPage(strip(bright), { ...finish, own: { text: hexToRgb('#ffffff'), accent: hexToRgb('#ffd060'), exact: true } }, mood).page;
	assert.equal(rgbToHex(gold.heading), '#ffd060', 'a colour of its own stays');
});

void test('the shadow of a colour of the user\'s own is as strong as it has to be, and says when that is not enough', () => {
	const bright = ['#fdfdfe', '#e8eaf2', '#f2d8d4', '#c8d4ea', '#ffffff'];
	const [behind, picture] = [strip(bright), pictureOf(bright.length, 1, (x) => hexToRgb(bright[x] ?? '#000000'))];
	const mood = moodOf(picture, [{ x: 0, y: 0, width: bright.length, height: 1 }]);
	const finish: GlassFinish = { blur: 0, veil: 0.12, tint: null, highlight: 0.9, shadow: 0.6, depth: 0.7, halo: HALO, adapt: true, dark: true, ...USUAL_THEME.dark, ratio: 4.5, marks: 3, spared: 0.05 };
	const wear = (text: string | null, accent: string | null = null, change: Partial<GlassFinish> = {}): PageVeil => dressPage(behind, { ...finish, ...change, own: { text: text === null ? null : hexToRgb(text), accent: accent === null ? null : hexToRgb(accent), exact: true } }, mood).page;
	const [navy, white] = [wear('#14233f'), wear('#ffffff')];
	assert.ok(navy.halo <= 0.3 && navy.legible.text, 'dark blue reads on a bright picture by itself');
	assert.ok(white.halo > 0.7 && white.legible.text, `white needs a strong dark outline there: ${white.halo}`);
	assert.deepEqual(wear('#ffffff', null, { halo: null }).legible, { text: false, accent: true }, 'and without one it does not read');
	assert.equal(wear('#14233f', null, { halo: null }).legible.text, true);
	// Without a guard the shadow is simply there, but in a colour that goes with the letters all the same.
	const free = wear('#ffffff', null, { ratio: 0, marks: 0 });
	assert.deepEqual([free.halo, free.legible.text, luminance(free.natural) < 0.18], [1, true, true]);
	assert.deepEqual(wear('#ffffff', '#ffe070', { ratio: 0, marks: 0, halo: null }).legible, { text: false, accent: false });
	assert.deepEqual(wear('#14233f', '#7a1f3d', { ratio: 0, marks: 0, halo: null }).legible, { text: true, accent: true });
	// Headings and links are asked by themselves.
	const headings = wear(null, '#ffe070');
	assert.deepEqual([rgbToHex(headings.heading), rgbToHex(headings.link)], ['#ffe070', '#ffe070']);
	assert.ok(luminance(headings.accentShade) < 0.18 && luminance(headings.natural) > 0.5, 'a dark shadow around them, and a pale one around the text');
	assert.ok(headings.linkHalo > headings.halo && headings.large <= headings.linkHalo);
	const plum = wear(null, '#7a1f3d');
	assert.deepEqual(plum.accentShade, plum.natural);
	assert.ok(plum.linkHalo <= 0.5);
	assert.equal(wear(null, '#ffe070', { halo: null }).legible.accent, false);
	// The text itself is as it is without them.
	const plain = wear(null);
	for (const page of [headings, plum]) assert.deepEqual([page.halo, page.strength, page.color, page.natural, page.plate], [plain.halo, plain.strength, plain.color, plain.natural, plain.plate]);
});

void test('with the colours of the theme, one of the user\'s own still has a shadow that goes with it', () => {
	const night = strip(['#0b1030', '#1c1840', '#301c48', '#05081a', '#242050']);
	const finish: GlassFinish = { blur: 0, veil: 0.12, tint: null, highlight: 0.9, shadow: 0.6, depth: 0.7, halo: HALO, adapt: false, dark: true, ...USUAL_THEME.dark, ratio: 4.5, marks: 3, spared: 0.05 };
	const { needs, page } = dressPage(night, { ...finish, own: { text: null, accent: hexToRgb('#101820'), exact: true } }, null);
	assert.deepEqual(needs.text, finish.text);
	assert.equal(rgbToHex(page.heading), '#101820');
	assert.ok(luminance(page.accentShade) > 0.5 && luminance(page.natural) < 0.1);
	assert.deepEqual(dressPage(night, { ...finish, own: { text: null, accent: hexToRgb('#ffd0a0'), exact: true } }, null).page.accentShade, page.natural);
});

void test('for a chosen colour, glass is as deep as what it shows, and not as the theme', () => {
	const [bright, night] = [strip(['#fdfdfe', '#e8eaf2', '#f2d8d4', '#c8d4ea', '#ffffff']), strip(['#0b1030', '#1c1840', '#301c48', '#05081a', '#242050'])];
	const finish: GlassFinish = { blur: 0, veil: 0.12, tint: null, highlight: 0.9, shadow: 0.6, depth: 0.7, halo: HALO, adapt: false, dark: true, ...USUAL_THEME.dark, ratio: 4.5, marks: 3, spared: 0.05 };
	const rose = hexToRgb('#d4527a');
	for (const theme of ['dark', 'light'] as const) {
		const own = { ...finish, dark: theme === 'dark', ...USUAL_THEME[theme] };
		// Its text brings a shadow along, so a thin veil in its colour leaves a picture as it is.
		const [day, dusk] = [bright, night].map((behind) => dressPage(behind, { ...own, own: { text: rose, accent: null, exact: true } }, null));
		assert.deepEqual([day?.deep, dusk?.deep], [false, true], theme);
		assert.ok(day && luminance(day.page.natural) > 0.5, `${theme}: a rose has a pale outline on a bright picture`);
		// Solid glass is that of the theme on any picture.
		for (const behind of [bright, night]) assert.equal(dressPage(behind, { ...own, veil: 0.95, own: { text: rose, accent: null, exact: true } }, null).deep, own.dark, `${theme}, solid`);
		// Without a colour of the user's own, cards go with the text, whatever is behind them.
		for (const behind of [bright, night]) assert.equal(dressPage(behind, own, null).deep, own.dark, `${theme}, nothing chosen`);
	}
});

void test('headings and links keep as much of the accent as reads', () => {
	const wallpaper = strip(['#2b1a40', '#b0506a', '#f2b070']);
	for (const [dark, text, wanted, firm, paper] of [[true, '#fff0ea', '#ffcfba', '#ffece4', '#391629'], [false, '#0d1828', '#0b5093', '#00224d', '#f8f6fa']] as const) {
		for (const [ratio, marks] of [[3, 2], [4.5, 3], [7, 4.5]] as const) {
			const accent = { wanted: hexToRgb(wanted), firm: hexToRgb(firm) };
			const needs = { dark, text: hexToRgb(text), background: hexToRgb(paper), paper: hexToRgb(paper), accent, ratio, marks, tint: null, veil: 0.12, halo: HALO, lift: 0, dim: 0 };
			const veil = veilFor(wallpaper, needs);
			assert.deepEqual([veil.natural, veil.color], [needs.paper, needs.paper]);
			const least = (ink: Rgb, cover: number): number =>
				Math.min(...['#2b1a40', '#b0506a', '#f2b070'].map((picture) => contrast(ink, behindText(hexToRgb(picture), veil.color, veil.strength, { lift: 0, dim: 0, cover, shade: veil.natural }, veil.relief))));
			const [heading, link] = [least(veil.heading, haloCover(HALO.heading, veil.large)), least(veil.link, haloCover(HALO.text, veil.halo))];
			// It gets as dark or as light as the text before it gives up its colour.
			if (ratio >= 4.5) for (const shown of [veil.heading, veil.link]) assert.ok(rgbToOklch(shown).c >= rgbToOklch(accent.firm).c - 1e-3, `${ratio}: ${rgbToHex(shown)}`);
			assert.ok(heading >= Math.max(3, ratio / 1.5) - 0.05, `heading at ${ratio}: ${heading.toFixed(2)}`);
			assert.ok(link >= Math.max(3, ratio * 0.8) - 0.05, `link at ${ratio}: ${link.toFixed(2)}`);
			// What is left of it lies between the accent and the colour of the text. At the lowest level text is held to 3 itself, so a link can hardly differ there.
			for (const [name, shown, some] of [['heading', veil.heading, 0.2], ['link', veil.link, ratio > 3 ? 0.2 : 0]] as const) {
				const share = (shown.b - needs.text.b) / (accent.wanted.b - needs.text.b);
				assert.ok(share >= some && share <= 1 + 1e-9, `${name} at ${ratio}: ${share.toFixed(2)}`);
			}
			// An accent that takes all the shadow there is would leave headings the heavy outline of small text.
			assert.ok(veil.halo < 0.5 || veil.large < veil.halo, `at ${ratio}: ${veil.large} of ${veil.halo}`);
		}
	}
});

void test('capsules weigh the two inks of the wallpaper where the page has them', () => {
	const other = { text: hexToRgb('#18273a'), paper: hexToRgb('#f8f6fa') };
	const needs = { dark: true, text: hexToRgb('#ebf5ff'), background: hexToRgb('#002839'), paper: hexToRgb('#002839'), other, ratio: 4.5, marks: 3, tint: null, veil: 0.12, halo: HALO, lift: 0, dim: 0 };
	const page = veilFor(strip(['#2f6fc4', '#1d4d28']), needs);
	const [cloud, night] = [capsuleVeil(strip(['#f4f4f4', '#ffffff']), needs, page), capsuleVeil(strip(['#0a0d20', '#141b4d']), needs, page)];
	assert.deepEqual([cloud.turned, cloud.color, cloud.natural, cloud.ink], [true, other.paper, other.paper, other.text]);
	assert.deepEqual([night.turned, night.color, night.natural], [false, needs.paper, needs.paper]);
});
