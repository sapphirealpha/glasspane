import { ButtonComponent, FuzzySuggestModal, Modal, Setting, type App, type EventRef, type TFile, type TFolder } from 'obsidian';
import { t } from '../i18n';
import type GlasspanePlugin from '../main';
import { PAGE_STYLES, PAGE_STYLE_IDS, styleOf } from '../pages/page-styles';
import { ruleFor } from '../pages/page-rules';
import { LIMITS, PAGE_SCENES, type PageGlass, type PageRule, type PageScene, type Range } from '../settings/model';
import { isImage } from './images';
import { percent, pixels } from './rows';

const IMAGE_OPTION = 'image';
/** What the picker shows while the color comes from the wallpaper. */
const NEUTRAL_TINT = '#808080';

type NumberKey = 'blur' | 'opacity' | 'refraction' | 'highlight' | 'shadow' | 'depth' | 'margin' | 'radius';
type ToggleKey = 'adaptText' | 'textShadow' | 'capsules' | 'cards';

const SLIDERS: readonly { key: NumberKey; range: Range; format: (value: number) => string }[] = [
	{ key: 'opacity', range: LIMITS.opacity, format: percent },
	{ key: 'blur', range: LIMITS.blur, format: pixels },
	{ key: 'refraction', range: LIMITS.refraction, format: percent },
	{ key: 'highlight', range: LIMITS.highlight, format: percent },
	{ key: 'shadow', range: LIMITS.shadow, format: percent },
	{ key: 'depth', range: LIMITS.depth, format: percent },
	{ key: 'margin', range: LIMITS.pageMargin, format: pixels },
	{ key: 'radius', range: LIMITS.pageRadius, format: pixels },
];

/** Lets the user pick one file or folder of the vault. */
export class VaultPicker<T extends TFile | TFolder> extends FuzzySuggestModal<T> {
	constructor(
		app: App,
		private readonly choices: readonly T[],
		placeholder: string,
		private readonly onPick: (choice: T) => void,
	) {
		super(app);
		this.setPlaceholder(placeholder);
		this.emptyStateText = t('pages.pick.empty');
	}

	getItems(): T[] {
		return [...this.choices];
	}

	getItemText(item: T): string {
		return item.path;
	}

	onChooseItem(item: T): void {
		this.onPick(item);
	}
}

