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

/** By the codes that the app has for its languages, in small letters. */
export const LANGUAGES: ReadonlyMap<string, Record<MessageKey, string>> = new Map<string, Record<MessageKey, string>>([
	['en', en],
	['zh-tw', zhTw],
	['zh', zh],
	['ja', ja],
	['ko', ko],
	['de', de],
	['fr', fr],
	['es', es],
]);

/** A variety without texts of its own, like British English, has those of its language. Every other language has the English ones. */
export function messagesFor(language: string): Record<MessageKey, string> {
	const code = language.toLowerCase();
	return LANGUAGES.get(code) ?? LANGUAGES.get(code.split('-')[0] ?? code) ?? en;
}

export function t(key: MessageKey, values: Record<string, string | number> = {}): string {
	return messagesFor(getLanguage())[key].replace(/\{(\w+)\}/g, (placeholder, name: string) => String(values[name] ?? placeholder));
}
