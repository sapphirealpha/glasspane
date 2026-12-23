import { Component, type Workspace } from 'obsidian';

/**
 * Knows every open app window. Pop-outs announce themselves through workspace
 * events. The settings window (and other dialogs that open as windows) does not,
 * but opening it moves focus, so losing focus is the cue to look at activeDocument.
 */

/** Focus changes hands a moment before activeDocument does. */
const FOCUS_SETTLE_MS = [0, 60, 250] as const;

export interface TrackedWindow {
	win: Window;
	doc: Document;
	isMain: boolean;
}

export class WindowTracker {
	private readonly windows = new Map<Window, { tracked: TrackedWindow; scope: Component }>();

	/** `onStale` runs for a new window and whenever something else rewrote its body. It must settle: no change, no write. */
	constructor(
		private readonly owner: Component,
		private readonly workspace: Workspace,
		private readonly onStale: (tracked: TrackedWindow) => void,
	) {}

	start(): void {
		this.add(window, true);
		this.workspace.iterateAllLeaves((leaf) => {
			const win = leaf.view.containerEl.ownerDocument.defaultView;
			if (win) this.add(win, false);
		});
		this.discoverActive();
		this.owner.registerEvent(this.workspace.on('window-open', (_, win) => this.add(win, false)));
		this.owner.registerEvent(this.workspace.on('window-close', (_, win) => this.forget(win)));
	}

	/** Open windows only: some close without an event. */
	list(): TrackedWindow[] {
		for (const win of Array.from(this.windows.keys())) if (win.closed) this.forget(win);
		return Array.from(this.windows.values(), ({ tracked }) => tracked);
	}

	private add(win: Window, isMain: boolean): void {
		if (win.closed || this.windows.has(win)) return;
		const tracked: TrackedWindow = { win, doc: win.document, isMain };
		// One component per window, so that a closed window and its document can be collected.
		const scope = this.owner.addChild(new Component());
		this.windows.set(win, { tracked, scope });
		scope.registerDomEvent(win, 'blur', () => this.discoverSoon());
		if (!isMain) {
			scope.registerDomEvent(win, 'pagehide', () => this.forget(win));
			this.watchBody(tracked, scope);
		}
		this.onStale(tracked);
	}

	/** The app keeps copying the main window's body classes and variables over those of every other window. */
	private watchBody(tracked: TrackedWindow, scope: Component): void {
		const observer = new MutationObserver(() => this.onStale(tracked));
		observer.observe(tracked.doc.body, { attributes: true, attributeFilter: ['class', 'style'] });
		scope.register(() => observer.disconnect());
	}

	private forget(win: Window): void {
		const entry = this.windows.get(win);
		if (!entry) return;
		this.windows.delete(win);
		this.owner.removeChild(entry.scope);
	}

	private discoverSoon(): void {
		for (const delay of FOCUS_SETTLE_MS) window.setTimeout(() => this.discoverActive(), delay);
	}

	private discoverActive(): void {
		const win = activeDocument.defaultView;
		if (win) this.add(win, win === window);
	}
}
