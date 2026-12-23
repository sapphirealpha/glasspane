import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judgeSupport, type HostFacts, type NativeProblem } from '../src/native/window-material';

const WINDOWS_11: HostFacts = {
	platform: 'win32',
	systemVersion: '10.0.22631',
	electronVersion: '39.8.3',
	hasWindow: true,
	nativeFrame: false,
};
const MAC: HostFacts = { ...WINDOWS_11, platform: 'darwin', systemVersion: '15.1' };

void test('native glass is offered only where it works', () => {
	const cases: [string, HostFacts, NativeProblem | null][] = [
		['Windows 11 23H2', WINDOWS_11, null],
		['Windows 11 22H2, the first that works', { ...WINDOWS_11, systemVersion: '10.0.22621' }, null],
		['one build before', { ...WINDOWS_11, systemVersion: '10.0.22620' }, 'windows-version'],
		['Windows 10', { ...WINDOWS_11, systemVersion: '10.0.19045' }, 'windows-version'],
		['unknown Windows version', { ...WINDOWS_11, systemVersion: '' }, 'windows-version'],
		['garbled Windows version', { ...WINDOWS_11, systemVersion: '10.0.x' }, 'windows-version'],
		['first Electron that works', { ...WINDOWS_11, electronVersion: '38.0.0' }, null],
		['old installer', { ...WINDOWS_11, electronVersion: '37.9.9' }, 'installer'],
		['old installer with a one digit version', { ...WINDOWS_11, electronVersion: '9.4.4' }, 'installer'],
		['unknown Electron version', { ...WINDOWS_11, electronVersion: '' }, 'installer'],
		['native window frame', { ...WINDOWS_11, nativeFrame: true }, 'frame'],
		['no access to the window', { ...WINDOWS_11, hasWindow: false }, 'access'],
		['macOS', MAC, null],
		['macOS keeps its frame', { ...MAC, nativeFrame: true }, null],
		['macOS without access', { ...MAC, hasWindow: false }, 'access'],
		['Linux', { ...WINDOWS_11, platform: 'linux', systemVersion: '6.8.0' }, 'linux'],
		['Linux without access', { ...WINDOWS_11, platform: 'linux', hasWindow: false }, 'linux'],
	];
	for (const [label, facts, problem] of cases) {
		assert.deepEqual(judgeSupport(facts), problem === null ? { ok: true } : { ok: false, problem }, label);
	}
});
