import type {
	Setting,
	SettingDefinitionEmpty,
	SettingDefinitionRender,
	SettingDropdownControl,
	SettingSliderControl,
} from 'obsidian';
import { t } from '../i18n';
import type { Range } from '../settings/model';
import { normalizeHex } from '../settings/sanitize';
import type { SettingsContext } from './context';

export const percent = (value: number): string => `${value}%`;
export const pixels = (value: number): string => `${value} px`;

export function choice<T extends string>(key: string, values: readonly T[], label: (value: T) => string): SettingDropdownControl {
	return { type: 'dropdown', key, options: Object.fromEntries(values.map((value) => [value, label(value)])) };
}

export function slider(key: string, { min, max, step }: Range, displayFormat: (value: number) => string): SettingSliderControl {
	return { type: 'slider', key, min, max, step, displayFormat };
}

/** A row that only explains something. */
export function note(name: string, desc: string, visible: () => boolean): SettingDefinitionEmpty {
	return { name, desc, visible, searchable: false };
}

interface ButtonRow {
	name: string;
	desc: string;
	button: string;
	onClick: () => void;
	visible?: () => boolean;
	destructive?: boolean;
}

export function buttonRow({ name, desc, button, onClick, visible = () => true, destructive = false }: ButtonRow): SettingDefinitionRender {
	return {
		name,
		desc,
		visible,
		render: (setting) => {
			setting.addButton((component) => {
				component.setButtonText(button).onClick(onClick);
				if (destructive) component.setDestructive();
			});
		},
	};
}

interface LiveNote {
	name: string;
	text: () => string;
	visible: () => boolean;
	/** Adds buttons to the row. */
	extend?: (setting: Setting) => void;
}

/** A small button with an icon at the end of a row. */
export function iconButton(setting: Setting, icon: string, tooltip: string, onClick: () => void): void {
	setting.addExtraButton((button) => {
		button.setIcon(icon).setTooltip(tooltip).onClick(onClick);
	});
}

/** A message whose text depends on what the engine shows right now. */
export function liveNote(context: SettingsContext, { name, text, visible, extend }: LiveNote): SettingDefinitionRender {
	return {
		name,
		visible,
		searchable: false,
		render: (setting) => {
			extend?.(setting);
			return context.watch(setting.settingEl, () => {
				setting.setDesc(text());
			});
		},
	};
}

/** Receives the stored value, or null while the row follows the theme or the app. */
type Sync<T> = (value: T | null) => void;

interface OptionalRow<T> {
	name: string;
	desc: string;
	key: string;
	/** The stored value that means "follow". */
	unset: T | null;
	followsLabel: string;
	followLabel: string;
	format: (value: T) => string;
	addControl: (setting: Setting, change: (value: T) => void, onSync: (sync: Sync<T>) => void) => void;
}

/** A control with a reset button, and a label that tells whether the value is the user's own. */
function optionalRow<T extends string | number>(context: SettingsContext, options: OptionalRow<T>): SettingDefinitionRender {
	const { name, desc, key, unset, followsLabel, followLabel, format, addControl } = options;
	return {
		name,
		desc,
		render: (setting) => {
			const syncs: Sync<T>[] = [];
			setting.nameEl.id = `gp-${key}`;
			setting.addDisplayValue((display) => {
				syncs.push((value) => display.setValue(value === null ? followsLabel : format(value)));
			});
			addControl(
				setting,
				(value) => context.write(key, value),
				(sync) => syncs.push(sync),
			);
			setting.addExtraButton((button) => {
				button
					.setIcon('rotate-ccw')
					.setTooltip(followLabel)
					.onClick(() => context.write(key, unset));
				button.extraSettingsEl.setAttribute('aria-describedby', setting.nameEl.id);
				syncs.push((value) => {
					button.setDisabled(value === null);
				});
			});
			// The app does not tie a row's name to its control, so a screen reader would find it unnamed.
			setting.controlEl.querySelector('input')?.setAttribute('aria-labelledby', setting.nameEl.id);
			let shown: T | null | undefined;
			return context.watch(setting.settingEl, () => {
				const stored = context.read(key) as T | null;
				const value = stored === unset ? null : stored;
				// While the row follows the theme, the theme's value can change under it.
				if (value === shown && value !== null) return;
				shown = value;
				for (const sync of syncs) sync(value);
			});
		},
	};
}

interface OptionalColorRow {
	name: string;
	desc: string;
	key: string;
	/** What the picker shows while the row follows the theme. */
	themeColor: () => string;
}

export function optionalColorRow(context: SettingsContext, { name, desc, key, themeColor }: OptionalColorRow): SettingDefinitionRender {
	return optionalRow<string>(context, {
		name,
		desc,
		key,
		unset: null,
		followsLabel: t('common.followsTheme'),
		followLabel: t('common.followTheme'),
		format: (value) => value,
		addControl: (setting, change, onSync) => {
			setting.addColorPicker((picker) => {
				let filling = false;
				picker.onChange((value) => {
					if (!filling) change(value);
				});
				onSync((value) => {
					const color = value ?? themeColor();
					if (normalizeHex(picker.getValue()) === color) return;
					filling = true;
					picker.setValue(color);
					filling = false;
				});
			});
		},
	});
}

interface OptionalNumberRow {
	name: string;
	desc: string;
	key: string;
	range: Range;
	/** Where the slider rests while the row follows the theme or the app. */
	rest: number;
	follows: 'theme' | 'app';
	format: (value: number) => string;
}

export function optionalNumberRow(context: SettingsContext, options: OptionalNumberRow): SettingDefinitionRender {
	const { name, desc, key, range, rest, follows, format } = options;
	return optionalRow<number>(context, {
		name,
		desc,
		key,
		unset: 0,
		followsLabel: t(follows === 'theme' ? 'common.followsTheme' : 'common.followsApp'),
		followLabel: t(follows === 'theme' ? 'common.followTheme' : 'common.followApp'),
		format,
		addControl: (setting, change, onSync) => {
			setting.addSlider((component) => {
				let filling = false;
				component
					.setLimits(range.min, range.max, range.step)
					.setInstant(true)
					// The label beside it shows the value, or that there is none.
					.setDisplayFormat(() => '')
					.onChange((value) => {
						if (!filling) change(value);
					});
				onSync((value) => {
					const position = value ?? rest;
					if (component.getValue() === position) return;
					filling = true;
					component.setValue(position);
					filling = false;
				});
			});
		},
	});
}
