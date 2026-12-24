import { FileView, MarkdownView, Notice, Plugin, normalizePath } from 'obsidian';
import { LookEngine } from './engine';
import { t } from './i18n';
import { CaretPlate } from './pages/caret';
import { PageGlassLayer } from './pages/page-glass';
import { followRename, ruleFor } from './pages/page-rules';
import { subjectOf } from './pages/page-views';
import { BootGuard } from './safety/boot-guard';
import { isRisky } from './safety/risk';
import { SettingsFile, isSettings, type Settings } from './safety/settings-file';
import { LookTrial } from './safety/trial';
import {
	MAX_PAGE_RULES,
	defaultLook,
	defaultPageGlass,
	type DevicePrefs,
	type GlasspaneData,
	type Look,
	type PageGlass,
	type PageRule,
	type PageRuleKind,
	type SavedLook,
} from './settings/model';
import { withPath } from './settings/path';
import { sanitizeData, sanitizeDevicePrefs, sanitizeLook, sanitizePageGlass } from './settings/sanitize';
import { ICON, lendIcon } from './ui/icon';
import { LookPicker } from './ui/look-picker';
import { addPageGlassItems, ruleKindOf } from './ui/page-menu';
import { PageGlassModal } from './ui/page-modal';
import { GlasspaneSettingTab } from './ui/settings-tab';

const DEVICE_KEY = 'glasspane-device';
const SAVE_DELAY_MS = 400;
/** How long the interface has to survive before a start counts as successful. */
const HEALTHY_AFTER_MS = 8000;
/** How often a settings file is tried again that could not be opened during the start. */
const OPEN_AGAIN_MS = 3000;

/** Everything about the rules that the list in the settings shows. */
function listed(pages: readonly PageRule[]): string {
	return JSON.stringify(pages.map(({ id, kind, path, glass }) => [id, kind, path, glass.source, glass.scene, glass.image]));
}

export default class GlasspanePlugin extends Plugin {
	data: GlasspaneData = sanitizeData(null);
	device: DevicePrefs = sanitizeDevicePrefs(null);
	engine!: LookEngine;
	pages!: PageGlassLayer;

	private readonly guard = new BootGuard({
		loadLocalStorage: (key) => this.app.loadLocalStorage(key) as unknown,
		saveLocalStorage: (key, value) => this.app.saveLocalStorage(key, value),
	});
	private readonly file = new SettingsFile({
		load: () => this.loadData(),
		read: () => this.readDataFile(),
		setAside: (text) => this.backUpDamagedData(text),
		wait: (ms) => sleep(ms),
	});
	private readonly trial = new LookTrial(
		(look) => this.replaceLook(look),
		() => this.requestSave(),
	);
	/** The look that was last replaced as a whole, until the next start. */
	previousLook: Look | null = null;
	/** Look from before the first risky change made while the look was off or paused. */
	private unseenSince: Look | null = null;
	private paused = false;
	/** A rule that is only there because its dialog is open: a copy of the glass that the page shares with others. It is not saved until something in it has changed. */
	private borrowed: string | null = null;
	private saveTimer: number | null = null;
	private healthTimer: number | null = null;
	private isGone = false;
	private settingTab: GlasspaneSettingTab | null = null;

	override async onload(): Promise<void> {
		this.paused = this.guard.begin();
		this.device = sanitizeDevicePrefs(this.app.loadLocalStorage(DEVICE_KEY));
		this.data = sanitizeData(await this.file.open());

		this.engine = this.addChild(
			new LookEngine(this.app, () => ({ data: this.data, device: this.device, paused: this.paused })),
		);
		this.pages = this.addChild(
			new PageGlassLayer(this.app, () => ({ rules: this.data.pages, tone: this.engine.pageTone() })),
		);
		this.register(this.engine.onRepaint(() => this.pages.sync()));
		const plate = new CaretPlate();
		this.register(() => plate.release());
		this.registerEditorExtension(plate.extension);
		this.registerEvent(this.app.workspace.on('file-menu', (menu, file, _source, leaf) => addPageGlassItems(this, menu, file, leaf)));
		this.registerEvent(
			this.app.vault.on('rename', (file, oldPath) => this.replacePages(followRename(this.data.pages, oldPath, file.path))),
		);
		this.register(lendIcon());
		this.addRibbonIcon(ICON, t('command.pageGlass'), () => {
			const page = this.currentPage();
			if (page) this.editPageGlass(page.kind, page.path);
			else new Notice(t('pages.noNote'));
		});
		this.settingTab = new GlasspaneSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);
		this.addCommands();
		if (this.file.isHeld) void this.awaitSettings();
		// Closing the window normally right after a start is not a failed start.
		this.registerDomEvent(window, 'beforeunload', () => {
			this.finishStart();
			this.engine.releaseWindow();
		});
		this.registerEvent(
			this.app.workspace.on('quit', (tasks) => {
				if (this.saveTimer !== null) tasks.addPromise(this.flush());
			}),
		);

