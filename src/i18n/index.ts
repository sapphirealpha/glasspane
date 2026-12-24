import { getLanguage } from 'obsidian';
import { de } from './de';
import { en, type MessageKey } from './en';
import { es } from './es';
import { fr } from './fr';
import { ja } from './ja';
import { ko } from './ko';
import { zh } from './zh';
import { zhTw } from './zh-tw';

export type { MessageKey } from './en';

type Messages = Record<MessageKey, string>;

/**
 * By the codes that the app has for its languages, in small letters. All but the English texts are put together when
 * they are first asked for: a user needs one of them, and the others would be made at every start for nothing.
 */
const MAKERS: ReadonlyMap<string, () => Messages> = new Map([
	['zh-tw', zhTw],
	['zh', zh],
	['ja', ja],
	['ko', ko],
	['de', de],
	['fr', fr],
	['es', es],
]);
const made = new Map<string, Messages>([['en', en]]);

export const LANGUAGE_CODES: readonly string[] = ['en', ...MAKERS.keys()];

function madeFor(code: string): Messages | undefined {
	const known = made.get(code);
	if (known) return known;
	const messages = MAKERS.get(code)?.();
	if (messages) made.set(code, messages);
	return messages;
}

/** A variety without texts of its own, like British English, has those of its language. Every other language has the English ones. */
export function messagesFor(language: string): Messages {
	const code = language.toLowerCase();
	return madeFor(code) ?? madeFor(code.split('-')[0] ?? code) ?? en;
}

export function t(key: MessageKey, values: Record<string, string | number> = {}): string {
	return messagesFor(getLanguage())[key].replace(/\{(\w+)\}/g, (placeholder, name: string) => String(values[name] ?? placeholder));
}
