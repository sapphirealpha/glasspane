import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { App } from 'obsidian';
import { hiddenPicture, showsDark, shownGlass, withHidden, withShown } from '../src/pages/dark-picture';
import { NO_FACTS, NO_GLASS, allTags, factsOf, readFacts } from '../src/pages/page-facts';
import { followRename, ruleFor, saysNothingNew, sharedRule, styleNamed, stylesAmong } from '../src/pages/page-rules';
import { defaultLook, defaultPageGlass, ruleId, type PageGlass, type PagePicture, type PageRule, type PageRuleKind } from '../src/settings/model';
import { sanitizeData, sanitizePageGlass, sanitizeTag } from '../src/settings/sanitize';
import { exportLook, exportStyle, importLook, importStyle } from '../src/settings/transfer';

const rule = (kind: PageRuleKind, path: string, glass: Partial<PageGlass> = {}): PageRule => ({ id: `${kind}-${path.toLowerCase().replace(/[^a-z0-9]/g, '-')}`, kind, path, glass: { ...defaultPageGlass(), ...glass } });
const night: PagePicture = { image: 'pics/night.png', zoom: 150, focusX: 10, focusY: 20 };
const withNight: PageGlass = { ...defaultPageGlass(), source: 'image', image: 'pics/day.png', zoom: 120, focusX: 30, focusY: 40, dark: night };

void test('the note itself comes first, then its property, its tag, its folder, and all notes last', () => {
	const [note, style, tag, folder, all] = [rule('note', 'a/b.md'), rule('style', 'Night'), rule('tag', 'diary'), rule('folder', 'a'), rule('vault', '')];
	const facts = readFacts('Night', ['#diary']);
	const order = [note, style, tag, folder, all];
	for (let gone = 0; gone <= order.length; gone++) {
		const left = order.slice(gone);
		// Whatever the order in which they were made.
		for (const rules of [left, [...left].reverse()]) assert.equal(ruleFor(rules, 'a/b.md', facts), left[0] ?? null, String(gone));
	}
	// Neither a style nor a tag is about a note that says nothing of them.
	assert.equal(ruleFor([style, tag], 'a/b.md'), null);
});

void test('a tag has the notes of the tags under it, and the longer one wins', () => {
	const [diary, year] = [rule('tag', 'diary'), rule('tag', 'diary/2026')];
	const at = (...tags: string[]): PageRule | null => ruleFor([diary, year], 'x.md', readFacts(undefined, tags));
	assert.equal(at('#diary'), diary);
	assert.equal(at('#diary/2026/may'), year);
	assert.equal(at('#Diary/2025'), diary);
	for (const other of ['#diary2', '#my/diary', '#dia']) assert.equal(at(other), null, other);
	// Of two that say as much the first in the list.
	const [one, two] = [rule('tag', 'aa'), rule('tag', 'bb')];
	assert.equal(ruleFor([one, two], 'x.md', readFacts(undefined, ['#bb', '#aa'])), one);
});

void test('a property names a style, says that there is no glass, or says nothing', () => {
	const [style, other, all] = [rule('style', 'My Night'), rule('style', 'my night'), rule('vault', '')];
	const at = (value: unknown, rules = [all, style]): PageRule | null => ruleFor(rules, 'x.md', readFacts(value, []));
	assert.equal(at('My Night'), style);
	assert.equal(at('  my   NIGHT '), style);
	// Both can be there, and then capital letters count.
	assert.equal(at('my night', [all, style, other]), other);
	assert.equal(styleNamed([style, other], 'MY NIGHT'), style);
	for (const none of ['none', 'None', false]) assert.equal(at(none), null, String(none));
	// A style of that name is what somebody has made.
	assert.equal(at(NO_GLASS, [all, rule('style', 'None')])?.path, 'None');
	for (const nothing of ['no such style', '', ' ', null, undefined, true, ['My Night'], {}]) assert.equal(at(nothing), all, JSON.stringify(nothing));
	assert.equal(at(2026, [all, rule('style', '2026')])?.path, '2026');
});

