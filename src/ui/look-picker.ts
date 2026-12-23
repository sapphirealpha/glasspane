import { FuzzySuggestModal, type App } from 'obsidian';
import { t } from '../i18n';
import type GlasspanePlugin from '../main';
import { namedLooks, type NamedLook } from './named-looks';

export class LookPicker extends FuzzySuggestModal<NamedLook> {
	constructor(app: App, private readonly plugin: GlasspanePlugin) {
		super(app);
		this.emptyStateText = t('picker.empty');
		this.setPlaceholder(t('picker.placeholder'));
	}

	getItems(): NamedLook[] {
		return namedLooks(this.plugin.data.saved);
	}

	getItemText(item: NamedLook): string {
		return item.name;
	}

	onChooseItem(item: NamedLook): void {
		this.plugin.applyLook(item.look);
	}
}
