import { Notice } from 'obsidian';
import { t } from '../i18n';
import type { Look } from '../settings/model';

const TRIAL_SECONDS = 15;

/**
 * Risky changes apply at once but have to be confirmed, like a display
 * resolution change. No answer means the previous look comes back.
 */
export class LookTrial {
	private notice: Notice | null = null;
	private timer: number | null = null;
	private before: Look | null = null;

	constructor(private readonly restore: (look: Look) => void, private readonly settle: () => void) {}

	/** The last confirmed look while a trial runs. This is what belongs on disk until then. */
	get confirmed(): Look | null {
		return this.before;
	}

	start(before: Look): void {
		// A second risky change during a trial still goes back to the look from before the first.
		const origin = this.before ?? before;
		this.dismiss();
		this.before = origin;
		let left = TRIAL_SECONDS;
		const text = (): string => t('trial.message', { seconds: left });
		const message = createSpan({ text: text() });
		const content = createFragment((fragment) => {
			fragment.append(message);
			const actions = fragment.createDiv({ cls: 'gp-notice-actions' });
			actions.createEl('button', { cls: 'mod-cta', text: t('trial.keep') }).addEventListener('click', () => this.keep());
			actions.createEl('button', { text: t('trial.revert') }).addEventListener('click', () => this.revert());
		});
		this.notice = new Notice(content, 0);
		this.notice.containerEl.addClass('gp-safe');
		this.timer = window.setInterval(() => {
			left -= 1;
			if (left <= 0) this.revert();
			else message.setText(text());
		}, 1000);
	}

	keep(): void {
		if (!this.before) return;
		this.dismiss();
		this.settle();
	}

	revert(): void {
		const { before } = this;
		if (!before) return;
		this.dismiss();
		this.restore(before);
	}

	private dismiss(): void {
		if (this.timer !== null) window.clearInterval(this.timer);
		this.notice?.hide();
		this.timer = null;
		this.notice = null;
		this.before = null;
	}
}
