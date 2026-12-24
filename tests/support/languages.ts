import { LANGUAGE_CODES, messagesFor, type MessageKey } from '../../src/i18n';

/** The texts of every language, by its code. The plugin itself only puts together the one in use. */
export const LANGUAGES: ReadonlyMap<string, Record<MessageKey, string>> = new Map(LANGUAGE_CODES.map((code) => [code, messagesFor(code)]));
