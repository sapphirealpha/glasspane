import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shadowBox, type GlassPanel } from '../src/pages/bake';
import { groupsOf, onlyOn } from '../src/pages/frame-panes';
import type { Box } from '../src/pages/framing';
import { capsuleOn, panelOn, type GlassPane, type PaneLayout } from '../src/pages/glass-pane';
import { near, shownArea } from '../src/pages/glass-picture';
import { leaderOf } from '../src/pages/page-rules';
import { castsOf } from '../src/pages/window-picture';
import { moodWithin, takesLightText, type Mood } from '../src/pages/palette';
import { defaultPageGlass } from '../src/settings/model';
import { sanitizePageGlass } from '../src/settings/sanitize';

/** What a page has to do with the window around it, as far as that needs no window. */

void test('the page used last has the window, and keeps it while a note without glass is in use', () => {
	assert.equal(leaderOf([], 'a', 'a'), null);
	assert.equal(leaderOf(['a', 'b'], 'b', 'a'), 'b');
	assert.equal(leaderOf(['a', 'b'], 'plain', 'b'), 'b');
	assert.equal(leaderOf(['a', 'b'], null, null), 'a');
	// Its page was closed.
	assert.equal(leaderOf(['a'], 'plain', 'b'), 'a');
	// Between two pages with the same glass a click changes nothing.
	const same = (one: string, other: string): boolean => one[0] === other[0];
	assert.equal(leaderOf(['a1', 'a2', 'b'], 'a2', 'a1', same), 'a1');
	assert.equal(leaderOf(['a1', 'a2', 'b'], 'b', 'a1', same), 'b');
	assert.equal(leaderOf(['a2', 'b'], 'a2', 'a1', same), 'a2');
});

void test('a piece of the wallpaper is shown in the size that it has, at every scale of the screen', () => {
	for (const density of [1, 1.25, 1.5, 2]) {
		for (const area of [{ x: 344.8, y: 40, width: 891.2, height: 792 }, { x: 1047.05, y: 791, width: 488.95, height: 41 }, { x: 0, y: 0, width: 0.3, height: 10 }]) {
			const shown = shownArea(area, density);
			for (const length of Object.values(shown)) assert.ok(Math.abs(length * density - Math.round(length * density)) < 1e-9, `${density}: ${length}`);
			assert.ok(shown.width > 0 && Math.abs(shown.x - area.x) <= 0.5 / density + 1e-9 && Math.abs(shown.x + shown.width - area.x - area.width) <= 1 / density);
		}
	}
	// Two that lie side by side meet without a gap.
	const [left, right] = [shownArea({ x: 44.3, y: 0, width: 300.4, height: 10 }, 1.25), shownArea({ x: 344.7, y: 0, width: 100, height: 10 }, 1.25)];
	assert.ok(Math.abs(left.x + left.width - right.x) < 1e-9);
});

void test('buttons close to each other share a capsule', () => {
	const at = (x: number, width: number, element: string): { box: Box; element: string } => ({ box: { x, y: 8, width, height: 24 }, element });
	assert.deepEqual(groupsOf([]), []);
	const groups = groupsOf([at(630, 24, 'list'), at(346, 212, 'tabs'), at(656, 36, 'toggle'), at(602, 24, 'new')]);
	assert.deepEqual(groups.map(({ elements }) => elements), [['tabs'], ['new', 'list', 'toggle']]);
	assert.deepEqual(groups[1]?.box, { x: 602, y: 8, width: 90, height: 24 });
	// In the app's own theme the button for a new tab stands right behind the tabs, and one of another height widens the group.
	const close = groupsOf([at(100, 50, 'tabs'), { box: { x: 154, y: 4, width: 20, height: 30 }, element: 'new' }]);
	assert.deepEqual(close, [{ box: { x: 100, y: 4, width: 74, height: 30 }, elements: ['tabs', 'new'] }]);
	// One that lies within another does not make the group shorter.
	assert.equal(groupsOf([at(0, 100, 'tabs'), at(20, 10, 'inside')])[0]?.box.width, 100);
});

void test('the shadow of glass that floats ends where the window does', () => {
	const whole = { width: 1000, height: 600 };
	const inside = { x: 200, y: 400, width: 500, height: 100 };
	assert.deepEqual(onlyOn(whole, inside), inside);
	assert.deepEqual(onlyOn(whole, { x: -20, y: 520, width: 700, height: 107 }), { x: 0, y: 520, width: 680, height: 80 });
	assert.deepEqual(onlyOn(whole, { x: 900, y: -5, width: 130, height: 60 }), { x: 900, y: 0, width: 100, height: 55 });
});

void test('all of a window has the same hues, and what lies around the page its side of the text unless the wallpaper there is clearly of the other kind', () => {
	const mood = (brightness: number, h: number): Mood => ({ brightness, overall: { h, c: 0.1 }, striking: { h, c: 0.2 } });
	const [whole, own] = [mood(-1, 4), mood(0.1, 1)];
	const beside = moodWithin(own, { mood: whole, dark: true });
	assert.deepEqual([beside.overall, beside.striking], [whole.overall, whole.striking]);
	assert.deepEqual(moodWithin(own, { mood: whole, dark: null }), { ...whole, brightness: own.brightness }, 'the page goes by what lies behind it');
	const side = (brightness: number, dark: boolean): boolean => takesLightText(moodWithin(mood(brightness, 1), { mood: whole, dark }), dark);
	// Around the middle it follows the page, whichever side that has.
	for (const brightness of [-0.2, -0.1, 0, 0.1]) assert.deepEqual([side(brightness, true), side(brightness, false)], [true, false], String(brightness));
	// On snow or on a night sky it does not.
	assert.deepEqual([side(1.2, true), side(-1.2, false)], [false, true]);
});

