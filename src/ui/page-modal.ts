import { ButtonComponent, Modal, Setting, type DropdownComponent, type EventRef, type ValueComponent } from 'obsidian';
import { t } from '../i18n';
import type GlasspanePlugin from '../main';
import { hiddenPicture, showsDark, shownGlass, withHidden, withShown } from '../pages/dark-picture';
import { alone, carryFocus, firstFocus, sizeOf, switchFocus, type Focus, type Place, type Size } from '../pages/framing';
import type { PageGlassLayer } from '../pages/page-glass';
import { PAGE_STYLES, PAGE_STYLE_IDS, styleOf } from '../pages/page-styles';
import { followPicture, isSameGlass, saysNothingNew, sharedRule } from '../pages/page-rules';
import { framingOf } from '../pages/picture-store';
import { rgbToHex, type Rgb } from '../style/color';
import { LIMITS, PAGE_FILLS, PAGE_FITS, PAGE_SCENES, defaultPageGlass, type PageFill, type PageFit, type PageGlass, type PagePicture, type PageRule, type PageScene, type Range } from '../settings/model';
import { isImage } from './images';
import { VaultPicker } from './pickers';
import { PictureFramer } from './picture-framer';
import { percent, pixels } from './rows';
import { saveAsStyle } from './styles';

const IMAGE_OPTION = 'image';
/** What a picker shows while the color comes from the wallpaper and is not known. */
const NEUTRAL_COLOR = '#808080';
/** A page while none is open that could tell its shape, by itself and with sidebars around it. */
const USUAL_PAGE = { width: 1200, height: 800 };
const USUAL_WINDOW: Place = { frame: { width: 1800, height: 850 }, note: { x: 300, y: 50, ...USUAL_PAGE } };

type NumberKey = 'zoom' | 'blur' | 'opacity' | 'refraction' | 'highlight' | 'shadow' | 'depth' | 'margin' | 'radius';
type ToggleKey = 'sidebars' | 'adaptText' | 'textShadow' | 'capsules' | 'cards';
type InkKey = 'textColor' | 'accentColor';
type ColorKey = 'tint' | 'fillColor' | InkKey;

/** Which of its two pictures a page shows. */
type Mode = 'light' | 'dark';

/** What the view of the picture has found out about it, which takes a moment. */
interface Findings {
	image: string;
	isReadable: boolean;
	hint: string;
	/** The color that the filling takes from it. */
	color: string | null;
	/** Where it lies before anyone has moved it. */
	start: Focus | null;
}

/** What the page in front shows at the moment, or nothing while no page does. */
interface Shown {
	place: Place | null;
	opacity: ReturnType<PageGlassLayer['shownOpacity']>;
	inks: ReturnType<PageGlassLayer['shownInks']>;
}

interface SliderRow {
	key: NumberKey;
	range: Range;
	format: (value: number) => string;
}

const SLIDERS: readonly SliderRow[] = [
	{ key: 'opacity', range: LIMITS.opacity, format: percent },
	{ key: 'blur', range: LIMITS.blur, format: pixels },
	{ key: 'refraction', range: LIMITS.refraction, format: percent },
	{ key: 'highlight', range: LIMITS.highlight, format: percent },
	{ key: 'shadow', range: LIMITS.shadow, format: percent },
	{ key: 'depth', range: LIMITS.depth, format: percent },
	{ key: 'margin', range: LIMITS.pageMargin, format: pixels },
	{ key: 'radius', range: LIMITS.pageRadius, format: pixels },
];

/** For a row of several buttons, which do not fit beside its name in every language. */
const BUTTON_ROW = 'gp-button-row';