void test('what a page would show without its own glass goes by the same order', () => {
	const [note, style, all] = [rule('note', 'x.md', { blur: 3 }), rule('style', 'S', { blur: 3 }), rule('vault', '', { blur: 9 })];
	const facts = readFacts('S', []);
	assert.equal(sharedRule([note, style, all], note, facts), style);
	assert.equal(saysNothingNew([note, style, all], note, facts), true);
	assert.equal(saysNothingNew([note, style, all], note), false);
	// These are about no single place, so nothing else is under them.
	for (const kind of ['tag', 'style', 'vault'] as const) assert.equal(sharedRule([rule(kind, 'x'), all], rule(kind, 'x')), null, kind);
	assert.deepEqual(stylesAmong([note, style, all]), [style]);
});

void test('the app tells what a note says about itself', () => {
	const files: Record<string, unknown> = { 'a.md': { frontmatter: { title: 'A', Glass: 'S' }, tags: ['#one', '#two/three/'] }, 'b.md': { tags: ['#Two/four', '#one'] }, 'c.md': null };
	const app = { vault: { getFileByPath: (path: string) => (path in files ? { path } : null), getMarkdownFiles: () => Object.keys(files).map((path) => ({ path })) }, metadataCache: { getFileCache: ({ path }: { path: string }) => files[path] } } as unknown as App;
	assert.deepEqual(factsOf(app, 'a.md'), { style: 'S', tags: ['one', 'two/three'] });
	for (const path of ['c.md', 'gone.md', '']) assert.equal(factsOf(app, path), NO_FACTS, path);
	assert.deepEqual(allTags(app), ['one', 'two', 'Two/four', 'two/three']);
});

void test('tags and styles from a file are checked by what they are', () => {
	assert.deepEqual(['diary', '#diary/2026', '日記', 'a b', 'a#b', 'a//b', '', 7].map(sanitizeTag), ['diary', 'diary/2026', '日記', '', '', '', '', '']);
	const glass = defaultPageGlass();
	const { pages } = sanitizeData({ pages: [{ id: 'a', kind: 'tag', path: '#diary', glass }, { id: 'b', kind: 'style', path: ' My  style ', glass }, { id: 'c', kind: 'style', path: '', glass }, { id: 'd', kind: 'style', path: 'My style', glass }, { id: 'e', kind: 'tag', path: 'a b', glass }] });
	assert.deepEqual(pages.map(({ kind, path }) => [kind, path]), [['tag', 'diary'], ['style', 'My style']]);
});

void test('names of tags and styles do not go along with files, but their pictures do', () => {
	const rules = [rule('tag', 'pics', withNight), rule('style', 'pics', withNight), rule('folder', 'pics')];
	const after = followRename(rules, 'pics', 'media');
	assert.deepEqual(after.map(({ path }) => path), ['pics', 'pics', 'media']);
	for (const { glass } of after.slice(0, 2)) assert.deepEqual([glass.image, glass.dark?.image], ['media/day.png', 'media/night.png']);
	assert.equal(followRename(rules, 'other', 'x'), rules);
	const one = followRename([rule('style', 'S', withNight)], 'pics/night.png', 'dusk.png')[0]?.glass;
	assert.deepEqual(one, { ...withNight, dark: { ...night, image: 'dusk.png' } });
});

void test('dark mode has a picture of its own, with its own place and size', () => {
	assert.equal(shownGlass(withNight, false), withNight);
	assert.deepEqual(shownGlass(withNight, true), { ...withNight, ...night });
	// Without one, and with a wallpaper of the plugin, there is nothing to tell apart.
	for (const glass of [{ ...withNight, dark: null }, { ...withNight, source: 'scene' as const }]) {
		assert.equal(showsDark(glass, true), false);
		assert.equal(shownGlass(glass, true), glass);
	}
});

void test('a change to the picture goes to the one that shows, and every other change to both', () => {
	assert.deepEqual(withShown(withNight, { focusX: 77, blur: 5 }, true), { ...withNight, blur: 5, dark: { ...night, focusX: 77 } });
	assert.deepEqual(withShown(withNight, { focusX: 77, blur: 5 }, false), { ...withNight, blur: 5, focusX: 77 });
	assert.deepEqual(withShown({ ...withNight, dark: null }, { zoom: 200 }, true), { ...withNight, dark: null, zoom: 200 });
	// The dialog shows the glass in one mode and gets back what was changed there.
	for (const isDark of [true, false]) assert.deepEqual(shownGlass(withShown(withNight, { zoom: 300 }, isDark), isDark).zoom, 300);
});

