import { FileView, MarkdownView, Notice, Plugin, normalizePath } from 'obsidian';
import { LookEngine } from './engine';
import { t } from './i18n';
import { CaretPlate } from './pages/caret';
import { tellOfSize } from './pages/drawn-views';
import { PageGlassLayer } from './pages/page-glass';
import { NO_FACTS, factsOf, type PageFacts } from './pages/page-facts';
import { followAll, followRename, ruleFor, ruleForAll, saysNothingNew, sharedRule, stylesAmong } from './pages/page-rules';
import { subjectOf } from './pages/page-views';
import { BootGuard } from './safety/boot-guard';
import { isRisky } from './safety/risk';
import { SettingsFile, type Settings } from './safety/settings-file';
import { LookTrial } from './safety/trial';
import {
	MAX_PAGE_RULES,
	defaultLook,
	defaultPageGlass,
	ruleId,
	type DevicePrefs,
	type GlasspaneData,
	type Look,
	type PageGlass,
	type PageRule,
	type PageRuleKind,
	type SavedLook,
} from './settings/model';
import { followLooks, followWallpaper } from './settings/moves';
import { withPath } from './settings/path';
import { sanitizeData, sanitizeDevicePrefs, sanitizeLook, sanitizePageGlass } from './settings/sanitize';
import { ICON, lendIcon } from './ui/icon';
import { LookPicker } from './ui/look-picker';
import { ruleKindOf } from './ui/page-kind';
import { addPageGlassItems } from './ui/page-menu';
import { PageGlassModal } from './ui/page-modal';
import { GlasspaneSettingTab } from './ui/settings-tab';
import { pickStyleFor } from './ui/styles';