/** Sets the glass of one page rule. Every change shows at once, so the dialog stays out of the way of the page. */
export class PageGlassModal extends Modal {
	/** What the page had before, or null when the rule was made for this dialog. */
	private before: PageGlass | null;
	/** When this opened, the page showed the glass of its folder or of all notes. */
	private readonly isBorrowed: boolean;
	/** The glass of all notes before it was replaced from here, null for none. Undefined as long as nobody has done that. */
	private forAllBefore: PageGlass | null | undefined;
	/** Where each picture lay before the switch for the sidebars was used last, and where that has taken it. */
	private readonly carried = new Map<Mode, { from: Focus; to: string }>();
	/** One per row: shows the current values without building the row again, which would lose the focus. */
	private readonly syncs: (() => void)[] = [];
	private stopWatching: (() => void) | null = null;
	private leave: (() => void) | null = null;
	private renamed: EventRef | null = null;
	private recolored: EventRef | null = null;
	private framer: PictureFramer | null = null;
	private found: Findings | null = null;
	/** The image that was picked last, while it loads. */
	private picked = '';
	/** Where the picture lay in a way of showing when that was left, so that the two can be compared. */
	private readonly left = new Map<`${Mode} ${PageFit}`, { image: string; focus: Focus }>();
	private filling = false;
	private shown: Shown = { place: null, opacity: null, inks: null };
	/** The rule as it was last seen. Its path changes when the note is renamed meanwhile. */
	private rule: PageRule;

	constructor(
		private readonly plugin: GlasspanePlugin,
		rule: PageRule,
		isNew: boolean,
	) {
		super(plugin.app);
		this.rule = rule;
		this.before = isNew ? null : rule.glass;
		this.isBorrowed = isNew && this.inherited() !== null;
	}

	/** The glass with the picture that shows in the mode the app is in. `rule.glass` has both. */
	private get glass(): PageGlass {
		return shownGlass(this.rule.glass, this.plugin.pages.isDark);
	}

	/** What gives this page its glass when it has none of its own. */
	private inherited(): PageRule | null {
		return sharedRule(this.plugin.data.pages, this.rule, this.plugin.factsFor(this.rule));
	}

	override onOpen(): void {
		this.containerEl.addClass('gp-page-dialog');
		this.addTurnOn();
		this.addTransparency();
		this.addUnseen();
		this.addInherited();
		this.addStyles();
		this.addOwnStyles();
		this.addToggle('sidebars', (sidebars) => this.useSidebars(sidebars));
		this.addWallpaper();
		this.addFraming();
		for (const slider of SLIDERS) this.addSlider(slider);
		this.addColor('tint');
		this.addToggle('adaptText');
		this.addInk('textColor', 'text');
		this.addInk('accentColor', 'accent');
		this.addToggle('textShadow');
		this.addToggle('capsules');
		this.addToggle('cards');
		this.addForAll();
		this.addActions();
		this.sync();
		this.stopWatching = this.plugin.pages.onDrawn(() => this.sync());
		this.renamed = this.app.vault.on('rename', (file, oldPath) => {
			// What can be taken back shows the picture where it is by then.
			if (this.before) this.before = followPicture(this.before, oldPath, file.path);
			if (this.forAllBefore) this.forAllBefore = followPicture(this.forAllBefore, oldPath, file.path);
			this.sync();
		});
		// Between light and dark mode the picture changes, also where no page is drawn that would tell.
		this.recolored = this.app.workspace.on('css-change', () => this.sync());
		this.leave = this.plugin.keepOpen(this);
	}

	override onClose(): void {
		this.leave?.();
		this.stopWatching?.();
		if (this.renamed) this.app.vault.offref(this.renamed);
		if (this.recolored) this.app.workspace.offref(this.recolored);
		this.framer?.remove();
		this.framer = null;
		// A page that has been given nothing of its own goes on following what it shares. A picture that is still loading will be something.
		if (this.before === null && this.picked === '' && saysNothingNew(this.plugin.data.pages, this.rule, this.plugin.factsFor(this.rule))) this.plugin.removePageRule(this.rule.id);
		this.plugin.settle(this.rule.id);
		this.syncs.length = 0;
		this.contentEl.empty();
	}

	private change(values: Partial<PageGlass>): void {
		// A picture that is still loading does not take the place of what was chosen after it.
		if ('source' in values) this.picked = '';
		this.plugin.changePageGlass(this.rule.id, withShown(this.rule.glass, values, this.plugin.pages.isDark));
		this.sync();
	}

	/** Takes over a whole glass, with the pictures for both modes. */
	private replace(glass: PageGlass): void {
		this.picked = '';
		this.plugin.changePageGlass(this.rule.id, glass);
		this.sync();
	}

