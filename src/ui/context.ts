import type { App } from 'obsidian';
import type { EngineStatus } from '../engine';
import type GlasspanePlugin from '../main';
import type { NativeProblem } from '../native/window-material';
import { findConflicts } from '../safety/conflicts';
import type { GlassMode, Look, SavedLook } from '../settings/model';
import { getPath } from '../settings/path';
import { fingerprint } from './named-looks';

const DEVICE_PREFIX = 'device.';

/** Why native glass was chosen but the wallpaper is shown. */
export type NativeIssue = NativeProblem | 'refused' | 'device';

/** What the settings tab offers to its pages. */
export interface SettingsView {
	/** Builds all rows again, for when rows were added or removed. */
	update(): void;
	/** Shows, hides and disables existing rows. */
	refresh(): void;
}

/** Shared by all settings pages: reads and changes the settings, and keeps rows in step with the engine. */
export class SettingsContext {
	/** Names of other enabled plugins that style the same surfaces. */
	conflicts: readonly string[] = [];

	/** The look the rows were last filled from. */
	private known: Look;
	private lastSummary = '';
	/** Repaints also happen while the settings are closed and there is nothing to refresh. */
	private shown = false;
	private readonly watched = new Map<() => void, HTMLElement>();

	constructor(
		readonly app: App,
		readonly plugin: GlasspanePlugin,
		private readonly view: SettingsView,
	) {
		this.known = plugin.data.look;
		plugin.register(plugin.engine.onRepaint(() => this.afterRepaint()));
	}

	get look(): Look {
		return this.plugin.data.look;
	}

	get status(): EngineStatus {
		return this.plugin.engine.status();
	}

	get nativeIssue(): NativeIssue | null {
		if (this.look.glass.mode !== 'native') return null;
		const { native, compiled } = this.status;
		if (!native.ok) return native.problem;
		if (!this.plugin.device.allowNative) return 'device';
		return compiled?.mode === 'wallpaper' ? 'refused' : null;
	}

	/** The chosen glass mode, or the wallpaper where native glass is not possible. */
	get mode(): GlassMode {
		return this.nativeIssue === null ? this.look.glass.mode : 'wallpaper';
	}

	get imageMissing(): boolean {
		return this.mode === 'wallpaper' && this.look.wallpaper.kind === 'image' && this.status.wallpaperMissing;
	}

	get canGoBack(): boolean {
		const { previousLook } = this.plugin;
		return previousLook !== null && fingerprint(previousLook) !== fingerprint(this.look);
	}

	read(key: string): unknown {
		this.shown = true;
		return key.startsWith(DEVICE_PREFIX)
			? getPath(this.plugin.device, key.slice(DEVICE_PREFIX.length))
			: getPath(this.plugin.data, key);
	}

	write(key: string, value: unknown): void {
		if (key.startsWith(DEVICE_PREFIX)) {
			this.plugin.changeDevice(key.slice(DEVICE_PREFIX.length), value);
			return;
		}
		this.plugin.changeData(key, value);
		this.markCurrent();
		// Which rows apply depends on whether the system accepted the mode, so do not wait for the next frame.
		if (key === 'look.glass.mode') this.plugin.engine.refresh();
	}

	replaceLook(look: Look): void {
		this.plugin.applyLook(look);
		this.settle();
	}

	goBack(): void {
		if (this.plugin.previousLook) this.replaceLook(this.plugin.previousLook);
	}

	changeSaved(saved: SavedLook[]): void {
		this.plugin.changeSaved(saved);
		this.rebuild();
	}

	/** For changes made by a button to a value that another row on the same page shows. */
	rebuild(): void {
		this.view.update();
	}

	async checkConflicts(): Promise<void> {
		this.conflicts = await findConflicts(this.app.vault);
		this.syncRows();
		this.refreshRows();
	}

	/** Runs `sync` now and after every repaint, until the returned function is called. */
	watch(el: HTMLElement, sync: () => void): () => void {
		this.shown = true;
		sync();
		this.watched.set(sync, el);
		return () => {
			this.watched.delete(sync);
		};
	}

	/** Call when the rows are about to be filled from the current look. */
	markCurrent(): void {
		this.known = this.look;
	}

	/** Call when the settings close or another tab opens. */
	markHidden(): void {
		this.shown = false;
	}

	private settle(): void {
		this.markCurrent();
		this.refreshRows();
	}

	private refreshRows(): void {
		if (this.shown) this.view.refresh();
	}

	private afterRepaint(): void {
		this.syncRows();
		if (this.look !== this.known) {
			// Changed from outside the settings, for example with the command.
			this.view.update();
			return;
		}
		const summary = this.summary();
		if (summary === this.lastSummary) return;
		this.lastSummary = summary;
		this.refreshRows();
	}

	/** Everything outside the settings that decides which rows are shown. */
	private summary(): string {
		const { compiled, ...rest } = this.status;
		return JSON.stringify([this.plugin.isPaused, compiled?.mode, compiled?.raised, rest]);
	}

	private syncRows(): void {
		for (const [sync, el] of this.watched) {
			// Rows of a window that was closed from outside are never cleaned up otherwise.
			if (el.ownerDocument.defaultView) sync();
			else this.watched.delete(sync);
		}
	}
}
