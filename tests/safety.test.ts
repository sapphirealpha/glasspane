import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Vault } from 'obsidian';
import { BootGuard, type LocalStore } from '../src/safety/boot-guard';
import { CONFLICTING_PLUGINS, conflictsAmong, findConflicts } from '../src/safety/conflicts';
import { isRisky } from '../src/safety/risk';
import { VISIBILITY_TARGETS, defaultLook, type Look } from '../src/settings/model';
import { USUAL_THEME, change, glassLook } from './support/environment';

function memoryStore(initial?: unknown): LocalStore {
	const values = new Map<string, unknown>();
	let first = true;
	return {
		loadLocalStorage: (key) => {
			if (first && initial !== undefined) values.set(key, initial);
			first = false;
			return values.get(key) ?? null;
		},
		saveLocalStorage: (key, data) => {
			first = false;
			values.set(key, data);
		},
	};
}

/** Each start is a new process, so it gets a new guard on the same storage. */
function start(store: LocalStore, finishes: boolean): boolean {
	const guard = new BootGuard(store);
	const paused = guard.begin();
	if (finishes && !paused) guard.succeed();
	return paused;
}

void test('two unfinished starts pause the third, and it stays paused', () => {
	const store = memoryStore();
	assert.deepEqual([start(store, false), start(store, false), start(store, false), start(store, true)], [false, false, true, true]);
});

void test('a finished start clears the count', () => {
	const store = memoryStore();
	const paused = [false, true, false, true, false, false, false].map((finishes) => start(store, finishes));
	assert.deepEqual(paused, [false, false, false, false, false, false, true]);
});

void test('trying again after a pause gives a fresh count', () => {
	const store = memoryStore();
	start(store, false);
	start(store, false);
	const guard = new BootGuard(store);
	assert.equal(guard.begin(), true);
	guard.succeed();
	assert.deepEqual([start(store, false), start(store, false), start(store, false)], [false, false, true]);
});

void test('a damaged count does not lock the look out', () => {
	for (const value of ['2', -5, Number.NaN, {}, [], true]) assert.equal(start(memoryStore(value), false), false, JSON.stringify(value));
});

const risky = (before: Look, after: Look, nativeAvailable = true): boolean => isRisky(before, after, { themes: USUAL_THEME, nativeAvailable });

void test('hiding a part of the interface is risky, once', () => {
	for (const target of VISIBILITY_TARGETS) {
		const [shown, faded, hidden] = ['show', 'fade', 'hide'].map((state) => change(defaultLook(), { [`visibility.${target}`]: state })) as [Look, Look, Look];
		assert.equal(risky(shown, hidden), true, target);
		assert.equal(risky(faded, hidden), true, target);
		assert.equal(risky(shown, faded), false, target);
		assert.equal(risky(hidden, shown), false, target);
		assert.equal(risky(hidden, change(hidden, { 'shape.gap': 3 })), false, target);
	}
});

void test('hiding a second part is risky again', () => {
	const first = change(defaultLook(), { 'visibility.ribbon': 'hide' });
	assert.equal(risky(first, change(first, { 'visibility.statusBar': 'hide' })), true);
});

void test('switching to native glass is risky, changing its details is not', () => {
	const native = change(defaultLook(), { 'glass.mode': 'native' });
	assert.equal(risky(defaultLook(), native), true);
	assert.equal(risky(native, change(native, { 'glass.windowsMaterial': 'mica' })), false);
	assert.equal(risky(native, defaultLook()), false);
	assert.equal(risky(glassLook(), native), true);
	assert.equal(risky(glassLook(), defaultLook()), false);
	assert.equal(risky(defaultLook(), native, false), false, 'without native glass nothing changes but the setting');
});

void test('colours that swallow the text are risky', () => {
	const light = defaultLook();
	assert.equal(risky(light, change(light, { 'colors.light.text': '#f4f4f4' })), true);
	assert.equal(risky(light, change(light, { 'colors.light.background': '#2a2a2a' })), true);
	assert.equal(risky(light, change(light, { 'colors.light.surface': '#2a2a2a' })), true);
	assert.equal(risky(light, change(light, { 'colors.light.text': '#444444' })), false);
	assert.equal(risky(light, change(light, { 'colors.dark.text': '#111111' })), true);
});

void test('dropping one override of a readable pair is judged against the theme', () => {
	const inverted = change(defaultLook(), { 'colors.light.text': '#ffffff', 'colors.light.background': '#000000', 'colors.light.surface': '#000000' });
	assert.equal(risky(defaultLook(), inverted), false);
	assert.equal(risky(inverted, change(inverted, { 'colors.light.background': null, 'colors.light.surface': null })), true);
});

void test('a region tint close to the text is risky in either scheme, but only where it shows', () => {
	const tinted = change(glassLook(), { 'regions.editor.tint.light': '#222222' });
	assert.equal(risky(glassLook(), tinted), true);
	assert.equal(risky(glassLook(), change(glassLook(), { 'regions.menus.tint.dark': '#dadada' })), true);
	const off = change(tinted, { 'regions.editor.enabled': false });
	assert.equal(risky(glassLook(), off), false, 'region switched off');
	assert.equal(risky(off, tinted), true, 'region switched on');
	const noGlass = change(tinted, { 'glass.mode': 'off' });
	assert.equal(risky(glassLook(), noGlass), false, 'glass off');
	assert.equal(risky(noGlass, tinted), true, 'glass on');
	assert.equal(risky(tinted, change(tinted, { 'regions.settings.tint.light': '#222222' })), true, 'a second region');
});

void test('repairing or adjusting an unreadable look is not held up', () => {
	const broken = change(defaultLook(), { 'colors.light.text': '#ffffff' });
	assert.equal(risky(broken, defaultLook()), false);
	assert.equal(risky(broken, change(broken, { 'colors.light.text': '#fafafa' })), false);
});

void test('conflicts are reported by name, whatever the list contains', () => {
	const [[id, name] = ['', '']] = Object.entries(CONFLICTING_PLUGINS);
	assert.deepEqual(conflictsAmong(['calendar', id, 'constructor', '__proto__', 'toString', 7, null]), [name]);
	assert.deepEqual(conflictsAmong(Object.keys(CONFLICTING_PLUGINS)), Object.values(CONFLICTING_PLUGINS));
	assert.equal(Object.hasOwn(CONFLICTING_PLUGINS, 'glasspane'), false);
	for (const value of [null, undefined, 'x', {}, 7]) assert.deepEqual(conflictsAmong(value), []);
});

void test('an absent or broken plugin list means no known conflicts', async (context) => {
	const vault = (content: string | null): Vault =>
		({
			configDir: 'config',
			adapter: {
				exists: (path: string) => Promise.resolve(content !== null && path === 'config/community-plugins.json'),
				read: () => Promise.resolve(content),
			},
		}) as unknown as Vault;
	const warn = context.mock.method(console, 'warn', () => undefined);
	assert.deepEqual(await findConflicts(vault(null)), []);
	assert.deepEqual(await findConflicts(vault('["vitrine"]')), ['Vitrine']);
	assert.equal(warn.mock.callCount(), 0);
	assert.deepEqual(await findConflicts(vault('[')), []);
	assert.equal(warn.mock.callCount(), 1);
});
