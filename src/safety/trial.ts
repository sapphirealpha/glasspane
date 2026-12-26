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

	/** Passes the look that a revert returns to through `change`, for what has happened to the vault meanwhile. */
	follow(change: (look: Look) => Look): void {
		if (this.before) this.before = change(this.before);
	}

	start(before: Look): void {
		// A second risky change during a trial still goes back to the look from before the first.
		const origin = this.before ?? before;
		this.dismiss();
		this.before = origin;
		let left = TRIAL_SECONDS;
		let message = this.ask(left);
		this.timer = window.setInterval(() => {
			left -= 1;
			if (left <= 0) this.revert();
			else if (this.isOutOfSight()) message = this.ask(left);
			else message.setText(t('trial.message', { seconds: left }));
		}, 1000);
	}

	/**
	 * Puts the question into the window that is in use, and returns the text that counts down.
	 * The app shows a notice in the window that was in use when it was made. Its settings are a window of their own, so
	 * that is where the question first appears, while what it asks about is in the main window.
	 */
	private ask(left: number): HTMLElement {
		this.notice?.hide();
		const message = createSpan({ text: t('trial.message', { seconds: left }) });
		const content = createFragment((fragment) => {
			fragment.append(message);
			const actions = fragment.createDiv({ cls: 'gp-notice-actions' });
			actions.createEl('button', { cls: 'mod-cta', text: t('trial.keep') }).addEventListener('click', () => this.keep());
			actions.createEl('button', { text: t('trial.revert') }).addEventListener('click', () => this.revert());
		});
		this.notice = new Notice(content, 0);
		this.notice.containerEl.addClass('gp-safe');
		return message;
	}

	/**
	 * The app closes a notice that is clicked anywhere, and one in a window that is closed goes with the window. In a
	 * window that the user has left it cannot be answered either. None of that is an answer, so the question comes back.
	 */
	private isOutOfSight(): boolean {
		const shown = this.notice?.containerEl;
		return !shown?.isConnected || shown.ownerDocument !== activeDocument;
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