	/** Setting a control from code must not count as a choice of the user. */
	private sync(): void {
		const rule = this.plugin.data.pages.find(({ id }) => id === this.rule.id);
		if (!rule) {
			// Removed elsewhere, for example by a synced settings file.
			this.close();
			return;
		}
		this.rule = rule;
		// First and in one go: the answers need the layout of the window, which would be worked out again after each of the changes below.
		const { pages } = this.plugin;
		this.shown = { place: pages.shownPlace(rule.id), opacity: pages.shownOpacity(rule.id), inks: pages.shownInks(rule.id) };
		this.setTitle(this.title());
		this.filling = true;
		for (const sync of this.syncs) sync();
		this.filling = false;
	}

	private title(): string {
		const { kind, path } = this.rule;
		if (kind === 'style') return t('styles.modal.title', { name: path });
		if (kind === 'vault') return t('pages.modal.title', { name: t('pages.all') });
		return t('pages.modal.title', { name: kind === 'tag' ? `#${path}` : (path.split('/').pop() ?? path).replace(/\.md$/, '') });
	}

	/**
	 * Keeps a control at the current value. Setting one makes the app measure it, which would slow down every step of a
	 * drag. A list in a hidden row would be measured as nothing and stay that narrow, so it has to wait until it shows.
	 */
	private keepShown<T>(control: ValueComponent<T>, value: () => T, isShown = (): boolean => true): void {
		this.syncs.push(() => {
			if (isShown() && control.getValue() !== value()) control.setValue(value());
		});
	}

	/** A change made by the user in one of the controls. */
	private choose(values: Partial<PageGlass>): void {
		if (!this.filling) this.change(values);
	}

	private addTurnOn(): void {
		const row = new Setting(this.contentEl)
			.setName(t('pages.off.name'))
			.setDesc(t('pages.off.desc'))
			.addButton((button) => {
				button.setButtonText(t('pages.off.button')).onClick(() => {
					this.plugin.setEnabled(true);
					this.sync();
				});
			});
		this.syncs.push(() => row.settingEl.toggle(!this.plugin.isShowing));
	}

	private addTransparency(): void {
		const row = new Setting(this.contentEl).setName(t('transparency.name')).setDesc(t('transparency.desc'));
		this.syncs.push(() => row.settingEl.toggle(this.plugin.isShowing && this.plugin.engine.status().reducedTransparency));
	}

	/** A note chosen in the list of files need not be open, and one in a floating window has no glass. Then no control has an effect that could be seen. */
	private addUnseen(): void {
		const row = new Setting(this.contentEl).setName(t('pages.unseen.name')).setDesc(t('pages.unseen.desc'));
		this.syncs.push(() => row.settingEl.toggle(this.plugin.isShowing && this.shown.place === null));
	}

	/** Whoever wants to change a glass for all pages that have it should not have to look for it. The row stays after the first change, or everything below it would move away from the pointer. */
	private addInherited(): void {
		const row = new Setting(this.contentEl)
			.setClass(BUTTON_ROW)
			.setDesc(t(this.rule.kind === 'folder' ? 'pages.inherited.desc.folder' : 'pages.inherited.desc'))
			.addButton((button) => {
				button.setButtonText(t('pages.inherited.button')).onClick(() => {
					const shared = this.inherited();
					this.close();
					if (shared) this.plugin.editPageGlass(shared.kind, shared.path);
				});
			});
		this.syncs.push(() => {
			const shared = this.isBorrowed ? this.inherited() : null;
			row.settingEl.toggle(shared !== null);
			if (shared) row.setName(this.inheritedName(shared));
		});
	}

	private inheritedName({ kind, path }: PageRule): string {
		if (kind === 'style') return t('pages.inherited.style', { path });
		if (kind === 'tag') return t('pages.inherited.tag', { path: `#${path}` });
		return kind === 'vault' ? t('pages.inherited.all') : t('pages.inherited.folder', { path });
	}

