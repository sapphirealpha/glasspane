import assert from 'node:assert/strict';
import { test } from 'node:test';
import { followAll, followPicture } from '../src/pages/page-rules';
import { LookTrial } from '../src/safety/trial';
import { defaultPageGlass, type GlasspaneData, type Look } from '../src/settings/model';
import { followLooks, followWallpaper, moved } from '../src/settings/moves';
import { sanitizeData } from '../src/settings/sanitize';

function withImage(image: string): Look {
	const { look } = sanitizeData({});
	return { ...look, wallpaper: { ...look.wallpaper, kind: 'image', image } };
}

function dataWith(image: string, ...saved: string[]): GlasspaneData {
	return { ...sanitizeData({}), look: withImage(image), saved: saved.map((path, index) => ({ id: String(index), name: path, look: withImage(path) })) };
}

const images = ({ look, saved }: GlasspaneData): string[] => [look, ...saved.map((one) => one.look)].map(({ wallpaper }) => wallpaper.image);

void test('a path goes along with its file and with any folder around it', () => {
	assert.equal(moved('a/sky.png', 'a/sky.png', 'b/sea.png'), 'b/sea.png');
	assert.equal(moved('a/b/sky.png', 'a', 'z/a'), 'z/a/b/sky.png');
	for (const other of ['ab/sky.png', 'a.png', '', 'b/a/sky.png']) assert.equal(moved(other, 'a', 'z'), other);
});

void test('the wallpaper of the window follows its picture, and nothing else of the look changes', () => {
	const look = withImage('pics/sky.png');
	assert.deepEqual(followWallpaper(look, 'pics', 'media/pics'), withImage('media/pics/sky.png'));
	assert.equal(followWallpaper(look, 'pics/sea.png', 'x.png'), look);
	// Without a picture there is nothing to follow, whatever is renamed.
	const none = withImage('');
	assert.equal(followWallpaper(none, 'pics', 'media'), none);
});

void test('saved looks follow as well, each for itself', () => {
	const data = dataWith('sky.png', 'sky.png', 'sea.png', 'pics/sky.png');
	const after = followLooks(data, 'sky.png', 'pics/night.png');
	assert.deepEqual(images(after), ['pics/night.png', 'pics/night.png', 'sea.png', 'pics/sky.png']);
	assert.equal(after.saved[1], data.saved[1]);
	assert.equal(after.pages, data.pages);
	// The look in use need not be among them.
	assert.deepEqual(images(followLooks(data, 'sea.png', 'lake.png')), ['sky.png', 'sky.png', 'lake.png', 'pics/sky.png']);
	assert.equal(followLooks(data, 'note.md', 'other.md'), data);
	// The app reports the files inside a renamed folder as well.
	const again = followLooks(data, 'pics', 'media');
	assert.equal(followLooks(again, 'pics/sky.png', 'media/sky.png'), again);
});

void test('all settings follow several renames in a row, as they do when they are read after them', () => {
	const glass = { ...defaultPageGlass(), image: 'pics/sky.png' };
	const data: GlasspaneData = { ...dataWith('pics/sky.png', 'pics/sky.png'), pages: [{ id: 'a', kind: 'note', path: 'home.md', glass }] };
	const renames = [['pics/sky.png', 'pics/night.png'], ['pics', 'media'], ['home.md', 'start.md']] as const;
	const after = renames.reduce((from, [one, other]) => followAll(from, one, other), data);
	assert.deepEqual([...images(after), after.pages[0]?.glass.image, after.pages[0]?.path], [...Array<string>(3).fill('media/night.png'), 'start.md']);
	// Settings that already know of it come back untouched, or two computers would send them to each other without end.
	for (const [one, other] of [renames[1], renames[2]]) assert.equal(followAll(after, one, other), after);
	assert.equal(followPicture(glass, 'other', 'x'), glass);
	assert.equal(followPicture(glass, 'pics', 'x').image, 'x/sky.png');
});

void test('a look on trial goes back to one whose picture is where it is by then', () => {
	const world = globalThis as unknown as Record<string, unknown>;
	const before = { window: world.window, createSpan: world.createSpan, createFragment: world.createFragment };
	Object.assign(world, { window: { setInterval: () => 1, clearInterval: () => undefined }, createSpan: () => ({ setText: () => undefined }), createFragment: () => null });
	try {
		const restored: Look[] = [];
		const trial = new LookTrial((look) => restored.push(look), () => undefined);
		const follow = (look: Look): Look => followWallpaper(look, 'sky.png', 'pics/sky.png');
		const image = (): string | undefined => trial.confirmed?.wallpaper.image;
		// Without a trial there is nothing to go back to.
		trial.follow(follow);
		assert.equal(image(), undefined);
		trial.start(withImage('sky.png'));
		trial.follow(follow);
		assert.equal(image(), 'pics/sky.png');
		trial.revert();
		assert.deepEqual(restored.map(({ wallpaper }) => wallpaper.image), ['pics/sky.png']);
	} finally {
		Object.assign(world, before);
	}
});