const DEVICE_KEY = 'glasspane-device';
const SAVE_DELAY_MS = 400;
/** How long the interface has to survive before a start counts as successful. */
const HEALTHY_AFTER_MS = 8000;
/** How often a settings file is tried again that cannot be opened or written. */
const TRY_AGAIN_MS = 3000;
/** How long a file gets that a sync has put in place while the app runs. Nobody has to wait for that. */
const SYNC_WAITS_MS: readonly number[] = [100, 200, 400, 800, 1600, 3200];
/** The same for writing it when the app closes. */
const LAST_WAITS_MS: readonly number[] = [0, 100, 200, 400, 800];
/** A program that holds the file is mostly done with it before anybody has to hear about it. */
const FAILED_SAVES_BEFORE_NOTICE = 3;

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
		store: (settings) => this.saveData(settings),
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
	/** What was renamed since the settings were last saved or read, from and to. Settings that are read after that do not know of it. */
	private readonly renames: [string, string][] = [];
	private paused = false;
	/** The rules that open dialogs have made. One is not saved as long as it says nothing but what its page shares with others. */
	private readonly fresh = new Set<string>();
	private saveTimer: number | null = null;
	private isSaveDue = false;
	/** True until the start is over, which looks after everything that happens to the file meanwhile. */
	private isReading = true;
	private isOutdated = false;
	private failedSaves = 0;
	private saveNotice: Notice | null = null;
	private healthTimer: number | null = null;
	private isGone = false;
	/** The dialogs that are open. */
	private readonly dialogs = new Set<{ close(): void }>();
	private settingTab: GlasspaneSettingTab | null = null;

	override async onload(): Promise<void> {
		this.paused = this.guard.begin();
		this.device = sanitizeDevicePrefs(this.app.loadLocalStorage(DEVICE_KEY));
		this.data = sanitizeData(await this.file.open());
		if (this.file.damaged) await this.backUpDamagedData(this.file.damaged);

		this.engine = this.addChild(
			new LookEngine(this.app, () => ({ data: this.data, device: this.device, paused: this.paused })),
		);
		this.pages = this.addChild(
			new PageGlassLayer(this.app, () => ({ rules: this.data.pages, tone: this.engine.pageTone() })),
		);
		this.register(this.engine.onRepaint(() => this.pages.sync(true)));
		const plate = new CaretPlate();
		this.register(() => plate.release());
		this.registerEditorExtension(plate.extension);
		this.registerEditorExtension(this.pages.cursorRoom.extension);
		this.registerEvent(this.app.workspace.on('file-menu', (menu, file, _source, leaf) => addPageGlassItems(this, menu, file, leaf)));
		this.registerEvent(this.app.vault.on('rename', (file, oldPath) => this.followFile(oldPath, file.path)));
		this.register(lendIcon());
		this.addRibbonIcon(ICON, t('command.pageGlass'), () => {
			const page = this.currentPage();
			if (page) this.editPageGlass(page.kind, page.path);
			else new Notice(t('pages.noNote'));
		});
		this.settingTab = new GlasspaneSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);
		this.addCommands();
		// Only now can settings that come later be taken over: there is an engine for them.
		this.isReading = false;
		if (this.file.isHeld) void this.awaitSettings();
		else if (this.isOutdated) void this.readAgain();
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
		// Left open, a dialog would go on writing the settings of a plugin that is no longer there. Registered last, so that
		// they are the first to go, and the one that was opened last before the others.
		this.register(() => {
			for (const dialog of [...this.dialogs].reverse()) dialog.close();
		});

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
		this.saveNotice?.hide();
		void this.flush();
		// The look is gone by now, and with it what it had hidden or moved. Views that paint themselves have to hear of that
		// once more, or a canvas would take the pointer for somewhere else. In braces: the app stops at the first answer.
		this.app.workspace.iterateAllLeaves(({ view }) => {
			if (!(view instanceof MarkdownView)) tellOfSize(view);
		});
	}

	override async onExternalSettingsChange(): Promise<void> {
		await this.readAgain();
	}

	/** The settings come back as soon as their file can be opened. Until then the defaults stand in for them. */
	private async awaitSettings(): Promise<void> {
		const notice = new Notice(t('notice.held'), 0);
		this.register(() => notice.hide());
		await this.readAgain(true);
		notice.hide();
	}

	/**
	 * Takes over what is in the file, however long that is held by the program that has put it there. Nothing is saved
	 * meanwhile, or it would be written over something that nobody has read. `standIn` says that the defaults are in use
	 * because the settings could not be read yet, so they are not worth keeping.
	 */
	private async readAgain(standIn = false): Promise<void> {
		this.isOutdated = true;
		// Whoever is reading already looks after this change as well.
		if (this.isReading) return;
		this.isReading = true;
		let hadNone = standIn;
		try {
			while (this.isOutdated && !this.isGone) {
				this.isOutdated = false;
				const settings = await this.file.open(SYNC_WAITS_MS);
				if (this.file.isHeld) {
					this.isOutdated = true;
					await sleep(TRY_AGAIN_MS);
				} else if (settings && !this.isGone) {
					this.takeOver(settings);
					hadNone = false;
				}
			}
		} finally {
			this.isReading = false;
		}
		if (this.isGone) return;
		const { damaged } = this.file;
		// The file can hold what another device has set up, so a copy of it stays.
		if (damaged) await this.backUpDamagedData(damaged, hadNone);
		// What is in memory would be gone after a restart, unless that is only the defaults that stood in for the settings.
		const isLeft = damaged !== null && !hadNone;
		if (isLeft) console.warn('Glasspane: a settings file that is damaged is written anew');
		if (!this.isGone && (isLeft || this.isSaveDue)) this.requestSave();
	}

	private takeOver(settings: Settings): void {
		this.trial.revert();
		const { pages } = this.data;
		const open = pages.filter(({ id }) => this.fresh.has(id));
		this.data = sanitizeData(settings);
		// What was waiting to be saved has given way to the file.
		this.isSaveDue = false;
		this.stopSaving();
		this.forgetFailures();
		const read = this.data;
		for (const [from, to] of this.renames.splice(0)) this.data = followAll(this.data, from, to);
		if (this.data !== read) this.requestSave();
		// Whoever is just giving a page its glass goes on with that.
		for (const made of open) {
			if (this.pageRule(made.kind, made.path) || this.data.pages.length >= MAX_PAGE_RULES) continue;
			const facts = this.factsFor(made);
			const glass = (saysNothingNew(pages, made, facts) && sharedRule(this.data.pages, made, facts)?.glass) || made.glass;
			const rule = { ...made, glass };
			this.data = { ...this.data, pages: [...this.data.pages, rule] };
			// Written back without anything new in it, the file would go back and forth between two computers.
			if (!saysNothingNew(this.data.pages, rule, facts)) this.requestSave();
		}
		this.engine.requestRefresh();
		this.settingTab?.update();
	}

	/** Changes one value by its dotted path, for example `look.glass.mode`. */
	changeData(path: string, value: unknown): void {
		if (path === 'enabled') {
			this.switchLook(value === true);
			return;
		}
		// A value of the look goes into the look alone, which is checked there. The saved looks and the pages need not be gone through for every step of a slider.
		if (path.startsWith('look.')) {
			this.changeLook(withPath(this.data.look, path.slice('look.'.length), value));
			return;
		}
		this.data = sanitizeData(withPath(this.data, path, value));
		this.commit();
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

	/** The rule for exactly this note or folder, or for every note, which is about no path. In a tag capital letters do not count. */
	pageRule(kind: PageRuleKind, path: string): PageRule | null {
		const isSame = (other: string): boolean => (kind === 'tag' ? other.toLowerCase() === path.toLowerCase() : other === path);
		return this.data.pages.find((rule) => rule.kind === kind && isSame(rule.path)) ?? null;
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
		// Starts with what the page shows now, which can come from its style, its tag, its folder or from the glass of all notes.
		const shared = kind === 'tag' ? ruleForAll(pages) : ruleFor(pages, path, kind === 'note' ? factsOf(this.app, path) : NO_FACTS);
		const rule: PageRule = { id: ruleId(kind), kind, path, glass: shared?.glass ?? defaultPageGlass() };
		this.fresh.add(rule.id);
		this.replacePages([...pages, rule]);
		new PageGlassModal(this, rule, true).open();
	}

	/** What the note of a rule says about itself. A folder says nothing. */
	factsFor({ kind, path }: Pick<PageRule, 'kind' | 'path'>): PageFacts {
		return kind === 'note' ? factsOf(this.app, path) : NO_FACTS;
	}

	get styles(): PageRule[] {
		return stylesAmong(this.data.pages);
	}

	/** Gives a note or a folder this glass, whatever it had before. The same for a style, which is made that way. Returns whether there was room for it. */
	setPageGlass(kind: PageRuleKind, path: string, glass: PageGlass): boolean {
		const own = this.pageRule(kind, path);
		if (own) {
			this.changePageGlass(own.id, glass);
			return true;
		}
		if (this.data.pages.length >= MAX_PAGE_RULES) {
			new Notice(t('pages.add.full', { max: MAX_PAGE_RULES }));
			return false;
		}
		this.replacePages([...this.data.pages, { id: ruleId(kind), kind, path, glass: sanitizePageGlass(glass) }]);
		return true;
	}

	/** Notes that name the style in their properties have to be told the new name by hand. */
	renameStyle(id: string, name: string): void {
		this.replacePages(this.data.pages.map((rule) => (rule.id === id ? { ...rule, path: name } : rule)));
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
		this.replacePages(this.data.pages.map((rule) => (rule.id === id ? { ...rule, glass: next } : rule)));
	}

	/** A dialog says that it is open. It calls what it gets back when it closes, so that nothing of it is kept after that. */
	keepOpen(dialog: { close(): void }): () => void {
		this.dialogs.add(dialog);
		return () => this.dialogs.delete(dialog);
	}

	/** The dialog that has made this rule is closed. */
	settle(id: string): void {
		this.fresh.delete(id);
	}

	removePageRule(id: string): void {
		this.replacePages(this.data.pages.filter((rule) => rule.id !== id));
	}

	/** Pages and wallpapers go along with a file or a folder that was renamed or moved, also in the looks that somebody can go back to. */
	private followFile(from: string, to: string): void {
		if (!this.isReading && this.saveTimer === null) this.renames.length = 0;
		this.renames.push([from, to]);
		this.replacePages(followRename(this.data.pages, from, to));
		const follow = (look: Look): Look => followWallpaper(look, from, to);
		const { confirmed } = this.trial;
		this.trial.follow(follow);
		this.previousLook &&= follow(this.previousLook);
		this.unseenSince &&= follow(this.unseenSince);
		const data = followLooks(this.data, from, to);
		if (data === this.data && this.trial.confirmed === confirmed) return;
		this.data = data;
		this.commit();
		this.settingTab?.update();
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
		this.stopSaving();
		this.saveTimer = window.setTimeout(() => void this.save(), SAVE_DELAY_MS);
	}

	/** Writes a waiting change now. There may be no later, so it tries more than once. */
	private async flush(): Promise<void> {
		for (const wait of LAST_WAITS_MS) {
			if (!this.stopSaving()) return;
			if (wait > 0) await sleep(wait);
			await this.save();
		}
		// With the plugin switched off, nobody is there who would go on trying.
		if (this.isGone) this.stopSaving();
	}

	/** Whether there was a change waiting to be saved. */
	private stopSaving(): boolean {
		if (this.saveTimer === null) return false;
		window.clearTimeout(this.saveTimer);
		this.saveTimer = null;
		return true;
	}

	private async save(): Promise<void> {
		this.saveTimer = null;
		// Settings that nobody has been able to read yet must not be written over.
		this.isSaveDue = this.file.isHeld;
		if (this.isSaveDue) return;
		// An unconfirmed look never reaches the disk: a crash during a trial comes back safe.
		const look = this.trial.confirmed ?? this.data.look;
		const pages = this.data.pages.filter((rule) => !this.fresh.has(rule.id) || !saysNothingNew(this.data.pages, rule, this.factsFor(rule)));
		if (await this.file.save({ ...this.data, look, pages })) {
			this.forgetFailures();
			return;
		}
		// Everything is still in memory, so there is another chance.
		this.saveTimer ??= window.setTimeout(() => void this.save(), TRY_AGAIN_MS);
		this.failedSaves++;
		if (this.failedSaves >= FAILED_SAVES_BEFORE_NOTICE && !this.isGone) this.saveNotice ??= new Notice(t('notice.saveFailed'), 0);
	}

	private forgetFailures(): void {
		this.failedSaves = 0;
		this.saveNotice?.hide();
		this.saveNotice = null;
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
		return ruleFor(this.data.pages, subject, factsOf(this.app, subject));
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
		this.addCommand({
			id: 'use-style',
			name: t('styles.menu'),
			icon: 'swatch-book',
			checkCallback: (checking) => {
				const page = this.styles.length > 0 ? this.currentPage() : null;
				if (page?.kind !== 'note') return false;
				if (!checking) pickStyleFor(this, page.kind, page.path);
				return true;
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

	private async readDataFile(): Promise<string | null> {
		if (!this.manifest.dir) return null;
		const { adapter } = this.app.vault;
		const source = normalizePath(`${this.manifest.dir}/data.json`);
		return (await adapter.exists(source)) ? adapter.read(source) : null;
	}

	/** Something is about to take the place of a damaged file, which may still hold saved looks. `tell` says that it is the defaults. */
	private async backUpDamagedData(text: string, tell = true): Promise<void> {
		if (!this.manifest.dir) return;
		try {
			const target = normalizePath(`${this.manifest.dir}/data-unreadable-${Date.now()}.json`);
			await this.app.vault.adapter.write(target, text);
			if (tell) new Notice(t('notice.unreadable', { path: target }), 0);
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