	/** Makes this the glass of all notes without a rule of their own. Whoever has pressed that too soon can take it back. */
	private addForAll(): void {
		if (this.rule.kind === 'vault' || this.rule.kind === 'style') return;
		const { plugin } = this;
		const row = new Setting(this.contentEl)
			.setClass(BUTTON_ROW)
			.setName(t('pages.forAll'))
			.addButton((button) => {
				const shared = (): PageGlass | null => plugin.pageRule('vault', '')?.glass ?? null;
				const isUsed = (): boolean => isSameGlass(shared(), this.rule.glass);
				button.onClick(() => {
					if (isUsed()) this.undoForAll();
					else {
						const before = shared();
						plugin.changeGlassForAll(this.rule.glass);
						// There can be too many rules for one more. After several times it is the first that counts.
						if (this.forAllBefore === undefined && isUsed()) this.forAllBefore = before;
					}
					this.sync();
				});
				this.syncs.push(() => {
					const canUndo = isUsed() && this.forAllBefore !== undefined;
					button.setButtonText(t(canUndo ? 'pages.forAll.undo' : 'pages.forAll.button')).setDisabled(isUsed() && !canUndo);
					row.setDesc(t(isUsed() ? 'pages.forAll.same' : 'pages.forAll.desc'));
				});
			});
	}

	private undoForAll(): void {
		if (this.forAllBefore === undefined) return;
		this.plugin.changeGlassForAll(this.forAllBefore);
		this.forAllBefore = undefined;
	}

	private addStyles(): void {
		const row = new Setting(this.contentEl).setClass(BUTTON_ROW).setName(t('pages.style')).setDesc(t('pages.style.desc'));
		for (const id of PAGE_STYLE_IDS) {
			const button = new ButtonComponent(row.controlEl).setButtonText(t(`pages.style.${id}`)).onClick(() => this.change(PAGE_STYLES[id]));
			this.syncs.push(() => {
				const isCurrent = styleOf(this.glass) === id;
				button.buttonEl.setAttribute('aria-pressed', String(isCurrent));
				button.buttonEl.toggleClass('mod-cta', isCurrent);
			});
		}
	}

	/** Glass that was saved under a name, and the way to save this one. Not for a style itself, which is one already. */
	private addOwnStyles(): void {
		if (this.rule.kind === 'style') return;
		const { plugin } = this;
		const row = new Setting(this.contentEl).setClass(BUTTON_ROW).setName(t('styles.title')).setDesc(t('styles.row.desc'));
		row.addDropdown((dropdown) => {
			dropdown.selectEl.setAttribute('aria-label', t('styles.choose'));
			dropdown.onChange((id) => {
				const style = this.filling ? undefined : plugin.styles.find((other) => other.id === id);
				if (style) this.replace(style.glass);
			});
			let listed = '';
			this.syncs.push(() => {
				const { styles } = plugin;
				const list = JSON.stringify(styles.map(({ id, path }) => [id, path]));
				if (list !== listed) this.listStyles(dropdown, styles);
				listed = list;
				dropdown.selectEl.toggle(styles.length > 0);
			});
			this.keepShown(dropdown, () => plugin.styles.find(({ glass }) => isSameGlass(glass, this.rule.glass))?.id ?? '', () => plugin.styles.length > 0);
		});
		row.addButton((button) => {
			button.setButtonText(t('styles.save')).onClick(() => saveAsStyle(plugin, this.rule.glass, () => this.sync()));
		});
	}

	private listStyles(dropdown: DropdownComponent, styles: readonly PageRule[]): void {
		dropdown.selectEl.empty();
		dropdown.addOption('', t('styles.choose'));
		for (const { id, path } of styles) dropdown.addOption(id, path);
	}