void test('a shadow falls to the right and down, as far as it can be seen', () => {
	const large = { x: 100, y: 100, width: 900, height: 700 };
	assert.equal(shadowBox(large, { shadow: 0, depth: 1 }), null);
	const [flat, deep] = [shadowBox(large, { shadow: 0.5, depth: 0 }), shadowBox(large, { shadow: 0.5, depth: 1 })];
	assert.ok(flat && deep);
	assert.ok(deep.width > flat.width && deep.x < large.x && deep.x + deep.width > large.x + large.width);
	const [above, below] = [large.y - deep.y, deep.y + deep.height - (large.y + large.height)];
	assert.ok(above > 0 && below > above + 10, `${above} above, ${below} below`);
	const capsule = shadowBox({ x: 0, y: 0, width: 200, height: 38 }, { shadow: 1, depth: 0.75 });
	assert.ok(capsule && capsule.x > -18, 'that of a capsule ends within the usual space around a page');
});

void test('a neighbour counts as far as its shadow does', () => {
	const glass = defaultPageGlass();
	const finish = { shadow: 0.65, depth: 0.75 };
	const sidebar = { x: 44, y: 0, width: 300, height: 800 };
	const tabs = (x: number, width: number): ReturnType<typeof near> => {
		const panel = capsuleOn({ x, y: 4, width, height: 32 }, glass);
		return near(panel, sidebar, shadowBox(panel, finish));
	};
	// Right beside it a capsule throws its shadow into the sidebar, and it is the same one however long the capsule is.
	assert.ok(tabs(346, 200));
	assert.deepEqual(tabs(346, 200), tabs(346, 600));
	assert.notDeepEqual(tabs(346, 200), tabs(348, 200));
	assert.equal(tabs(370, 200), null);
	const page = panelOn({ x: 362, y: 106, width: 860, height: 640 }, glass, 30);
	assert.equal(near(page, sidebar, shadowBox(page, finish))?.height, 640, 'how high it is decides how soft its shadow is');
	assert.equal(near(page, sidebar, null), null);
});

void test('a capsule is round at both ends, whichever way it lies, and its glass is thinner than that of a page', () => {
	const glass = { ...defaultPageGlass(), refraction: 100, depth: 100 };
	const [lying, standing] = [capsuleOn({ x: 0, y: 0, width: 200, height: 32 }, glass), capsuleOn({ x: 0, y: 0, width: 36, height: 400 }, glass)];
	assert.deepEqual([lying.radius, standing.radius], [16, 18]);
	const page = panelOn({ x: 0, y: 0, width: 900, height: 600 }, glass, 30);
	assert.deepEqual([page.radius, page.capsule, lying.capsule], [30, false, true]);
	assert.ok(lying.bezel < page.bezel && lying.thickness < page.thickness && lying.zoom < page.zoom && lying.zoom > 1);
});

void test('the wallpaper fills the window only where that was asked for', () => {
	assert.equal(defaultPageGlass().sidebars, false);
	assert.equal(sanitizePageGlass({}).sidebars, false, 'a file from before');
	assert.equal(sanitizePageGlass({ sidebars: 'yes' }).sidebars, false);
	assert.equal(sanitizePageGlass({ sidebars: true }).sidebars, true);
});

void test('every pane throws its shadows onto the sheet behind the window, and capsules above a page say where their strip and their note lie', () => {
	const glass = defaultPageGlass();
	const note = { x: 344, y: 40, width: 900, height: 792 };
	const strip = { ...note, height: 64 };
	const panel = panelOn({ x: 362, y: 106, width: 864, height: 708 }, glass, 30);
	const title = capsuleOn({ x: 500, y: 50, width: 300, height: 32 }, glass);
	const side = panelOn({ x: 52, y: 8, width: 284, height: 816 }, glass, 24);
	const status = capsuleOn({ x: 1300, y: 800, width: 220, height: 26 }, glass);
	const pane = (more: Partial<GlassPane> = {}): GlassPane => ({ floats: false, under: null, ...more }) as GlassPane;
	const laid = (which: GlassPane, area: Box, panels: GlassPanel[]): { pane: GlassPane; layout: PaneLayout } => ({ pane: which, layout: { area, panels, capsules: [] } });
	const page = pane();
	const header = pane({ under: page });
	const all = [laid(page, note, [panel]), laid(header, strip, [title]), laid(pane({ floats: true }), { x: 1290, y: 790, width: 246, height: 42 }, [status]), laid(pane(), { x: 44, y: 0, width: 300, height: 832 }, [side])];
	// In the order of the panes. The status bar floats, and has its shadow on its own canvas.
	assert.deepEqual(castsOf(all), [
		{ panels: [panel], strip: null },
		{ panels: [title], strip: { within: strip, note } },
		{ panels: [side], strip: null },
	]);
	// A strip without capsules throws nothing. One whose page is not on the screen is like any other pane.
	assert.deepEqual(castsOf([laid(page, note, [panel]), laid(header, strip, [])]), [{ panels: [panel], strip: null }]);
	assert.deepEqual(castsOf([laid(header, strip, [title])]), [{ panels: [title], strip: null }]);
	// The panels are handed on as they are: the sheet knows the capsules of a strip from the others by that.
	assert.equal(castsOf(all)[1]?.panels, all[1]?.layout.panels);
});
