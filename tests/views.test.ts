import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FileView, MarkdownView, type View } from 'obsidian';
import { DrawnViews, INKED_CLASS } from '../src/pages/drawn-views';
import { READY_CLASS } from '../src/pages/glass-pane';
import { turnOnMargin } from '../src/pages/margin-wheel';
import { isPage, subjectOf } from '../src/pages/page-views';

/** Which views lie on glass, and what those need that paint themselves. The views here are no more than what is asked of one. */

interface Place {
	inSidebar?: boolean;
}

function viewOf(type: string, path: string | null | undefined, { inSidebar = false }: Place = {}): View {
	const kind = type === 'markdown' ? MarkdownView : path === undefined ? Object : FileView;
	const view = new (kind as new () => object)();
	const containerEl = { closest: (selector: string) => (inSidebar && selector === '.mod-sidedock' ? {} : null) };
	return Object.assign(view, { getViewType: () => type, containerEl }, path === undefined ? {} : { file: path === null ? null : { path } }) as unknown as View;
}

void test('the views of the app go by their file, or with all notes where they have none', () => {
	assert.equal(subjectOf(viewOf('markdown', 'a/b.md')), 'a/b.md');
	assert.equal(subjectOf(viewOf('markdown', null)), '', 'its note is on the way');
	for (const type of ['bases', 'canvas', 'pdf', 'image', 'audio', 'video', 'excalidraw']) assert.equal(subjectOf(viewOf(type, `a/x.${type}`)), `a/x.${type}`, type);
	for (const type of ['empty', 'graph', 'localgraph']) assert.equal(subjectOf(viewOf(type, undefined)), '', type);
	// The local graph has a note, but it is not that note.
	assert.equal(subjectOf(viewOf('localgraph', 'a/b.md')), '');
	// Nobody knows what other plugins show, and the app loads some tabs only when they come to the front.
	for (const type of ['kanban', 'webviewer', 'file-explorer', 'constructor']) assert.equal(subjectOf(viewOf(type, 'a/b.md')), null, type);
	assert.equal(subjectOf(viewOf('bases', undefined)), null);
	// In a sidebar a note is still a note, and all else is a tool.
	assert.equal(subjectOf(viewOf('markdown', 'a.md', { inSidebar: true })), 'a.md');
	for (const type of ['localgraph', 'bases', 'empty']) assert.equal(subjectOf(viewOf(type, 'a.base', { inSidebar: true })), null, type);
	assert.deepEqual(['md', 'base', 'canvas', 'pdf', 'png', 'css'].map(isPage), [true, true, true, false, false, false]);
});

/** The body of a window, what it has on, who listens to it, and what is watched in it. */
function bodyOf(): { body: HTMLElement; own: Record<string, string>; heard: Map<string, unknown>; how: Map<string, unknown>; watched: Set<object>; report: () => void } {
	const own: Record<string, string> = {};
	const heard = new Map<string, unknown>();
	const how = new Map<string, unknown>();
	const watched = new Set<object>();
	let tell: (entries: { target: object }[]) => void = () => undefined;
	class Observer {
		constructor(callback: typeof tell) {
			tell = callback;
		}
		observe = (element: object): void => void watched.add(element);
		unobserve = (element: object): void => void watched.delete(element);
		disconnect = (): void => watched.clear();
	}
	const body = {
		ownerDocument: { defaultView: { ResizeObserver: Observer } },
		setCssProps: (props: Record<string, string>) => Object.assign(own, props),
		style: { removeProperty: (name: string) => delete own[name] },
		addEventListener: (type: string, listener: unknown, options?: unknown) => {
			heard.set(type, listener);
			how.set(type, options);
		},
		removeEventListener: (type: string, listener: unknown) => heard.get(type) === listener && heard.delete(type),
	};
	return { body: body as unknown as HTMLElement, own, heard, how, watched, report: () => tell(Array.from(watched, (target) => ({ target }))) };
}

/** A graph that looks up its colours the way the app's own does: on the body. */
function graphOn({ body, own }: ReturnType<typeof bodyOf>, colors: Record<string, string>): { view: View; seen: Record<string, string>[]; classes: Set<string>; resized: () => number } {
	const classes = new Set<string>();
	const seen: Record<string, string>[] = [];
	let count = 0;
	const content = {};
	const containerEl = {
		ownerDocument: { body },
		closest: () => null,
		querySelector: () => content,
		classList: { contains: (name: string) => classes.has(name), add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) },
		colors,
	};
	const view = { getViewType: () => 'graph', containerEl, onResize: () => (count += 1), renderer: { testCSS: () => seen.push({ ...own }) } };
	return { view: view as unknown as View, seen, classes, resized: () => count };
}