	private addWallpaper(): void {
		new Setting(this.contentEl).setName(t('pages.wallpaper')).addDropdown((dropdown) => {
			for (const id of PAGE_SCENES) dropdown.addOption(id, t(`pages.scene.${id}`));
			dropdown.addOption(IMAGE_OPTION, t('pages.scene.image')).onChange((value) => {
				if (value !== IMAGE_OPTION) this.choose({ source: 'scene', scene: value as PageScene });
				else if (this.rule.glass.image) this.choose({ source: 'image' });
				else this.pickImage('image');
			});
			dropdown.selectEl.setAttribute('aria-label', t('pages.wallpaper'));
			this.keepShown(dropdown, () => (this.glass.source === 'image' ? IMAGE_OPTION : this.glass.scene));
		});
		const row = new Setting(this.contentEl).setName(t('pages.image')).addButton((button) => {
			button.setButtonText(t('pages.image.button')).onClick(() => this.pickImage('image'));
		});
		this.syncs.push(() => {
			const { source, image } = this.rule.glass;
			row.settingEl.toggle(source === 'image');
			row.setDesc(this.describePicture(image, this.showsDark ? t('pages.image.later', { path: image }) : image, !this.showsDark));
		});
		const dark = new Setting(this.contentEl)
			.setName(t('pages.imageDark'))
			.addButton((button) => {
				button.setButtonText(t('pages.image.button')).onClick(() => this.pickImage('dark'));
			})
			.addExtraButton((button) => {
				button
					.setIcon('rotate-ccw')
					.setTooltip(t('pages.imageDark.reset'))
					.onClick(() => this.replace({ ...this.rule.glass, dark: null }));
				this.syncs.push(() => {
					button.setDisabled(this.rule.glass.dark === null);
				});
			});
		this.syncs.push(() => {
			const { source, image, dark: own } = this.rule.glass;
			dark.settingEl.toggle(source === 'image' && image !== '');
			dark.setDesc(own ? this.describePicture(own.image, t(this.showsDark ? 'pages.imageDark.now' : 'pages.imageDark.later', { path: own.image }), this.showsDark) : t('pages.imageDark.same'));
		});
	}

	private get showsDark(): boolean {
		return showsDark(this.rule.glass, this.plugin.pages.isDark);
	}

	/** What a row says about its picture, or what is wrong with that. Only the one that shows has been tried. */
	private describePicture(path: string, usual: string, isShown: boolean): string {
		if (this.plugin.pages.isMissing(path)) return t('pages.image.missing', { path });
		return isShown && this.isUnreadable() ? t('pages.image.unreadable', { path }) : usual;
	}

	/** True once the file was tried and is not an image that can be shown. */
	private isUnreadable(): boolean {
		return this.found?.image === this.glass.image && !this.found.isReadable;
	}

	private pickImage(target: 'image' | 'dark'): void {
		const images = this.app.vault.getFiles().filter(isImage);
		const picker = new VaultPicker(this.app, images, t('pages.pick.image'), (file) => void this.useImage(file.path, target));
		// Closed without a choice, the list goes back to the wallpaper that is in use.
		picker.setCloseCallback(() => this.sync());
		picker.open();
	}

	/** Another picture starts anew. The part that was chosen of the last one says nothing about it. */
	private async useImage(image: string, target: 'image' | 'dark'): Promise<void> {
		const picked = `${target}:${image}`;
		this.picked = picked;
		const { dark, image: usual } = this.rule.glass;
		if (image === (target === 'dark' ? dark?.image : usual)) {
			this.replace({ ...this.rule.glass, source: 'image' });
			return;
		}
		const picture = await this.plugin.pages.pictureOf({ ...this.rule.glass, source: 'image', image });
		// Another one may have been picked while the file was read.
		if (this.picked !== picked) return;
		const { zoom, focusX, focusY } = defaultPageGlass();
		const chosen: PagePicture = { image, zoom, ...(picture ? firstFocus(sizeOf(picture), this.place(), this.glass.fit) : { focusX, focusY }) };
		this.replace({ ...this.rule.glass, source: 'image', ...(target === 'dark' ? { dark: chosen } : chosen) });
	}

	private place(): Place {
		return this.shown.place ?? this.usualPlace(this.glass.sidebars);
	}

	private usualPlace(withSidebars: boolean): Place {
		return withSidebars ? USUAL_WINDOW : alone(USUAL_PAGE);
	}

