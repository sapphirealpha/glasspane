import { LANGUAGE_CODES, messagesFor, type MessageKey } from '../../src/i18n';

/** The texts of every language, by its code. The plugin itself only puts together the one in use. */
export const LANGUAGES: ReadonlyMap<string, Record<MessageKey, string>> = new Map(LANGUAGE_CODES.map((code) => [code, messagesFor(code)]));

// A code that the plugin cannot find, one with a capital letter for example, would get the English texts here, and its own would never be looked at.
if (new Set(LANGUAGES.values()).size !== LANGUAGE_CODES.length) throw new Error('A language has no texts of its own. Is its code written in small letters?');
