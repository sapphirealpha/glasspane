import { MarkdownView, type View } from 'obsidian';
import { READY_CLASS } from './glass-pane';
import { turnOnMargin } from './margin-wheel';

/** The names under which the app looks up the colours of a graph. styles.css says what they are on glass. */
const COLORS = ['--graph-text', '--graph-line', '--graph-node', '--graph-node-focused', '--graph-node-tag', '--graph-node-attachment', '--graph-node-unresolved', '--text-normal', '--text-muted', '--interactive-accent'] as const;
/** What the card of a canvas has where it lies, and has to be told of while it is being edited. */
const IN_CARDS = [
	...['--background-primary', '--background-primary-alt', '--background-secondary', '--background-modifier-hover', '--text-normal', '--text-muted', '--text-faint', '--text-accent', '--text-accent-hover', '--text-selection'],
	...['--link-color', '--link-color-hover', '--link-external-color', '--interactive-accent', '--text-on-accent', '--icon-color', '--caret-color', '--bold-color', '--italic-color', '--list-marker-color', '--blockquote-border-color', '--hr-color'],
	...['--code-background', '--code-normal', '--tag-background', '--tag-color', '--checkbox-color', '--checkbox-border-color', '--checkbox-marker-color', '--highlight-background'],
	...['--h1-color', '--h2-color', '--h3-color', '--h4-color', '--h5-color', '--h6-color', '--color-base-00', '--color-base-100'],
] as const;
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

/**
 * Has a view measure itself again. Views of other plugins are among them, and one that fails at this must not keep the
 * others from hearing of it, nor the plugin from being switched off: the app stops unloading at the first error.
 */
export function tellOfSize(view: View): void {
	try {
		view.onResize();
	} catch (error) {
		console.error('Glasspane: a view could not measure itself again', error);
	}
}

function valuesOf(element: Element, names: readonly string[]): Record<string, string> {
	const style = getComputedStyle(element);
	return Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name)]));
}

/**
 * Looks after views that paint themselves. The colours of a page do not reach into their canvas, and nobody tells them of
 * its margins. It is also the one that knows every window, so it listens there for the wheel on the margin of a page.
 */
export class DrawnViews {
	/** The graphs in the colours of a page, and which those are. */
	private readonly inked = new Map<View, string>();
	/** One observer for the body of every window that has a view. A window reports nothing while another one covers it. */
	private readonly observers = new Map<HTMLElement, ResizeObserver>();
	/** Everything that has ever had a margin. The app only looks at the size of the tab, which is the same with it. Notes look for themselves. */
	private readonly sizes = new Map<Element, { view: View; observer: ResizeObserver }>();

	/** `body` is that of the main window. */
	constructor(private readonly body: HTMLElement) {}

	/** The app edits a card of a canvas in a document of its own, which knows nothing of the page. */
	private readonly onFocus = ({ target }: FocusEvent): void => {
		const frame = target as HTMLIFrameElement;
		if (!frame.matches('iframe.embed-iframe') || !frame.closest(`.${READY_CLASS}[data-type='canvas']`)) return;
		frame.contentDocument?.body.setCssProps(valuesOf(frame, IN_CARDS));
	};

	/** Windows come and go. */
	private lookInto(bodies: ReadonlySet<HTMLElement>): void {
		for (const [body, observer] of this.observers) {
			if (bodies.has(body)) continue;
			observer.disconnect();
			body.removeEventListener('focusin', this.onFocus);
			body.removeEventListener('wheel', turnOnMargin);
			this.observers.delete(body);
		}
		for (const body of bodies) {
			if (this.observers.has(body)) continue;
			const { ResizeObserver } = body.ownerDocument.defaultView ?? window;
			this.observers.set(
				body,
				new ResizeObserver((entries) => {
					for (const { target } of entries) {
						const told = this.sizes.get(target);
						if (told) tellOfSize(told.view);
					}
				}),
			);
			body.addEventListener('focusin', this.onFocus);
			// It only scrolls something else, and never keeps the app from scrolling.
			body.addEventListener('wheel', turnOnMargin, { passive: true });
		}
	}

	private observerFor({ containerEl }: View): ResizeObserver | undefined {
		return this.observers.get(containerEl.ownerDocument.body);
	}

	/** Compares what is open with what the views look like. */
	update(views: readonly View[]): void {
		this.lookInto(new Set(views.map(({ containerEl }) => containerEl.ownerDocument.body)));
		for (const view of [...this.inked.keys()]) if (!views.includes(view)) this.inked.delete(view);
		for (const [element, { view, observer }] of this.sizes) {
			// A tab can have moved to another window, with all that is in it.
			if (views.includes(view) && observer === this.observerFor(view)) continue;
			observer.unobserve(element);
			this.sizes.delete(element);
		}
		for (const view of views) {
			const content = view.containerEl.querySelector('.view-content');
			const isOnGlass = view.containerEl.classList.contains(READY_CLASS);
			const observer = this.observerFor(view);
			if (content && observer && isOnGlass && !this.sizes.has(content) && !(view instanceof MarkdownView)) {
				this.sizes.set(content, { view, observer });
				observer.observe(content);
			}
			if (isGraph(view)) this.ink(view, isOnGlass);
		}
	}

	private ink(view: View, isOnGlass: boolean): void {
		if (!isOnGlass) {
			this.bleach(view);
			return;
		}
		const colors = valuesOf(view.containerEl, COLORS);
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
		this.lookInto(new Set());
		for (const view of [...this.inked.keys()]) this.bleach(view);
		// Their margins are gone by now.
		for (const { view } of this.sizes.values()) tellOfSize(view);
		this.sizes.clear();
	}
}