void test('a graph has the colours of its page for as long as it lies on one', () => {
	const world = globalThis as unknown as Record<string, unknown>;
	const before = world.getComputedStyle;
	world.getComputedStyle = (element: { colors: Record<string, string> }) => ({ getPropertyValue: (name: string) => element.colors[name] ?? '' });
	try {
		const main = bodyOf();
		const { body, own, heard, watched, report } = main;
		const colors = { '--graph-text': '#111826', '--graph-node': 'gray' };
		const { view, seen, classes, resized } = graphOn(main, colors);
		const views = new DrawnViews(body);
		views.update([view]);
		assert.deepEqual([seen.length, watched.size], [0, 0], 'on the ground of the theme there is nothing to do');
		classes.add(READY_CLASS);
		views.update([view]);
		assert.equal(seen.length, 1);
		assert.deepEqual([seen[0]?.['--graph-text'], seen[0]?.['--graph-node']], ['#111826', 'gray']);
		assert.deepEqual(own, {}, 'the body has them no longer than it takes to look');
		assert.ok(classes.has(INKED_CLASS));
		// The margins of the page make it smaller, of which the app does not tell it.
		assert.equal(watched.size, 1);
		report();
		assert.equal(resized(), 1);
		// Again only when there is something new.
		views.update([view]);
		assert.equal(seen.length, 1);
		colors['--graph-text'] = '#f1f3ff';
		views.update([view]);
		assert.deepEqual([seen.length, seen[1]?.['--graph-text']], [2, '#f1f3ff']);
		// Another theme had all graphs look at the body.
		views.forget();
		views.update([view]);
		assert.equal(seen.length, 3);
		classes.delete(READY_CLASS);
		views.update([view]);
		assert.deepEqual([seen.length, seen[3], classes.has(INKED_CLASS)], [4, {}, false], 'those of the theme again');
		classes.add(READY_CLASS);
		views.update([view]);
		views.remove();
		assert.deepEqual([seen.length, seen.at(-1), classes.has(INKED_CLASS), watched.size, resized(), heard.size], [6, {}, false, 0, 2, 0]);
		// A card of a canvas is edited in a document of its own, which gets the colours that the card has, in whatever window it is.
		const cards = new DrawnViews(body);
		const popout = bodyOf();
		const [here, there] = [graphOn(main, colors).view, graphOn(popout, colors).view];
		cards.update([here, there]);
		const both = ['focusin', 'wheel'];
		assert.deepEqual([[...heard.keys()], [...popout.heard.keys()]], [both, both]);
		cards.update([here, there]);
		assert.deepEqual([[...heard.keys()], [...popout.heard.keys()]], [both, both]);
		assert.equal(heard.get('wheel'), turnOnMargin);
		// It must not keep the app from scrolling, and it has to come after everybody who may have taken the turn for themselves.
		assert.deepEqual([main.how.get('wheel'), popout.how.get('wheel')], [{ passive: true }, { passive: true }]);
		const inside: Record<string, string> = {};
		const frame = (isCard: boolean, isOnGlass: boolean): object => ({
			colors: { '--background-primary': '#f8f6fa', '--text-normal': '#111826' },
			matches: () => isCard,
			closest: () => (isOnGlass ? {} : null),
			contentDocument: { body: { setCssProps: (props: Record<string, string>) => Object.assign(inside, props) } },
		});
		for (const listeners of [heard, popout.heard]) {
			const focus = (target: object): void => (listeners.get('focusin') as (event: { target: object }) => void)({ target });
			for (const name of Object.keys(inside)) delete inside[name];
			focus(frame(false, true));
			focus(frame(true, false));
			assert.deepEqual(inside, {});
			focus(frame(true, true));
			assert.deepEqual([inside['--background-primary'], inside['--text-normal']], ['#f8f6fa', '#111826']);
		}
		cards.update([here]);
		assert.deepEqual([heard.size, popout.heard.size], [2, 0], 'that window is closed');
		// A tab that goes to another window is watched there. The one that it has left may be covered, and would not tell.
		const moving = graphOn(main, colors);
		moving.classes.add(READY_CLASS);
		cards.update([here, moving.view]);
		assert.deepEqual([watched.size, popout.watched.size], [1, 0]);
		(moving.view.containerEl as unknown as { ownerDocument: object }).ownerDocument = { body: popout.body };
		cards.update([here, moving.view]);
		assert.deepEqual([watched.size, popout.watched.size], [0, 1]);
		popout.report();
		assert.equal(moving.resized(), 1);
		cards.update([here, there]);
		cards.remove();
		assert.deepEqual([heard.size, popout.heard.size], [0, 0]);
		// One that cannot do that is left alone, and keeps the ground of the theme.
		const other = graphOn(main, colors);
		(other.view as unknown as { renderer: object }).renderer = {};
		other.classes.add(READY_CLASS);
		new DrawnViews(body).update([other.view]);
		assert.deepEqual([other.classes.has(INKED_CLASS), own], [false, {}]);
	} finally {
		world.getComputedStyle = before;
	}
});

