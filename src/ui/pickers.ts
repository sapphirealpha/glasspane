import { FuzzySuggestModal, type App, type TFile, type TFolder } from 'obsidian';
import { t } from '../i18n';
import type { PageRule } from '../settings/model';

/** Lets the user pick one of several things by its name. */
class Picker<T> extends FuzzySuggestModal<T> {
	constructor(
		app: App,
		private readonly choices: readonly T[],
		private readonly nameOf: (choice: T) => string,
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
		return this.nameOf(item);
	}

	onChooseItem(item: T): void {
		this.onPick(item);
	}
}

/** One file or folder of the vault. */
export class VaultPicker<T extends TFile | TFolder> extends Picker<T> {
	constructor(app: App, choices: readonly T[], placeholder: string, onPick: (choice: T) => void) {
		super(app, choices, ({ path }) => path, placeholder, onPick);
	}
}

export class TagPicker extends Picker<string> {
	constructor(app: App, tags: readonly string[], onPick: (tag: string) => void) {
		super(app, tags, (tag) => `#${tag}`, t('pages.pick.tag'), onPick);
	}
}

/** One of the user's own styles. */
export class StylePicker extends Picker<PageRule> {
	constructor(app: App, styles: readonly PageRule[], onPick: (style: PageRule) => void) {
		super(app, styles, ({ path }) => path, t('styles.choose'), onPick);
	}
}
