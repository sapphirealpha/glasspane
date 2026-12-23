import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultData, defaultLook } from '../src/settings/model';
import { getPath, withPath } from '../src/settings/path';
import { sanitizeData } from '../src/settings/sanitize';

function deepFreeze<T extends object>(value: T): T {
	for (const child of Object.values(value)) if (typeof child === 'object' && child !== null) deepFreeze(child);
	return Object.freeze(value);
}

void test('withPath changes one leaf in a copy and shares the rest', () => {
	const before = deepFreeze(defaultLook());
	const after = withPath(before, 'regions.editor.tint.dark', '#123456');
	assert.equal(getPath(after, 'regions.editor.tint.dark'), '#123456');
	assert.deepEqual(before, defaultLook());
	assert.equal(after.regions.menus, before.regions.menus);
	assert.equal(after.glass, before.glass);
});

void test('paths that lead nowhere change nothing', () => {
	const look = defaultLook();
	for (const path of ['', '.', 'nope', 'glass.nope', 'glass.nope.deeper', 'glass.mode.length', 'glass.mode.deeper', 'glass..mode', 'glass.', '.glass', 'glass.popouts.x']) {
		assert.deepEqual(withPath(look, path, 'x'), defaultLook(), path);
		assert.equal(getPath(look, path), undefined, path);
	}
});

void test('prototype paths are harmless', () => {
	for (const path of ['__proto__', '__proto__.polluted', 'constructor', 'constructor.prototype.polluted', 'glass.__proto__.polluted', 'glass.constructor.name', 'toString']) {
		const look = withPath(defaultLook(), path, 'x');
		assert.deepEqual(look, defaultLook(), path);
		assert.equal(Object.getPrototypeOf(look), Object.prototype, path);
		assert.equal(getPath(look, path), undefined, path);
	}
	assert.equal(Object.hasOwn(Object.prototype, 'polluted'), false);
	assert.equal(typeof Object.prototype.toString, 'function');
});

void test('a path through a list never costs the saved looks', () => {
	const data = { ...defaultData(), saved: [{ id: 'a', name: 'Old', look: defaultLook() }] };
	assert.equal(sanitizeData(withPath(data, 'saved.0.name', 'New')).saved.length, 1);
});
