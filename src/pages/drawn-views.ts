import type { View } from 'obsidian';
import { READY_CLASS } from './glass-pane';

/** The names under which the app looks up the colours of a graph. styles.css says what they are on glass. */
const COLORS = ['--graph-text', '--graph-line', '--graph-node', '--graph-node-focused', '--graph-node-tag', '--graph-node-attachment', '--graph-node-unresolved', '--text-normal', '--text-muted', '--interactive-accent'] as const;
/** On a graph that has the colours of the page it lies on. */
export const INKED_CLASS = 'gp-graph-inked';

/** What is used of the app's graph. It is not documented, so it can be gone some day. A graph keeps the ground of the theme then. */
interface WithGraph {
	renderer?: { testCSS?: unknown };
}

function isGraph(view: View): boolean {
	return view.getViewType() === 'graph' || view.getViewType() === 'localgraph';
}

/**
 * Has a graph look up its colours again. It asks for them on the body of the main window and not where it lies, so that
 * body has those of the page for a moment. Nothing is painted in between. Returns whether the graph can do that.
 */
function lookUp(view: View, colors: Record<string, string>, body: HTMLElement): boolean {
	const { renderer } = view as View & WithGraph;
	const { testCSS } = renderer ?? {};
	if (typeof testCSS !== 'function') return false;
	body.setCssProps(colors);
	try {
		testCSS.call(renderer);
	} finally {
		for (const name of Object.keys(colors)) body.style.removeProperty(name);
	}
	return true;
}

/** Looks after views that paint themselves. The styles of a page do not reach into their canvas, and neither do its margins. */
export class DrawnViews {
	/** The graphs in the colours of a page, and which those are. */
	private readonly inked = new Map<View, string>();
	/** Everything that has ever had a margin. The app only looks at the size of the tab, which is the same with it. */
	private readonly sizes = new Map<Element, View>();
	private readonly observer = new ResizeObserver((entries) => {
		for (const { target } of entries) this.sizes.get(target)?.onResize();
	});

	/** `body` is that of the main window. */
	constructor(private readonly body: HTMLElement) {}

	/** Compares what is open with what the views look like. */
	update(views: readonly View[]): void {
		for (const view of [...this.inked.keys()]) if (!views.includes(view)) this.inked.delete(view);
		for (const [element, view] of this.sizes) {
			if (views.includes(view)) continue;
			this.observer.unobserve(element);
			this.sizes.delete(element);
		}
		for (const view of views) {
			const content = view.containerEl.querySelector('.view-content');
			const isOnGlass = view.containerEl.classList.contains(READY_CLASS);
			if (content && isOnGlass && !this.sizes.has(content) && (isGraph(view) || view.getViewType() === 'canvas')) {
				this.sizes.set(content, view);
				this.observer.observe(content);
			}
			if (isGraph(view)) this.ink(view, isOnGlass);
		}
	}

	private ink(view: View, isOnGlass: boolean): void {
		if (!isOnGlass) {
			this.bleach(view);
			return;
		}
		const style = getComputedStyle(view.containerEl);
		const colors = Object.fromEntries(COLORS.map((name) => [name, style.getPropertyValue(name)]));
		const key = JSON.stringify(colors);
		if (this.inked.get(view) === key || !lookUp(view, colors, this.body)) return;
		this.inked.set(view, key);
		view.containerEl.classList.add(INKED_CLASS);
	}

	/** Gives a graph the colours of the theme again. */
	private bleach(view: View): void {
		if (!this.inked.delete(view)) return;
		view.containerEl.classList.remove(INKED_CLASS);
		lookUp(view, {}, this.body);
	}

	/** The app has looked up the colours of all graphs by itself, for another theme for example. */
	forget(): void {
		this.inked.clear();
	}

	remove(): void {
		for (const view of [...this.inked.keys()]) this.bleach(view);
		this.observer.disconnect();
		// Their margins are gone by now.
		for (const view of this.sizes.values()) view.onResize();
		this.sizes.clear();
	}
}