	/** The wallpaper fills something else then. A picture stays where it was on the note, and does not slide under a sidebar. */
	private useSidebars(sidebars: boolean): void {
		if (this.filling) return;
		const { mode } = this;
		const { source, fit } = this.glass;
		const from = this.place();
		const place = this.plugin.pages.shownPlace(this.rule.id, sidebars) ?? this.usualPlace(sidebars);
		const focus = source === 'image' ? this.carry(mode, this.glass, fit, () => this.framer?.carried(place) ?? null) : null;
		// Where it lay with the other way of showing was meant for what the wallpaper filled so far.
		this.left.clear();
		this.moveHidden((other, picture, size) => this.carry(other, picture, fit, () => carryFocus(size, { ...picture, fit }, from, place)));
		this.change({ sidebars, ...focus });
	}

	/** Back from where it has just been taken to, a picture returns to the very place where it was. One as high as the window has lost its height on the note. */
	private carry(mode: Mode, { image, zoom, focusX, focusY }: PagePicture, fit: PageFit, onwards: () => Focus | null): Focus | null {
		const key = (focus: Focus): string => JSON.stringify([image, fit, zoom, focus.focusX, focus.focusY]);
		const last = this.carried.get(mode);
		const focus = last?.to === key({ focusX, focusY }) ? last.from : onwards();
		if (focus) this.carried.set(mode, { from: { focusX, focusY }, to: key(focus) });
		else this.carried.delete(mode);
		return focus;
	}

	private get mode(): Mode {
		return this.plugin.pages.isDark ? 'dark' : 'light';
	}

	/**
	 * Both pictures share the way of showing and what they fill. When one of these changes, the one that does not show
	 * needs another place too, or it would lie under a sidebar the next time the mode changes. Its size is in its file.
	 */
	private moveHidden(place: (mode: Mode, picture: PagePicture, size: Size) => Focus | null): void {
		const { isDark } = this.plugin.pages;
		const picture = hiddenPicture(this.rule.glass, isDark);
		if (!picture) return;
		void this.plugin.pages.pictureOf({ ...this.rule.glass, ...picture }).then((file) => {
			const rule = this.plugin.data.pages.find(({ id }) => id === this.rule.id);
			// It may have been moved or replaced while the file was read.
			if (!file || !rule || JSON.stringify(hiddenPicture(rule.glass, isDark)) !== JSON.stringify(picture)) return;
			const focus = place(isDark ? 'light' : 'dark', picture, sizeOf(file));
			if (focus) this.plugin.changePageGlass(rule.id, withHidden(rule.glass, focus, isDark));
			if (this.containerEl.isConnected) this.sync();
		});
	}

	private useFit(fit: PageFit): void {
		if (this.filling) return;
		const { framer, mode } = this;
		const { fit: before } = this.glass;
		const place = this.place();
		this.moveHidden((other, picture, size) => this.refit(other, picture, before, fit, (way) => firstFocus(size, place, way)));
		this.change({ fit, ...this.refit(mode, this.glass, before, fit, (way) => framer?.start(way) ?? null) });
	}

	/** Where a picture lies when it is shown another way. `start` says where it does before anyone has moved it. */
	private refit(mode: Mode, { image, focusX, focusY }: PagePicture, before: PageFit, fit: PageFit, start: (fit: PageFit) => Focus | null): Focus {
		const now = { focusX, focusY };
		this.left.set(`${mode} ${before}`, { image, focus: now });
		const last = this.left.get(`${mode} ${fit}`);
		return switchFocus(now, start(before) ?? now, start(fit) ?? now, last?.image === image ? last.focus : null);
	}