		this.app.workspace.onLayoutReady(() => {
			if (this.paused) this.explainPause();
			else this.healthTimer = window.setTimeout(() => this.finishStart(), HEALTHY_AFTER_MS);
		});
	}

	override onunload(): void {
		this.isGone = true;
		if (this.healthTimer !== null) window.clearTimeout(this.healthTimer);
		this.finishStart();
		this.trial.revert();
		void this.flush();
	}

	override async onExternalSettingsChange(): Promise<void> {
		// Whoever waits for the first reading takes care of it.
		if (this.file.isHeld) return;
		const raw: unknown = await this.loadData();
		if (!isSettings(raw)) {
			// Often a sync that is still writing. What is in memory is intact, and the next save repairs the file.
			console.warn('Glasspane: ignored a settings file that could not be read');
			return;
		}
		this.takeOver(raw);
	}

	private takeOver(settings: Settings): void {
		this.trial.revert();
		this.data = sanitizeData(settings);
		this.engine.requestRefresh();
	}

	/** The settings come back as soon as their file can be opened. Until then the defaults are in use, and nothing is saved. */
	private async awaitSettings(): Promise<void> {
		const notice = new Notice(t('notice.held'), 0);
		this.register(() => notice.hide());
		let settings: Settings | null = null;
		while (this.file.isHeld) {
			await sleep(OPEN_AGAIN_MS);
			if (this.isGone) return;
			settings = await this.file.open([]);
		}
		if (this.isGone) return;
		notice.hide();
		if (settings) {
			this.takeOver(settings);
			this.settingTab?.update();
		} else this.requestSave();
	}

	/** Changes one value by its dotted path, for example `look.glass.mode`. */
	changeData(path: string, value: unknown): void {
		if (path === 'enabled') {
			this.switchLook(value === true);
			return;
		}
		const next = sanitizeData(withPath(this.data, path, value));
		if (path.startsWith('look.')) this.changeLook(next.look);
		else {
			this.data = next;
			this.commit();
		}
	}

	changeDevice(path: string, value: unknown): void {
		const couldBeNative = this.device.allowNative;
		this.device = sanitizeDevicePrefs(withPath(this.device, path, value));
		this.app.saveLocalStorage(DEVICE_KEY, this.device);
		const { look } = this.data;
		const turnsNative = !couldBeNative && this.device.allowNative && look.glass.mode === 'native';
		if (turnsNative && this.isShowing && this.data.confirmRisky && this.engine.riskContext().nativeAvailable) {
			// Until now the wallpaper stood in for native glass, so that is what a revert returns to.
			this.trial.start({ ...look, glass: { ...look.glass, mode: 'wallpaper' } });
		}
		this.engine.requestRefresh();
	}

	/** Applies a change to the look, asking for confirmation when it could make the interface hard to use. */
	changeLook(look: Look): void {
		const before = this.data.look;
		const after = sanitizeLook(look);
		const context = this.engine.riskContext();
		const { confirmed } = this.trial;
		this.data = { ...this.data, look: after };
		if (confirmed && !isRisky(confirmed, after, context)) {
			// The change under trial was undone by hand; reverting now would only cost what came after.
			this.trial.keep();
		} else if (this.data.confirmRisky && isRisky(before, after, context)) {
			if (this.isShowing) this.trial.start(before);
			else this.unseenSince ??= before;
		}
		this.commit();
	}

	/** Replaces the look as a whole and remembers the one it replaces. */
	applyLook(look: Look): void {
		this.previousLook = this.data.look;
		this.changeLook(look);
	}

	changeSaved(saved: SavedLook[]): void {
		this.data = sanitizeData({ ...this.data, saved });
		this.commit();
	}

	/** The rule for exactly this note or folder, or for every note, which is about no path. */
	pageRule(kind: PageRuleKind, path: string): PageRule | null {
		return this.data.pages.find((rule) => rule.kind === kind && rule.path === path) ?? null;
	}

	/** Opens the dialog for a note or folder, and gives it glass to start with when it has none of its own. */
	editPageGlass(kind: PageRuleKind, path: string): void {
		const own = this.pageRule(kind, path);
		if (own) {
			new PageGlassModal(this, own, false).open();
			return;
		}
		const { pages } = this.data;
		if (pages.length >= MAX_PAGE_RULES) {
			new Notice(t('pages.add.full', { max: MAX_PAGE_RULES }));
			return;
		}
		// Starts with what the page shows now, which can come from its folder or from the glass of all notes.
		const shared = ruleFor(pages, path);
		const rule: PageRule = { id: crypto.randomUUID(), kind, path, glass: shared?.glass ?? defaultPageGlass() };
		this.borrowed = shared && rule.id;
		this.replacePages([...pages, rule]);
		new PageGlassModal(this, rule, true).open();
	}

	/** Gives every note without a rule of its own this glass, or takes it from them. The rules of single notes and folders stay as they are. */
	changeGlassForAll(glass: PageGlass | null): void {
		const others = this.data.pages.filter(({ kind }) => kind !== 'vault');
		if (!glass) {
			this.replacePages(others);
			return;
		}
		const own = this.pageRule('vault', '');
		if (own) this.changePageGlass(own.id, glass);
		else if (others.length >= MAX_PAGE_RULES) new Notice(t('pages.add.full', { max: MAX_PAGE_RULES }));
		else this.replacePages([{ id: crypto.randomUUID(), kind: 'vault', path: '', glass: sanitizePageGlass(glass) }, ...others]);
	}

	changePageGlass(id: string, glass: PageGlass): void {
		const next = sanitizePageGlass(glass);
		if (id === this.borrowed) this.borrowed = null;
		this.replacePages(this.data.pages.map((rule) => (rule.id === id ? { ...rule, glass: next } : rule)));
	}

	removePageRule(id: string): void {
		this.replacePages(this.data.pages.filter((rule) => rule.id !== id));
	}

	private replacePages(pages: readonly PageRule[]): void {
		const before = this.data.pages;
		if (pages === before) return;
		this.data = { ...this.data, pages: [...pages] };
		this.pages.sync();
		this.requestSave();
		// Building the list again for every step of a slider would be waste, since it does not show the sliders.
		if (listed(pages) !== listed(before)) this.settingTab?.update();
	}

	/** The way out: always works, never asks. */
	resetLook(): void {
		this.trial.keep();
		this.previousLook = this.data.look;
		this.unseenSince = null;
		this.data = { ...this.data, enabled: true };
		this.replaceLook(defaultLook());
		this.resume();
		new Notice(t('notice.reset'));
	}

	setEnabled(enabled: boolean): void {
		this.switchLook(enabled);
		this.settingTab?.update();
	}

	private switchLook(enabled: boolean): void {
		this.data = { ...this.data, enabled };
		if (enabled) this.resume();
		this.commit();
	}

	get isPaused(): boolean {
		return this.paused;
	}

	get isShowing(): boolean {
		return this.data.enabled && !this.paused;
	}

	/** Ends the pause after failed starts, and puts risky changes on trial that were made while nothing was shown. */
	resume(): void {
		if (this.paused) {
			this.paused = false;
			this.guard.succeed();
			this.engine.requestRefresh();
		}
		const origin = this.unseenSince;
		if (!origin || !this.isShowing) return;
		this.unseenSince = null;
		if (this.data.confirmRisky && isRisky(origin, this.data.look, this.engine.riskContext())) this.trial.start(origin);
	}

	private finishStart(): void {
		if (!this.paused) this.guard.succeed();
	}

	private replaceLook(look: Look): void {
		this.data = { ...this.data, look };
		this.commit();
	}

	private commit(): void {
		this.engine.requestRefresh();
		this.requestSave();
	}

	private requestSave(): void {
		if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
		this.saveTimer = window.setTimeout(() => void this.save(), SAVE_DELAY_MS);
	}

	/** Writes a waiting change now. */
	private async flush(): Promise<void> {
		if (this.saveTimer === null) return;
		window.clearTimeout(this.saveTimer);
		await this.save();
	}

	private async save(): Promise<void> {
		this.saveTimer = null;
		// The defaults must not take the place of settings that nobody has been able to read yet.
		if (this.file.isHeld) return;
		// An unconfirmed look never reaches the disk: a crash during a trial comes back safe.
		const look = this.trial.confirmed ?? this.data.look;
		try {
			await this.saveData({ ...this.data, look, pages: this.data.pages.filter(({ id }) => id !== this.borrowed) });
		} catch (error) {
			console.error('Glasspane: saving the settings failed', error);
			new Notice(t('notice.saveFailed'));
		}
	}

	/**
	 * What the dialog is about when it is called without a choice: the note in use, or the glass that something else shows
	 * which can have none of its own, such as a graph. A pane beside that can be the active one, for example when a plugin
	 * opens its own there at the start.
	 */
	private currentPage(): Pick<PageRule, 'kind' | 'path'> | null {
		const { workspace } = this.app;
		const view = workspace.getActiveViewOfType(MarkdownView) ?? workspace.getMostRecentLeaf()?.view;
		const subject = view ? subjectOf(view) : null;
		if (!view || subject === null) return null;
		const file = view instanceof FileView ? view.file : null;
		if (file && ruleKindOf(file) === 'note') return { kind: 'note', path: file.path };
		return ruleFor(this.data.pages, subject);
	}

	private addCommands(): void {
		this.addCommand({ id: 'toggle', name: t('command.toggle'), callback: () => this.setEnabled(!this.data.enabled || this.paused) });
		this.addCommand({ id: 'reset-look', name: t('command.reset'), callback: () => this.resetLook() });
		this.addCommand({
			id: 'page-glass',
			name: t('command.pageGlass'),
			icon: ICON,
			checkCallback: (checking) => {
				const page = this.currentPage();
				if (!checking && page) this.editPageGlass(page.kind, page.path);
				return page !== null;
			},
		});
		this.addCommand({ id: 'page-glass-for-all', name: t('command.pageGlassForAll'), icon: ICON, callback: () => this.editPageGlass('vault', '') });
		this.addCommand({ id: 'choose-look', name: t('command.choose'), callback: () => new LookPicker(this.app, this).open() });

		this.registerCliHandler('glasspane:reset', t('cli.reset'), null, async () => {
			this.resetLook();
			await this.flush();
			return t('notice.reset');
		});
		this.registerCliHandler('glasspane:off', t('cli.off'), null, async () => {
			this.setEnabled(false);
			await this.flush();
			return 'off';
		});
		this.registerCliHandler('glasspane:on', t('cli.on'), null, async () => {
			this.setEnabled(true);
			await this.flush();
			return 'on';
		});
	}

	private async readDataFile(): Promise<string> {
		if (!this.manifest.dir) return '';
		const { adapter } = this.app.vault;
		const source = normalizePath(`${this.manifest.dir}/data.json`);
		return (await adapter.exists(source)) ? adapter.read(source) : '';
	}

	/** The defaults are about to take the place of a damaged file, which may still hold saved looks. */
	private async backUpDamagedData(text: string): Promise<void> {
		if (!this.manifest.dir) return;
		try {
			const target = normalizePath(`${this.manifest.dir}/data-unreadable-${Date.now()}.json`);
			await this.app.vault.adapter.write(target, text);
			new Notice(t('notice.unreadable', { path: target }), 0);
		} catch (error) {
			console.error('Glasspane: the damaged settings file could not be backed up', error);
		}
	}

	private explainPause(): void {
		const notice = new Notice(
			createFragment((fragment) => {
				fragment.createSpan({ text: t('safe.message') });
				const actions = fragment.createDiv({ cls: 'gp-notice-actions' });
				actions.createEl('button', { cls: 'mod-cta', text: t('safe.retry') }).addEventListener('click', () => {
					notice.hide();
					this.resume();
				});
				actions.createEl('button', { text: t('safe.reset') }).addEventListener('click', () => {
					notice.hide();
					this.resetLook();
				});
			}),
			0,
		);
		notice.containerEl.addClass('gp-safe');
	}
}