void test('the picture for dark mode is checked like the other one', () => {
	assert.deepEqual(sanitizePageGlass(withNight), withNight);
	assert.equal(sanitizePageGlass({ dark: { image: '../secret.png', zoom: 200 } }).dark, null);
	assert.equal(sanitizePageGlass({ dark: 'x' }).dark, null);
	assert.deepEqual(sanitizePageGlass({ dark: { image: 'a.png', zoom: 1e9, focusX: 'x' } }).dark, { image: 'a.png', zoom: 400, focusX: 50, focusY: 50 });
});

void test('a style survives the round trip, but its pictures stay in the vault', () => {
	const glass = { ...defaultPageGlass(), scene: 'dunes' as const, blur: 7, tint: '#123456', sidebars: true };
	assert.deepEqual(importStyle(exportStyle('S', glass)), { ok: true, name: 'S', glass });
	const text = exportStyle('S', { ...glass, ...withNight, scene: 'orbs', blur: 7 });
	assert.doesNotMatch(text, /pics|night|day\.png/);
	const result = importStyle(text);
	assert.ok(result.ok);
	assert.deepEqual(result.glass, { ...defaultPageGlass(), scene: 'orbs', blur: 7 });
	// A path in a file that somebody has written by hand does not come in either.
	const byHand = importStyle(JSON.stringify({ format: 'glasspane-style', version: 1, name: '', glass: withNight }));
	assert.ok(byHand.ok && byHand.glass.image === '' && byHand.glass.dark === null && byHand.glass.source === 'scene');
});

void test('looks and styles are not taken for each other', () => {
	assert.deepEqual(importStyle(exportLook('L', defaultLook())), { ok: false, error: 'wrong-kind' });
	assert.deepEqual(importLook(exportStyle('S', defaultPageGlass())), { ok: false, error: 'wrong-kind' });
	assert.deepEqual(importStyle(JSON.stringify({ format: 'glasspane-style', version: 2, glass: {} })), { ok: false, error: 'newer-version' });
});

void test('a tag has one rule, however it is written', () => {
	const glass = defaultPageGlass();
	const { pages } = sanitizeData({ pages: [{ id: 'a', kind: 'tag', path: 'Diary', glass }, { id: 'b', kind: 'tag', path: 'diary', glass }] });
	assert.deepEqual(pages.map(({ id }) => id), ['a']);
	// The app leaves a slash that nothing follows, and a rule with it would be gone after a restart.
	assert.deepEqual(readFacts(undefined, ['#project/', '#a/b']).tags, ['project', 'a/b']);
});

void test('styles and tags come back from a version that took them for notes', () => {
	const pages = (['tag', 'style', 'note', 'folder'] as const).map((kind) => ({ ...rule(kind, `the ${kind}`.replace(kind === 'tag' ? ' ' : '', '')), id: ruleId(kind) }));
	const older = pages.map((one) => ({ ...one, kind: one.kind === 'folder' ? 'folder' : 'note' }));
	assert.deepEqual(sanitizeData({ pages: older }).pages.map(({ kind }) => kind), ['tag', 'style', 'note', 'folder']);
	assert.deepEqual(sanitizeData({ pages }).pages, pages);
});

void test('the picture that does not show can be moved as well', () => {
	const day = { image: 'pics/day.png', zoom: 120, focusX: 30, focusY: 40 };
	assert.deepEqual([hiddenPicture(withNight, false), hiddenPicture(withNight, true)], [night, day]);
	for (const glass of [{ ...withNight, dark: null }, { ...withNight, source: 'scene' as const }]) assert.equal(hiddenPicture(glass, true), null);
	const focus = { focusX: 1, focusY: 2 };
	assert.deepEqual(withHidden(withNight, focus, false), { ...withNight, dark: { ...night, ...focus } });
	assert.deepEqual(withHidden(withNight, focus, true), { ...withNight, ...focus });
});
