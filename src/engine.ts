import { Component, TFile, normalizePath, type App } from 'obsidian';
import { WindowMaterial, nativeSupport, type NativeSupport } from './native/window-material';
import type { RiskContext } from './safety/risk';
import type { DevicePrefs, GlasspaneData, Look, PerformanceLevel } from './settings/model';
import type { Rgb } from './style/color';
import { RATIOS, compileLook, shownColors, type CompileEnv, type CompiledLook } from './style/compile';
import type { PageTone } from './pages/glass-pane';
import { ThemeColorReader } from './style/theme-colors';
import { sampleWallpaper } from './style/wallpaper';
import { clearLook, writeLook } from './windows/look-writer';
import { WindowTracker, type TrackedWindow } from './windows/window-tracker';

export interface EngineState {
	data: GlasspaneData;
	device: DevicePrefs;
	/** Set after repeated failed starts: keep hands off the interface. */
	paused: boolean;
}

export interface EngineStatus {
	/** What the main window shows right now, or null while nothing is applied. */
	compiled: CompiledLook | null;
	native: NativeSupport;
	/** A wallpaper image is selected but is not in the vault. */
	wallpaperMissing: boolean;
	/** Live blur is off, because of the battery or by choice. */
	lightEffects: boolean;
	/** The system asks for reduced transparency and is being obeyed. */
	reducedTransparency: boolean;
	/** Live blur is off because the device runs on battery. */
	onBattery: boolean;
}

interface BatteryLike extends EventTarget {
	charging: boolean;
}

const REFRESH_DELAY_MS = 16;

/** The theme is read from the main window on purpose, whichever window has focus. */
const mainDocument = window.document;

/** Share of the wallpaper of a page on which text may read a little less well, unless the guard is strict. */
const SPARED = 0.05;

/** Decides what every window should look like and keeps them that way. */
export class LookEngine extends Component {
	private readonly colors = new ThemeColorReader(mainDocument);
	private readonly material = new WindowMaterial();
	private readonly tracker: WindowTracker;
	private readonly reducedTransparency = window.matchMedia('(prefers-reduced-transparency: reduce)');
	private readonly listeners = new Set<() => void>();
	private battery: BatteryLike | null = null;
	private materialRefused = false;
	private active = false;
	private timer: number | null = null;
	private compiled: CompiledLook | null = null;
	private sample: { url: string; extremes: Rgb[] | null } | null = null;

	constructor(
		private readonly app: App,
		private readonly state: () => EngineState,
	) {
		super();
		this.tracker = new WindowTracker(this, app.workspace, (tracked) => this.paint(tracked));
	}

	override onload(): void {
		this.active = true;
		this.refresh();
		this.tracker.start();
		this.registerEvent(
			this.app.workspace.on('css-change', () => {
				this.colors.forget();
				this.requestRefresh();
			}),
		);
		const onSystemChange = (): void => this.requestRefresh();
		this.reducedTransparency.addEventListener('change', onSystemChange);
		this.register(() => this.reducedTransparency.removeEventListener('change', onSystemChange));
		this.app.workspace.onLayoutReady(() => {
			this.watchWallpaper();
			this.requestRefresh();
		});
		void this.watchBattery();
	}

	override onunload(): void {
		this.active = false;
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.compiled = null;
		for (const { win, doc } of this.tracker.list()) {
			clearLook(doc);
			this.material.restore(win);
		}
	}

