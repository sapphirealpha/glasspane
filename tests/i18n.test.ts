import assert from 'node:assert/strict';
import { test } from 'node:test';
import { messagesFor } from '../src/i18n';
import { en, type MessageKey } from '../src/i18n/en';
import { LANGUAGES } from './support/languages';

const KEYS = Object.keys(en) as MessageKey[];
const holes = (text: string): string[] => (text.match(/\{\w+\}/g) ?? []).sort();

void test('every language has every text, with the same placeholders', () => {
	assert.ok(LANGUAGES.size >= 8);
	for (const [code, messages] of LANGUAGES) {
		assert.deepEqual(Object.keys(messages), KEYS, code);
		for (const key of KEYS) {
			const text = messages[key];
			assert.equal(text, text.trim(), `${code} ${key}`);
			assert.ok(text !== '' && !text.includes('  '), `${code} ${key}`);
			assert.deepEqual(holes(text), holes(en[key]), `${code} ${key}: ${text}`);
		}
	}
});

void test('nothing is left in English', () => {
	// A sentence cannot be the same by chance. Single words can, like names of materials.
	const sentences = KEYS.filter((key) => en[key].split(' ').length > 3);
	assert.ok(sentences.length > 150);
	for (const [code, messages] of LANGUAGES) {
		if (messages === en) continue;
		assert.deepEqual(sentences.filter((key) => messages[key] === en[key]), [], code);
		const same = KEYS.filter((key) => messages[key] === en[key]);
		assert.ok(same.length < KEYS.length * 0.06, `${code}: ${same.join(' ')}`);
	}
});

void test('a text that sends the user to a page calls it by the name that it has there', () => {
	const pages = ['safety.title', 'looks.title', 'glass.title', 'wallpaper.title'] as const;
	let checked = 0;
	for (const page of pages) {
		const name = en[page];
		const pointing = KEYS.filter((key) => key !== page && (en[key].includes(`${name} page`) || en[key].includes(`under ${name}`)));
		assert.ok(pointing.length > 0, page);
		for (const [code, messages] of LANGUAGES) {
			for (const key of pointing) {
				assert.ok(messages[key].includes(messages[page]), `${code} ${key} does not name "${messages[page]}": ${messages[key]}`);
				checked += 1;
			}
		}
	}
	assert.ok(checked >= pages.length * LANGUAGES.size);
});

void test('the language of the app decides, and those without a translation see English', () => {
	const at = (code: string): unknown => LANGUAGES.get(code);
	for (const [language, code] of [['zh-TW', 'zh-tw'], ['zh', 'zh'], ['ja', 'ja'], ['ko', 'ko'], ['de', 'de'], ['fr', 'fr'], ['es', 'es'], ['en', 'en']] as const) assert.equal(messagesFor(language), at(code), language);
	assert.equal(messagesFor('en-GB'), en);
	// Not the names of real ones, or whoever adds such a language would have to change this as well.
	for (const other of ['xx-YY', 'xx', '', 'constructor', '-']) assert.equal(messagesFor(other), en, other);
	assert.notEqual(messagesFor('zh'), messagesFor('zh-TW'));
});