/** A part of a page: where it is, how it overflows, and how far it has been scrolled. */
interface Part {
	box: [left: number, top: number, right: number, bottom: number];
	/** Top, right, bottom, left. */
	padding?: [number, number, number, number];
	overflowY?: string;
	overflowX?: string;
	direction?: string;
	scrollTop?: number;
	scrollLeft?: number;
	scrollHeight?: number;
	scrollWidth?: number;
	parentElement?: Part | null;
	isPage?: boolean;
	scrolled?: { left: number; top: number; behavior: string }[];
}

function part(given: Part): Part {
	const [left, top, right, bottom] = given.box;
	const own: Part = { scrolled: [], scrollTop: 0, scrollLeft: 0, parentElement: null, ...given };
	return Object.assign(own, {
		clientHeight: bottom - top,
		clientWidth: right - left,
		scrollHeight: own.scrollHeight ?? bottom - top,
		scrollWidth: own.scrollWidth ?? right - left,
		matches: (selector: string) => !!own.isPage && selector === '.workspace-leaf-content.gp-page',
		getBoundingClientRect: () => ({ left, top, right, bottom }),
		contains: (other: Part | null) => {
			for (let up = other; up; up = up.parentElement ?? null) if (up === own) return true;
			return false;
		},
		scrollBy: (to: { left: number; top: number; behavior: string }) => own.scrolled?.push(to),
	});
}

/**
 * A tab with a page on glass: its margin, a note that scrolls in it, and a line of the note. The margin is wider at the
 * bottom, as it is where the status bar floats. `under` is what the pointer would find beside the margin, and `around`
 * what the tab lies in.
 */
function pageWith(note: Partial<Part>, under: (page: Part, scroller: Part, line: Part) => Part | null = (_page, _scroller, line) => line, around: Part | null = null): { page: Part; scroller: Part; asked: [number, number][] } {
	const asked: [number, number][] = [];
	const page = part({ box: [300, 80, 1200, 800], padding: [18, 18, 34, 18], isPage: true, parentElement: around });
	const scroller = part({ box: [318, 98, 1182, 766], overflowY: 'auto', scrollHeight: 3000, parentElement: page, ...note });
	const line = part({ box: [400, 300, 1100, 324], parentElement: scroller });
	Object.assign(page, {
		ownerDocument: {
			elementFromPoint: (x: number, y: number) => {
				asked.push([x, y]);
				return under(page, scroller, line);
			},
		},
	});
	return { page, scroller, asked };
}

function turn(target: Part, at: [number, number], by: Partial<{ deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean; defaultPrevented: boolean }>): void {
	turnOnMargin({ target, clientX: at[0], clientY: at[1], deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, defaultPrevented: false, ...by } as unknown as WheelEvent);
}