	/** How a picture of the user's own lies on the page. The wallpapers of the plugin are drawn to fit. */
	private addFraming(): void {
		const hasFile = (): boolean => this.glass.source === 'image' && this.glass.image !== '' && !this.plugin.pages.imageMissing(this.glass);
		const hasPicture = (): boolean => hasFile() && !this.isUnreadable();
		const leavesRoom = (): boolean => hasPicture() && this.glass.fit === 'contain';
		const fit = new Setting(this.contentEl).setName(t('pages.fit'));
		this.syncs.push(() => {
			fit.settingEl.toggle(hasPicture());
			fit.setDesc(t(`pages.fit.${this.glass.fit}.desc`));
		});
		fit.addDropdown((dropdown) => {
			for (const id of PAGE_FITS) dropdown.addOption(id, t(`pages.fit.${id}`));
			dropdown.onChange((value) => this.useFit(value as PageFit));
			dropdown.selectEl.setAttribute('aria-label', t('pages.fit'));
			this.keepShown(dropdown, () => this.glass.fit, hasPicture);
		});

		/** A figure that was cut out. Nothing is filled in beside it but a color of the user's own. */
		const isFigure = (): boolean => this.found?.image === this.glass.image && this.found.isReadable && this.found.color === null;
		const fill = new Setting(this.contentEl).setName(t('pages.fill'));
		this.syncs.push(() => {
			fill.settingEl.toggle(leavesRoom());
			fill.setDesc(isFigure() && this.glass.fill !== 'color' ? t('pages.fill.none') : '');
		});
		fill.addDropdown((dropdown) => {
			for (const id of PAGE_FILLS) dropdown.addOption(id, t(`pages.fill.${id}`));
			dropdown.onChange((value) => this.choose({ fill: value as PageFill }));
			dropdown.selectEl.setAttribute('aria-label', t('pages.fill'));
			this.keepShown(dropdown, () => this.glass.fill, leavesRoom);
		});
		const color = this.addColor('fillColor', () => this.found?.color ?? null);
		this.syncs.push(() => {
			color.settingEl.toggle(leavesRoom() && this.glass.fill === 'color');
			if (isFigure() && this.glass.fillColor === null) color.setDesc(t('pages.fillColor.none'));
		});

		const area = new Setting(this.contentEl).addExtraButton((button) => {
			const { zoom, focusX, focusY } = defaultPageGlass();
			const start = (): Partial<PageGlass> => ({ zoom, ...(this.found?.start ?? { focusX, focusY }) });
			button
				.setIcon('rotate-ccw')
				.setTooltip(t('pages.area.reset'))
				.onClick(() => this.change(start()));
			this.syncs.push(() => {
				const wanted = start();
				button.setDisabled(this.glass.zoom === wanted.zoom && this.glass.focusX === wanted.focusX && this.glass.focusY === wanted.focusY);
			});
		});
		const view = this.contentEl.createDiv();
		const framer = new PictureFramer(view, (focus) => this.choose(focus));
		this.framer = framer;
		this.syncs.push(() => {
			area.settingEl.toggle(hasPicture());
			area.setName(t(`pages.area.${this.glass.fit}`)).setDesc(this.found?.hint ?? t(`pages.area.${this.glass.fit}.desc`));
			view.toggle(hasPicture());
			if (hasFile()) void this.showPicture(framer);
		});
		const zoom = this.addSlider({ key: 'zoom', range: LIMITS.zoom, format: percent });
		this.syncs.push(() => zoom.settingEl.toggle(hasPicture()));
	}

	private async showPicture(framer: PictureFramer): Promise<void> {
		const { glass } = this;
		const picture = await this.plugin.pages.pictureOf(glass);
		// Something else may have been chosen while the file was read.
		if (framer !== this.framer || this.glass.image !== glass.image) return;
		if (picture) framer.show(picture, this.place(), framingOf(this.glass));
		const found: Findings = { image: glass.image, isReadable: picture !== null, hint: framer.hint(), color: framer.color(), start: framer.start(this.glass.fit) };
		if (JSON.stringify(found) === JSON.stringify(this.found)) return;
		this.found = found;
		this.sync();
	}

	private addSlider({ key, range, format }: SliderRow): Setting {
		const row = new Setting(this.contentEl).setName(t(`pages.${key}`));
		row.addSlider((slider) => {
			slider
				.setLimits(range.min, range.max, range.step)
				.setInstant(true)
				.setDisplayFormat(format)
				.onChange((value) => this.choose({ [key]: value }));
			slider.sliderEl.setAttribute('aria-label', t(`pages.${key}`));
			this.keepShown(slider, () => this.glass[key]);
		});
		if (key === 'depth') row.setDesc(t('pages.depth.desc'));
		if (key !== 'opacity') return row;
		// Says so when the page shows a stronger veil than the slider asks for.
		this.syncs.push(() => {
			const { opacity: shown } = this.shown;
			const raised = shown !== null && shown > this.glass.opacity;
			row.setDesc(raised ? t('pages.opacity.raised', { value: shown }) : t('pages.opacity.desc'));
		});
		return row;
	}

