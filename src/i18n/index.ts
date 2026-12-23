import { getLanguage } from 'obsidian';
import { en, type MessageKey } from './en';
import { zhTw } from './zh-tw';

export type { MessageKey } from './en';

function table(): Record<MessageKey, string> {
	return getLanguage().toLowerCase() === 'zh-tw' ? zhTw : en;
}

export function t(key: MessageKey, values: Record<string, string | number> = {}): string {
	return table()[key].replace(/\{(\w+)\}/g, (placeholder, name: string) => String(values[name] ?? placeholder));
}