void test('the wheel on the margin of a page scrolls the note beside it', () => {
	const world = globalThis as unknown as Record<string, unknown>;
	const before = world.getComputedStyle;
	world.getComputedStyle = ({ padding = [0, 0, 0, 0], overflowX = 'visible', overflowY = 'visible', direction = 'ltr' }: Part) => {
		const [paddingTop, paddingRight, paddingBottom, paddingLeft] = padding.map((px) => `${px}px`);
		return { paddingTop, paddingRight, paddingBottom, paddingLeft, overflowX, overflowY, direction };
	};
	const once = (left: number, top: number): { left: number; top: number; behavior: string }[] => [{ left, top, behavior: 'instant' }];
	try {
		// At the right edge of the tab, where the pointer of a hand that reached for the scrollbar ends up.
		const { page, scroller, asked } = pageWith({});
		turn(page, [1195, 400], { deltaY: 100 });
		assert.deepEqual(scroller.scrolled, once(0, 100));
		assert.deepEqual(asked, [[1181, 400]], 'it looks just inside the margin, at the height of the pointer');
		// In every corner too, and each side has a margin of its own.
		turn(page, [302, 799], { deltaY: -40 });
		assert.deepEqual(asked.at(-1), [319, 765]);
		turn(page, [1199, 81], { deltaY: -40 });
		assert.deepEqual(asked.at(-1), [1181, 99]);
		assert.equal(scroller.scrolled?.length, 1, 'but a note at its top has nowhere to go');
		scroller.scrollTop = 500;
		turn(page, [302, 799], { deltaY: -40 });
		assert.deepEqual(scroller.scrolled?.at(-1), { left: 0, top: -40, behavior: 'instant' });
		// A wheel that counts in lines, and one that counts in pages: most of what the note shows, and not of the tab.
		turn(page, [1195, 400], { deltaY: 3, deltaMode: 1 });
		assert.deepEqual(scroller.scrolled?.at(-1), { left: 0, top: 120, behavior: 'instant' });
		turn(page, [1195, 400], { deltaY: 1, deltaMode: 2 });
		assert.deepEqual(scroller.scrolled?.at(-1), { left: 0, top: 668 * 0.875, behavior: 'instant' });
		// At its end a note stays where it is. Half a pixel short of it is the end as well.
		const count = scroller.scrolled?.length;
		for (const top of [3000 - 668, 3000 - 668 - 0.5]) {
			scroller.scrollTop = top;
			turn(page, [1195, 400], { deltaY: 100 });
		}
		assert.equal(scroller.scrolled?.length, count);

		// What does not concern it: the wheel anywhere else, a zoom, a turn that somebody else has taken care of.
		const calm = pageWith({});
		turn(calm.scroller, [700, 400], { deltaY: 100 });
		turn(calm.page, [1195, 400], { deltaY: 100, ctrlKey: true });
		turn(calm.page, [1195, 400], { deltaY: 100, defaultPrevented: true });
		assert.deepEqual([calm.asked, calm.scroller.scrolled], [[], []]);
		// A menu over the page is not the page, though it scrolls. A canvas or a graph scrolls nothing.
		const menu = part({ box: [1000, 300, 1190, 700], overflowY: 'auto', scrollHeight: 2000 });
		const covered = pageWith({}, () => menu);
		turn(covered.page, [1195, 400], { deltaY: 100 });
		const still = pageWith({ overflowY: 'hidden' });
		turn(still.page, [1195, 400], { deltaY: 100 });
		const empty = pageWith({}, () => null);
		turn(empty.page, [1195, 400], { deltaY: 100 });
		assert.deepEqual([menu.scrolled, covered.scroller.scrolled, still.scroller.scrolled, empty.scroller.scrolled], [[], [], [], []]);

		// A wide table scrolls sideways, but only what is made to: a note that is merely cut off stays.
		const wide = pageWith({ overflowY: 'visible', overflowX: 'auto', scrollWidth: 2000 });
		turn(wide.page, [700, 795], { deltaX: 60 });
		assert.deepEqual(wide.scroller.scrolled, once(60, 0));
		const cut = pageWith({ overflowY: 'visible', overflowX: 'hidden', scrollWidth: 2000 });
		turn(cut.page, [700, 795], { deltaX: 60 });
		assert.deepEqual(cut.scroller.scrolled, []);
		// From right to left it begins at zero and goes down from there.
		const arabic = pageWith({ overflowY: 'visible', overflowX: 'auto', scrollWidth: 2000, direction: 'rtl' });
		turn(arabic.page, [700, 795], { deltaX: 60 });
		assert.deepEqual(arabic.scroller.scrolled, [], 'at its beginning, which is on the right');
		turn(arabic.page, [700, 795], { deltaX: -60 });
		assert.deepEqual(arabic.scroller.scrolled, once(-60, 0));
		arabic.scroller.scrollLeft = -(2000 - 864);
		turn(arabic.page, [700, 795], { deltaX: -60 });
		assert.equal(arabic.scroller.scrolled?.length, 1, 'at its end');
		turn(arabic.page, [700, 795], { deltaX: 60 });
		assert.deepEqual(arabic.scroller.scrolled?.at(-1), { left: 60, top: 0, behavior: 'instant' });

		// Stacked tabs slide sideways under the wheel by themselves. Then the note is left alone, or two things would move.
		const stack = part({ box: [0, 40, 1536, 832], overflowX: 'auto', overflowY: 'hidden', scrollWidth: 4000 });
		const stacked = pageWith({ overflowX: 'auto', scrollWidth: 2000 }, undefined, part({ box: [300, 80, 1200, 800], parentElement: stack }));
		turn(stacked.page, [700, 795], { deltaX: 60 });
		assert.deepEqual([stacked.asked, stacked.scroller.scrolled], [[], []]);
		// Up and down the stack does not move, so that is still for the note.
		turn(stacked.page, [1195, 400], { deltaY: 100 });
		assert.deepEqual(stacked.scroller.scrolled, once(0, 100));
	} finally {
		world.getComputedStyle = before;
	}
});
