import { PluginSettingTab, type App, type SettingDefinitionItem } from 'obsidian';
import { t } from '../i18n';
import type GlasspanePlugin from '../main';
import { SettingsContext } from './context';
import { glassPage, wallpaperPage } from './glass-pages';
import { ICON } from './icon';
import { looksPage } from './looks-page';
import { pagesPage } from './pages-page';
import { regionsPage } from './regions-page';
import { safetyPage } from './safety-page';
import { statusRows } from './status-rows';
import { colorsPage, shapePage, typePage, visibilityPage } from './style-pages';

export class GlasspaneSettingTab extends PluginSettingTab {
	override icon = ICON;
	private readonly context: SettingsContext;

	constructor(app: App, host: GlasspanePlugin) {
		super(app, host);
		this.context = new SettingsContext(app, host, {
			update: () => this.update(),
			refresh: () => this.refreshDomState(),
		});
		app.workspace.onLayoutReady(() => void this.context.checkConflicts());
	}

	override getSettingDefinitions(): SettingDefinitionItem[] {
		const { context } = this;
		return [
			{ name: t('enabled.name'), desc: t('enabled.desc'), control: { type: 'toggle', key: 'enabled' } },
			...statusRows(context),
			{ type: 'group', items: [pagesPage(context)] },
			{
				type: 'group',
				heading: t('settings.window'),
				items: [
					looksPage(context),
					glassPage(context),
					wallpaperPage(context),
					regionsPage(context),
					shapePage(context),
					colorsPage(context),
					typePage(context),
					visibilityPage(),
					safetyPage(context),
				],
			},
		];
	}

	override getControlValue(key: string): unknown {
		return this.context.read(key);
	}

	override setControlValue(key: string, value: unknown): void {
		this.context.write(key, value);
	}

	override update(): void {
		this.context.markCurrent();
		super.update();
	}

	override hide(): void {
		this.context.markHidden();
		super.hide();
	}
}