	/** Called after every repaint, for the settings tab. Returns the unsubscribe function. */
	onRepaint(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	status(): EngineStatus {
		const { data } = this.state();
		return {
			compiled: this.compiled,
			native: nativeSupport(),
			wallpaperMissing: data.look.wallpaper.kind === 'image' && data.look.wallpaper.image !== '' && this.wallpaperFile(data.look) === null,
			reducedTransparency: data.respectSystem && this.reducedTransparency.matches,
			onBattery: this.onBattery(),
			lightEffects: this.performance() === 'light',
		};
	}

	/** Coalesces bursts, such as a slider being dragged. */
	requestRefresh(): void {
		// The plugin can still revert a trial while it unloads; that must not paint again.
		if (!this.active || this.timer !== null) return;
		this.timer = window.setTimeout(() => {
			this.timer = null;
			this.refresh();
		}, REFRESH_DELAY_MS);
	}

	refresh(): void {
		if (!this.active) return;
		const { data, paused } = this.state();
		// Choosing another mode and coming back is the way to try a refused material again.
		if (data.look.glass.mode !== 'native') this.materialRefused = false;
		this.compiled = data.enabled && !paused ? compileLook(data.look, this.environment(data.look)) : null;
		const windows = this.tracker.list();
		for (const tracked of windows) this.paint(tracked);
		if (windows.length === 0) this.paintDocument(mainDocument, this.compiled);
		for (const listener of this.listeners) listener();
	}

	/** What glass on single pages has to fit in with, or null while there should be no glass at all. */
	pageTone(): PageTone | null {
		if (!this.compiled) return null;
		const { data } = this.state();
		const env = this.environment(data.look);
		if (env.reduceTransparency) return null;
		const { text, background } = shownColors(data.look, env);
		const ratios = env.readability === 'off' ? { reading: 0, chrome: 0 } : RATIOS[env.readability];
		return { dark: env.dark, text, background, ratio: ratios.reading, marks: ratios.chrome, spared: env.readability === 'strict' ? 0 : SPARED };
	}

	/** The accent in use, for a color picker that follows the theme. */
	accentColor(): string | null {
		return this.colors.accent();
	}

	/** A reload keeps the window but forgets the page, so the window has to be handed back first. */
	releaseWindow(): void {
		this.material.restore(window);
	}

	/** What the risk check needs to judge a look before it is applied. */
	riskContext(): RiskContext {
		return { themes: this.colors.schemes(), nativeAvailable: this.nativeAvailable() };
	}

	private nativeAvailable(): boolean {
		return this.state().device.allowNative && !this.materialRefused && nativeSupport().ok;
	}

	private onBattery(): boolean {
		return this.state().device.saveBattery && this.battery?.charging === false;
	}

	private performance(): PerformanceLevel {
		return this.onBattery() ? 'light' : this.state().device.performance;
	}

	private environment(look: Look): CompileEnv {
		const { data } = this.state();
		const url = this.wallpaperUrl(look);
		if (url !== null && this.sample?.url !== url) this.startSampling(url);
		const dark = mainDocument.body.classList.contains('theme-dark');
		return {
			dark,
			theme: this.colors.schemes()[dark ? 'dark' : 'light'],
			nativeAvailable: this.nativeAvailable(),
			performance: this.performance(),
			reduceTransparency: data.respectSystem && this.reducedTransparency.matches,
			readability: data.readability,
			wallpaperUrl: url,
			wallpaperExtremes: this.sample?.url === url ? this.sample.extremes : null,
		};
	}

	/** Settles on one look before touching the page, since every write to another window comes back through its observer. */
	private paint(tracked: TrackedWindow): void {
		if (!this.active) return;
		const look = this.lookFor(tracked);
		this.paintDocument(tracked.doc, look);
		if (look?.mode !== 'native') this.material.restore(tracked.win);
	}

	private paintDocument(doc: Document, look: CompiledLook | null): void {
		if (look) writeLook(doc, look);
		else clearLook(doc);
	}

	private lookFor(tracked: TrackedWindow): CompiledLook | null {
		const wanted = this.wantedLook(tracked);
		const { look } = this.state().data;
		if (wanted?.mode !== 'native' || this.material.apply(tracked.win, look.glass)) return wanted;
		// Without the material a transparent page would show as black.
		if (tracked.isMain && !this.materialRefused) {
			this.materialRefused = true;
			this.requestRefresh();
		}
		return this.withoutGlass(look);
	}

	/** Extra windows can opt out of glass while keeping colours, fonts and shapes. */
	private wantedLook({ doc, isMain }: TrackedWindow): CompiledLook | null {
		if (!this.compiled || isMain || this.compiled.mode === 'off') return this.compiled;
		const { look } = this.state().data;
		const isDialog = doc.body.classList.contains('is-popout-modal');
		const wantsGlass = isDialog ? look.regions.settings.enabled : look.glass.popouts;
		return wantsGlass ? this.compiled : this.withoutGlass(look);
	}

	private withoutGlass(look: Look): CompiledLook {
		const solid: Look = { ...look, glass: { ...look.glass, mode: 'off' } };
		return compileLook(solid, this.environment(solid));
	}

	private wallpaperFile(look: Look): TFile | null {
		const { kind, image } = look.wallpaper;
		return kind === 'image' && image ? this.app.vault.getFileByPath(normalizePath(image)) : null;
	}

	private wallpaperUrl(look: Look): string | null {
		const file = this.wallpaperFile(look);
		return file ? this.app.vault.getResourcePath(file) : null;
	}

	private startSampling(url: string): void {
		this.sample = { url, extremes: null };
		void sampleWallpaper(url).then((extremes) => {
			if (this.sample?.url !== url || !extremes) return;
			this.sample = { url, extremes };
			this.requestRefresh();
		});
	}

	private watchWallpaper(): void {
		const refreshIf = (path: string): void => {
			if (path === normalizePath(this.state().data.look.wallpaper.image)) this.requestRefresh();
		};
		this.registerEvent(this.app.vault.on('create', (file) => refreshIf(file.path)));
		this.registerEvent(this.app.vault.on('modify', (file) => refreshIf(file.path)));
		this.registerEvent(this.app.vault.on('delete', (file) => refreshIf(file.path)));
		this.registerEvent(
			this.app.vault.on('rename', (file, oldPath) => {
				refreshIf(oldPath);
				refreshIf(file.path);
			}),
		);
	}

	private async watchBattery(): Promise<void> {
		const host = navigator as Navigator & { getBattery?: () => Promise<BatteryLike> };
		if (!host.getBattery) return;
		try {
			const battery = await host.getBattery();
			this.battery = battery;
			const onChange = (): void => this.requestRefresh();
			battery.addEventListener('chargingchange', onChange);
			this.register(() => battery.removeEventListener('chargingchange', onChange));
			if (!battery.charging) this.requestRefresh();
		} catch (error) {
			console.warn('Glasspane: battery state is not available', error);
		}
	}
}
