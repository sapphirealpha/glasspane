import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FileView, MarkdownView, type View } from 'obsidian';
import { DrawnViews, INKED_CLASS } from '../src/pages/drawn-views';
import { READY_CLASS } from '../src/pages/glass-pane';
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
function bodyOf(): { body: HTMLElement; own: Record<string, string>; heard: Set<unknown>; watched: Set<object>; report: () => void } {
	const own: Record<string, string> = {};
	const heard = new Set<unknown>();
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
		addEventListener: (_: string, listener: unknown) => heard.add(listener),
		removeEventListener: (_: string, listener: unknown) => heard.delete(listener),
	};
	return { body: body as unknown as HTMLElement, own, heard, watched, report: () => tell(Array.from(watched, (target) => ({ target }))) };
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
		assert.deepEqual([heard.size, popout.heard.size], [1, 1]);
		cards.update([here, there]);
		assert.deepEqual([heard.size, popout.heard.size], [1, 1]);
		const inside: Record<string, string> = {};
		const frame = (isCard: boolean, isOnGlass: boolean): object => ({
			colors: { '--background-primary': '#f8f6fa', '--text-normal': '#111826' },
			matches: () => isCard,
			closest: () => (isOnGlass ? {} : null),
			contentDocument: { body: { setCssProps: (props: Record<string, string>) => Object.assign(inside, props) } },
		});
		for (const listeners of [heard, popout.heard]) {
			const focus = (target: object): void => listeners.forEach((listener) => (listener as (event: { target: object }) => void)({ target }));
			for (const name of Object.keys(inside)) delete inside[name];
			focus(frame(false, true));
			focus(frame(true, false));
			assert.deepEqual(inside, {});
			focus(frame(true, true));
			assert.deepEqual([inside['--background-primary'], inside['--text-normal']], ['#f8f6fa', '#111826']);
		}
		cards.update([here]);
		assert.deepEqual([heard.size, popout.heard.size], [1, 0], 'that window is closed');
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
