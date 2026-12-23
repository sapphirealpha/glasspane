import { ButtonComponent, Modal, Setting, TextAreaComponent, TextComponent, ToggleComponent, type App } from 'obsidian';
import { t } from '../i18n';
import { MAX_NAME_LENGTH, MAX_SAVED_LOOKS, type Look } from '../settings/model';
import { sanitizeName } from '../settings/sanitize';
import { importLook, type ImportResult } from '../settings/transfer';

/** Checked before a chosen file is read at all. An exported look has a few kB. */
const MAX_FILE_BYTES = 1_000_000;

interface ConfirmOptions {
	title: string;
	message: string;
	action: string;
	onConfirm: () => void;
}

/** Asks before something saved is lost. */
export class ConfirmModal extends Modal {
	constructor(app: App, private readonly options: ConfirmOptions) {
		super(app);
	}

	override onOpen(): void {
		const { title, message, action, onConfirm } = this.options;
		this.setTitle(title);
		this.contentEl.createEl('p', { text: message });
		new Setting(this.contentEl)
			.addButton((button) => {
				button
					.setButtonText(action)
					.setDestructive()
					.onClick(() => {
						this.close();
						onConfirm();
					});
			})
			.addButton((button) => {
				button.setButtonText(t('common.cancel')).onClick(() => this.close());
			});
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}

function labelId(row: Setting): string {
	row.nameEl.id ||= `gp-${crypto.randomUUID()}`;
	return row.nameEl.id;
}

function labelBy(control: HTMLElement, row: Setting): void {
	control.setAttribute('aria-labelledby', labelId(row));
}

interface NameOptions {
	title: string;
	action: string;
	initial: string;
	/** Names that other saved looks use. */
	taken: readonly string[];
	onSubmit: (name: string) => void;
}

export class NameModal extends Modal {
	constructor(app: App, private readonly options: NameOptions) {
		super(app);
	}

	override onOpen(): void {
		const { title, action, initial, taken, onSubmit } = this.options;
		this.setTitle(title);
		const row = new Setting(this.contentEl).setName(t('looks.name'));
		const input = new TextComponent(row.controlEl).setValue(initial);
		input.inputEl.maxLength = MAX_NAME_LENGTH;
		labelBy(input.inputEl, row);

		const submit = (): void => {
			const name = sanitizeName(input.getValue());
			if (!name || taken.includes(name)) {
				row.setErrorMessage(t(name ? 'looks.name.taken' : 'looks.name.empty'));
				return;
			}
			this.close();
			onSubmit(name);
		};
		input.onChange(() => row.setErrorMessage(null));
		input.inputEl.addEventListener('keydown', (event) => {
			// While an input method is composing, Enter picks a word and does not submit.
			if (event.key !== 'Enter' || event.isComposing) return;
			event.preventDefault();
			submit();
		});
		new Setting(this.contentEl)
			.addButton((button) => {
				button.setButtonText(action).setCta().onClick(submit);
			})
			.addButton((button) => {
				button.setButtonText(t('common.cancel')).onClick(() => this.close());
			});
		input.inputEl.focus();
		input.inputEl.select();
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}

interface ImportOptions {
	/** False when there is no room for another saved look. */
	canKeep: boolean;
	onImport: (name: string, look: Look, keep: boolean) => void;
}

export class ImportModal extends Modal {
	constructor(app: App, private readonly options: ImportOptions) {
		super(app);
	}

	override onOpen(): void {
		const { contentEl } = this;
		const { canKeep, onImport } = this.options;
		this.setTitle(t('looks.import.name'));

		const source = new Setting(contentEl).setName(t('import.text')).setDesc(t('import.text.desc'));
		const input = new TextAreaComponent(source.controlEl);
		input.inputEl.rows = 8;
		input.inputEl.cols = 40;
		labelBy(input.inputEl, source);
		const file = new Setting(contentEl);
		const found = new Setting(contentEl);
		const keepRow = new Setting(contentEl).setName(t('import.keep')).setDesc(canKeep ? t('import.keep.desc') : t('looks.save.full', { max: MAX_SAVED_LOOKS }));
		const keep = new ToggleComponent(keepRow.controlEl).setValue(canKeep).setDisabled(!canKeep);
		keep.toggleEl.querySelector('input')?.setAttribute('aria-labelledby', labelId(keepRow));
		const actions = new Setting(contentEl);

		let result: ImportResult | null = null;
		const apply = new ButtonComponent(actions.controlEl)
			.setButtonText(t('looks.apply'))
			.setCta()
			.onClick(() => {
				if (!result?.ok) return;
				this.close();
				onImport(result.name || t('looks.name.default'), result.look, keep.getValue());
			});
		actions.addButton((button) => {
			button.setButtonText(t('common.cancel')).onClick(() => this.close());
		});

		const show = (next: ImportResult | null, unreadable = false): void => {
			result = next;
			const problem = unreadable ? 'unreadable' : next && !next.ok ? next.error : null;
			source.setErrorMessage(problem ? t(`import.error.${problem}`) : null);
			found.setName(next?.ok ? t('import.found', { name: next.name || t('looks.name.default') }) : t('import.waiting'));
			found.setDesc(next?.ok ? t('import.found.desc') : '');
			apply.setDisabled(!next?.ok);
		};
		const read = (text: string): void => show(text.trim() ? importLook(text) : null);
		input.onChange(read);

		const picker = file.controlEl.createEl('input', { type: 'file', attr: { accept: '.json', hidden: true } });
		picker.addEventListener('change', () => {
			const chosen = picker.files?.[0];
			if (!chosen) return;
			// Without this, choosing the same file again would not count as a change.
			picker.value = '';
			if (chosen.size > MAX_FILE_BYTES) {
				show({ ok: false, error: 'too-large' });
				return;
			}
			chosen.text().then(
				(text) => {
					input.setValue(text);
					read(text);
				},
				() => show(null, true),
			);
		});
		file.addButton((button) => {
			button.setButtonText(t('import.file')).onClick(() => picker.click());
		});
		show(null);
		input.inputEl.focus();
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
