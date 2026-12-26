import { ButtonComponent, Modal, Setting, TextAreaComponent, TextComponent, ToggleComponent, type App } from 'obsidian';
import { t } from '../i18n';
import { MAX_NAME_LENGTH, MAX_SAVED_LOOKS } from '../settings/model';
import { sanitizeName } from '../settings/sanitize';
import type { ImportError } from '../settings/transfer';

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
	/** Names that others of the kind use. */
	taken: readonly string[];
	takenMessage: string;
	onSubmit: (name: string) => void;
}

export class NameModal extends Modal {
	constructor(app: App, private readonly options: NameOptions) {
		super(app);
	}

	override onOpen(): void {
		const { title, action, initial, taken, takenMessage, onSubmit } = this.options;
		this.setTitle(title);
		const row = new Setting(this.contentEl).setName(t('looks.name'));
		const input = new TextComponent(row.controlEl).setValue(initial);
		input.inputEl.maxLength = MAX_NAME_LENGTH;
		labelBy(input.inputEl, row);

		const submit = (): void => {
			const name = sanitizeName(input.getValue());
			if (!name || taken.includes(name)) {
				row.setErrorMessage(name ? takenMessage : t('looks.name.empty'));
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
}

type ReadResult<T> = { ok: true; name: string; content: T } | { ok: false; error: ImportError };

interface ImportOptions<T> {
	title: string;
	/** What the button says. */
	action: string;
	/** Shown until something was found, and once it was. */
	waiting: string;
	foundName: (name: string) => string;
	found: string;
	/** For a file without a name. */
	fallbackName: string;
	/** Where the texts for looks do not fit. */
	errors?: Partial<Record<ImportError, string>>;
	read: (text: string) => ReadResult<T>;
	/** Offers to save it as well. False when there is no room for another one. */
	canKeep?: boolean;
	onImport: (name: string, content: T, keep: boolean) => void;
}

/** Reads something that was shared as text or as a file. */
export class ImportModal<T> extends Modal {
	constructor(app: App, private readonly options: ImportOptions<T>) {
		super(app);
	}

	override onOpen(): void {
		const { contentEl } = this;
		const { title, action, waiting, foundName, found: foundText, fallbackName, errors = {}, read: open, canKeep, onImport } = this.options;
		this.setTitle(title);

		const source = new Setting(contentEl).setName(t('import.text')).setDesc(t('import.text.desc'));
		const input = new TextAreaComponent(source.controlEl);
		input.inputEl.rows = 8;
		input.inputEl.cols = 40;
		labelBy(input.inputEl, source);
		const file = new Setting(contentEl);
		const found = new Setting(contentEl);
		const keep = canKeep === undefined ? null : this.addKeep(canKeep);
		const actions = new Setting(contentEl);

		let result: ReadResult<T> | null = null;
		const apply = new ButtonComponent(actions.controlEl)
			.setButtonText(action)
			.setCta()
			.onClick(() => {
				if (!result?.ok) return;
				this.close();
				onImport(result.name || fallbackName, result.content, keep?.getValue() ?? false);
			});
		actions.addButton((button) => {
			button.setButtonText(t('common.cancel')).onClick(() => this.close());
		});

		const show = (next: ReadResult<T> | null, unreadable = false): void => {
			result = next;
			const problem = next && !next.ok ? (errors[next.error] ?? t(`import.error.${next.error}`)) : null;
			source.setErrorMessage(unreadable ? t('import.error.unreadable') : problem);
			found.setName(next?.ok ? foundName(next.name || fallbackName) : waiting);
			found.setDesc(next?.ok ? foundText : '');
			apply.setDisabled(!next?.ok);
		};
		const read = (text: string): void => show(text.trim() ? open(text) : null);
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

	private addKeep(canKeep: boolean): ToggleComponent {
		const row = new Setting(this.contentEl).setName(t('import.keep')).setDesc(canKeep ? t('import.keep.desc') : t('looks.save.full', { max: MAX_SAVED_LOOKS }));
		const keep = new ToggleComponent(row.controlEl).setValue(canKeep).setDisabled(!canKeep);
		keep.toggleEl.querySelector('input')?.setAttribute('aria-labelledby', labelId(row));
		return keep;
	}
}
