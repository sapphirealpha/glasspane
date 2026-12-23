import { spawnSync } from 'node:child_process';
import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const outdir = path.join(root, '.test-build');

async function run() {
	const entries = await readdir(path.join(root, 'tests'), { recursive: true });
	const tests = entries.filter((entry) => entry.endsWith('.test.ts')).sort();
	if (tests.length === 0) throw new Error('No *.test.ts files found in tests/');

	await rm(outdir, { recursive: true, force: true });
	try {
		await esbuild.build({
			absWorkingDir: root,
			entryPoints: tests.map((entry) => path.join(root, 'tests', entry)),
			outbase: path.join(root, 'tests'),
			outdir,
			outExtension: { '.js': '.mjs' },
			bundle: true,
			platform: 'node',
			format: 'esm',
			target: 'es2022',
			sourcemap: 'inline',
			alias: { obsidian: path.join(root, 'tests', 'stubs', 'obsidian.ts') },
		});
		// node --test reads its arguments as glob patterns: relative paths with forward slashes
		// keep Windows separators and special characters in the project's own path out of them.
		const files = tests.map((entry) => path.posix.join('.test-build', entry.split(path.sep).join('/').replace(/\.ts$/, '.mjs')));
		const { status, error } = spawnSync(process.execPath, ['--enable-source-maps', '--test', ...files], { cwd: root, stdio: 'inherit' });
		if (error) throw error;
		return status ?? 1;
	} finally {
		await rm(outdir, { recursive: true, force: true });
	}
}

process.exitCode = await run();