/** Sets the glass of one page rule. Every change shows at once, so the dialog stays out of the way of the page. */
export class PageGlassModal extends Modal {
	/** What the page had before, or null when the rule was made for this dialog. */
	private readonly before: PageGlass | null;
	/** A new rule for a note that shows the glass of its folder. Without a change it should go on following the folder. */
	private isCopyOfFolder: boolean;
	/** One per row: shows the current values without building the row again, which would lose the focus. */
	private readonly syncs: (() => void)[] = [];
	private stopWatching: (() => void) | null = null;
	private renamed: EventRef | null = null;
	private filling = false;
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
		this.isCopyOfFolder = isNew && this.folderRule() !== null;
	}

	private get glass(): PageGlass {
		return this.rule.glass;
	}

	/** The folder that gives this note its glass when the note has none of its own. */
	private folderRule(): PageRule | null {
		return this.rule.kind === 'note' ? ruleFor(this.plugin.data.pages.filter(({ id }) => id !== this.rule.id), this.rule.path) : null;
	}

	override onOpen(): void {
		this.containerEl.addClass('gp-page-dialog');
		this.addTurnOn();
		this.addTransparency();
		this.addStyles();
		this.addWallpaper();
		for (const slider of SLIDERS) this.addSlider(slider);
		this.addTint();
		this.addToggle('adaptText');
		this.addToggle('textShadow');
		this.addToggle('capsules');
		this.addToggle('cards');
		this.addActions();
		this.sync();
		this.stopWatching = this.plugin.pages.onDrawn(() => this.sync());
		this.renamed = this.app.vault.on('rename', () => this.sync());
		// Left open, it would go on writing the settings of a plugin that is no longer there.
		this.plugin.register(() => this.close());
	}

	override onClose(): void {
		this.stopWatching?.();
		if (this.renamed) this.app.vault.offref(this.renamed);
		if (this.isCopyOfFolder) this.plugin.removePageRule(this.rule.id);
		this.syncs.length = 0;
		this.contentEl.empty();
	}

	private change(values: Partial<PageGlass>): void {
		this.isCopyOfFolder = false;
		this.plugin.changePageGlass(this.rule.id, { ...this.glass, ...values });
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
		const name = rule.path.split('/').pop() ?? rule.path;
		this.setTitle(t('pages.modal.title', { name: name.replace(/\.md$/, '') }));
		this.filling = true;
		for (const sync of this.syncs) sync();
		this.filling = false;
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

	private addStyles(): void {
		const row = new Setting(this.contentEl).setName(t('pages.style')).setDesc(t('pages.style.desc'));
		for (const id of PAGE_STYLE_IDS) {
			const button = new ButtonComponent(row.controlEl).setButtonText(t(`pages.style.${id}`)).onClick(() => this.change(PAGE_STYLES[id]));
			this.syncs.push(() => {
				const isCurrent = styleOf(this.glass) === id;
				button.buttonEl.setAttribute('aria-pressed', String(isCurrent));
				button.buttonEl.toggleClass('mod-cta', isCurrent);
			});
		}
	}

	private addWallpaper(): void {
		new Setting(this.contentEl).setName(t('pages.wallpaper')).addDropdown((dropdown) => {
			for (const id of PAGE_SCENES) dropdown.addOption(id, t(`pages.scene.${id}`));
			dropdown.addOption(IMAGE_OPTION, t('pages.scene.image')).onChange((value) => {
				if (value !== IMAGE_OPTION) this.choose({ source: 'scene', scene: value as PageScene });
				else if (this.glass.image) this.choose({ source: 'image' });
				else this.pickImage();
			});
			dropdown.selectEl.setAttribute('aria-label', t('pages.wallpaper'));
			this.syncs.push(() => {
				const { source, scene } = this.glass;
				dropdown.setValue(source === 'image' ? IMAGE_OPTION : scene);
			});
		});
		const row = new Setting(this.contentEl).setName(t('pages.image')).addButton((button) => {
			button.setButtonText(t('pages.image.button')).onClick(() => this.pickImage());
		});
		this.syncs.push(() => {
			const { glass } = this;
			row.settingEl.toggle(glass.source === 'image');
			row.setDesc(this.plugin.pages.imageMissing(glass) ? t('pages.image.missing', { path: glass.image }) : glass.image);
		});
	}

	private pickImage(): void {
		const images = this.app.vault.getFiles().filter(isImage);
		const picker = new VaultPicker(this.app, images, t('pages.pick.image'), (file) => this.change({ source: 'image', image: file.path }));
		// Closed without a choice, the list goes back to the wallpaper that is in use.
		picker.setCloseCallback(() => this.sync());
		picker.open();
	}

	private addSlider({ key, range, format }: (typeof SLIDERS)[number]): void {
		const row = new Setting(this.contentEl).setName(t(`pages.${key}`));
		row.addSlider((slider) => {
			slider
				.setLimits(range.min, range.max, range.step)
				.setInstant(true)
				.setDisplayFormat(format)
				.onChange((value) => this.choose({ [key]: value }));
			slider.sliderEl.setAttribute('aria-label', t(`pages.${key}`));
			this.syncs.push(() => {
				if (slider.getValue() !== this.glass[key]) slider.setValue(this.glass[key]);
			});
		});
		if (key === 'depth') row.setDesc(t('pages.depth.desc'));
		if (key !== 'opacity') return;
		// Says so when the page shows a stronger veil than the slider asks for.
		this.syncs.push(() => {
			const shown = this.plugin.pages.shownOpacity(this.rule.id);
			const raised = shown !== null && shown > this.glass.opacity;
			row.setDesc(raised ? t('pages.opacity.raised', { value: shown }) : t('pages.opacity.desc'));
		});
	}

	private addTint(): void {
		const row = new Setting(this.contentEl).setName(t('pages.tint'));
		row.addColorPicker((picker) => {
			picker.onChange((value) => this.choose({ tint: value }));
			this.syncs.push(() => {
				const color = this.glass.tint ?? NEUTRAL_TINT;
				if (picker.getValue() !== color) picker.setValue(color);
			});
		});
		row.controlEl.querySelector('input')?.setAttribute('aria-label', t('pages.tint'));
		row.addExtraButton((button) => {
			button
				.setIcon('rotate-ccw')
				.setTooltip(t('pages.tint.reset'))
				.onClick(() => this.change({ tint: null }));
			this.syncs.push(() => button.setDisabled(this.glass.tint === null));
		});
		this.syncs.push(() => row.setDesc(t(this.glass.tint === null ? 'pages.tint.auto' : 'pages.tint.own')));
	}

	private addToggle(key: ToggleKey): void {
		new Setting(this.contentEl)
			.setName(t(`pages.${key}`))
			.setDesc(t(`pages.${key}.desc`))
			.addToggle((toggle) => {
				toggle.onChange((value) => this.choose({ [key]: value }));
				toggle.toggleEl.querySelector('input')?.setAttribute('aria-label', t(`pages.${key}`));
				this.syncs.push(() => {
					if (toggle.getValue() !== this.glass[key]) toggle.setValue(this.glass[key]);
				});
			});
	}

	private addActions(): void {
		const row = new Setting(this.contentEl)
			.addButton((button) => {
				button
					.setButtonText(t('pages.done'))
					.setCta()
					.onClick(() => {
						this.isCopyOfFolder = false;
						this.close();
					});
			})
			.addButton((button) => {
				button.setButtonText(t('pages.undo')).onClick(() => {
					if (this.before) this.change(this.before);
					else this.removeAndClose();
				});
			})
			.addButton((button) => {
				button
					.setButtonText(t('pages.remove'))
					.setDestructive()
					.onClick(() => this.removeAndClose());
			});
		this.syncs.push(() => {
			const folder = this.folderRule();
			row.setDesc(folder ? t('pages.remove.folder', { path: folder.path }) : '');
		});
	}

	private removeAndClose(): void {
		this.plugin.removePageRule(this.rule.id);
		this.close();
	}
}