	/** A color of the user's own, or the one that the drawing finds by itself, which the picker shows where it is known. */
	private addColor(key: ColorKey, found: () => string | null = () => null): Setting {
		const row = new Setting(this.contentEl).setName(t(`pages.${key}`));
		row.addColorPicker((picker) => {
			picker.onChange((value) => this.choose({ [key]: value }));
			this.keepShown(picker, () => this.glass[key] ?? found() ?? NEUTRAL_COLOR);
		});
		row.controlEl.querySelector('input')?.setAttribute('aria-label', t(`pages.${key}`));
		row.addExtraButton((button) => {
			button
				.setIcon('rotate-ccw')
				.setTooltip(t(`pages.${key}.reset`))
				.onClick(() => this.change({ [key]: null }));
			this.syncs.push(() => {
				button.setDisabled(this.glass[key] === null);
			});
		});
		this.syncs.push(() => {
			row.setDesc(t(this.glass[key] === null ? `pages.${key}.auto` : `pages.${key}.own`));
		});
		return row;
	}

	/** A color for text, or for headings and links. The picker shows the one that the text or the headings have, also when it was found automatically. */
	private addInk(key: InkKey, part: 'text' | 'accent'): void {
		const shown = (): { color: Rgb; reads: boolean; isFitted: boolean; isLight: boolean } | null => {
			const { inks } = this.shown;
			return inks && { color: part === 'text' ? inks.text : inks.heading, reads: inks.legible[part], isFitted: inks.sides?.fitted[part] ?? false, isLight: inks.deep };
		};
		const row = this.addColor(key, () => {
			const inks = shown();
			return inks && rgbToHex(inks.color);
		});
		this.syncs.push(() => {
			const { glass } = this;
			if (glass[key] !== null) {
				const ink = shown();
				if (ink?.reads === false) row.setDesc(t(glass.textShadow ? 'pages.ink.faint' : 'pages.ink.plain'));
				else if (ink?.isFitted) row.setDesc(t(ink.isLight ? 'pages.ink.lighter' : 'pages.ink.darker'));
			} else if (!glass.adaptText && glass.textColor === null) row.setDesc(t('pages.ink.theme'));
		});
	}

	private addToggle(key: ToggleKey, choose = (value: boolean): void => this.choose({ [key]: value })): Setting {
		return new Setting(this.contentEl)
			.setName(t(`pages.${key}`))
			.setDesc(t(`pages.${key}.desc`))
			.addToggle((toggle) => {
				toggle.onChange(choose);
				toggle.toggleEl.querySelector('input')?.setAttribute('aria-label', t(`pages.${key}`));
				this.keepShown(toggle, () => this.glass[key]);
			});
	}

	private addActions(): void {
		const row = new Setting(this.contentEl)
			.setClass(BUTTON_ROW)
			.addButton((button) => {
				button
					.setButtonText(t('pages.done'))
					.setCta()
					.onClick(() => this.close());
			})
			.addButton((button) => {
				button.setButtonText(t('pages.undo')).onClick(() => {
					this.undoForAll();
					if (this.before) this.replace(this.before);
					else this.removeAndClose();
				});
			});
		// A style is deleted in the settings, which ask first: notes can depend on it.
		if (this.rule.kind === 'style') return;
		row.addButton((button) => {
			button
				.setButtonText(t('pages.remove'))
				.setDestructive()
				.onClick(() => this.removeAndClose());
		});
		this.syncs.push(() => {
			const shared = this.inherited();
			row.setDesc(shared ? this.remainder(shared) : '');
		});
	}

	/** What the page shows once its own glass is gone. */
	private remainder({ kind, path }: PageRule): string {
		if (kind === 'style') return t('pages.remove.style', { path });
		if (kind === 'tag') return t('pages.remove.tag', { path: `#${path}` });
		return kind === 'vault' ? t('pages.remove.all') : t('pages.remove.folder', { path });
	}

	private removeAndClose(): void {
		this.plugin.removePageRule(this.rule.id);
		this.close();
	}
}
