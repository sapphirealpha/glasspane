# Contributing

Bug reports, translations and code are welcome. For a larger change, open an issue first so that nobody works on something that does not fit.

## Setup

You need Node.js 22 or later.

```sh
npm ci
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Builds `main.js` and rebuilds it when a source file changes |
| `npm run build` | Checks the types and builds `main.js` for release |
| `npm run lint` | Runs both linters; `npm run lint:ts` and `npm run lint:css` run one |
| `npm test` | Runs the tests |

Run `npm run build`, `npm run lint` and `npm test` before you open a pull request. The same checks run on Windows, macOS and Linux.

The tests work without a browser. They hold the arithmetic of the glass and the words of the stylesheet, but none of them looks at a picture: where one runs the drawing itself (`src/pages/bake.ts`), it is on a canvas that only writes down what is done to it. After a change to it, compare the same page before and after in Obsidian, pixel for pixel where nothing should have changed. Compare pictures of the window, or canvases that were read in both builds at the same moments: a canvas that a script has read back a few times is drawn in main memory from then on, and a shadow comes out a step or two different there.

## Testing in Obsidian

Do not test in the vault you work in. This plugin changes the whole interface, and an unfinished change can leave it hard to use.

1. Create a new, empty vault for testing.
2. Put `main.js`, `manifest.json` and `styles.css` in `.obsidian/plugins/glasspane` inside that vault, or clone the repository there.
3. Turn on Glasspane under **Settings → Community plugins**. After a rebuild, turn it off and on again.

Restart Obsidian when you go back to an earlier build. In Obsidian 1.15.1 on Windows, turning on a build that was there when the app started, after others had been loaded in its place, can end the whole app. A plugin of a few generated lines does the same, so there is nothing to look for in this one. Loading the same build again, or a new one, never caused it.

If the interface becomes unusable, the recovery section of the [README](README.md#recovery) lists the ways back.

For a change to the look, check a light and a dark theme, page glass in reading and editing mode, both window glass modes if your system has them, a split, a pop-out window and the settings window. Then turn the plugin off: nothing of it may stay behind. Say in the pull request which systems you tested on and what you could not test.

A picture that looks right says nothing about the mouse. Whatever touches an element of the app, also a rule that only adds a shadow, can change which element lies on top and takes the mouse. So use every view that the change reaches the way it is used, with the plugin on:

- A graph: drag its background and one of its dots, zoom with the wheel, click a dot. The local graph too.
- A canvas: drag a card, pull at its edge, write in it, move and zoom the whole canvas.
- A base, a PDF, a drawing of Excalidraw: click, select, scroll and draw in them.
- A note: click into the text, select by dragging, tick a checkbox, follow a link, fold a heading, drag the scrollbar.
- The frame around them: drag the edge of a sidebar and the edge between two notes, drag a tab behind another and to the edge of a pane, where the app shows what a split would look like, open a menu. While an edge is dragged, the glass has to be where its pane is in every frame: film the drag, or stop in the middle of it with the button held down, and look. For two seconds the glass is then the one that was fitted to its place, and after that the picture that is worked out.
- The edges: turn the wheel with the pointer at the very edge of a tab, write on until the note has to scroll, push the pointer into the corner of the screen and press.
- A change that asks whether to keep it, made from the settings window: the question has to be there after that window is closed, too.
- The cards layout, if the change is near it: take the edge of the right sidebar, and look at it once in a language that is written from right to left.

Once a graph on glass could not be moved at all, because a filter on the frame that it is painted in had lifted that frame over the canvas with which the app takes the mouse. Every check until then had compared pictures.

If the change could cost time while something is dragged, count the frames of a real drag, in turn with the build before it, several times each. The pace of a laptop drifts, and a recording of what the browser does makes styles and the graphics card several times slower than they are.

## Rules that shape the code

The Obsidian community directory reviews every plugin, and some of these rules come from there. [docs/architecture.md](docs/architecture.md) gives the reasons.

- All CSS lives in `styles.css`. Code only toggles classes and sets `--gp-*` properties. The one exception is in `src/pages/drawn-views.ts`: the body has the colours of a page for the moment in which a graph looks them up, and the card of a canvas is given those of the page it lies on. It creates no `<style>` or `<link>` elements and sets no fixed inline styles.
- Rules about the app start with `body.glasspane` and a feature class. Only elements that belong to the plugin, such as `.gp-page-backdrop` and `.gp-safe`, do without. There is no `!important`.
- No rule looks at the inline style of anything but the element that it styles: `[style] svg` has the browser search a whole sidebar for icons in every frame of a drag. The element says what it is in a variable, and what stands in it asks with `@container style()`. A test checks this, and `.stylelintrc.json` lets that one feature pass, which the lint knows as partly supported because only variables can be asked about.
- No `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `eval`.
- No network access and no telemetry.
- Only `src/native/window-material.ts` touches Electron, only `src/pages/drawn-views.ts` the colours of the app's graph (`testCSS`), and only `src/pages/page-glass.ts` the editor that a note keeps (`editor.cm`, which the typings leave out and the documentation for developers shows). Each of them does without when the thing is gone. Do not use other undocumented APIs.
- Everything that comes from a file, an import or sync passes through `src/settings/sanitize.ts`.
- `src/style/compile.ts` stays a pure function without access to the page, so that it can be tested.
- Text for users goes through `src/i18n`, in every language. Each language but English is a function that puts its texts together, so that only the one in use is built. The type check reports missing keys, and the tests look for lost placeholders and for texts that call a page by another name than its title. For a new language, copy the file of another one, `de.ts` for example, to a file named after the code that Obsidian has for it, translate the texts and add it to `MAKERS` in `index.ts`.
- A change that could lock someone out of the interface has to count as risky in `src/safety/risk.ts`.
- No new dependencies without a good reason, and no comments that switch off a lint rule.

## Licence of contributions

Contributions are under the [MIT licence](LICENSE), like the rest of the project. Submit only work that you may license that way. In particular, do not paste code or CSS from:

- plugins or themes under the GPL,
- Obsidian's own `app.css`,
- Shadertoy.

Rewriting such code line by line is still copying. If you use something under a compatible licence, name the source in the pull request.

## Commits

Work on a branch. Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/), for example `fix: keep the status bar readable in light mode`. One commit does one thing.

## Releasing

For maintainers. Before the repository goes public, enable **Private vulnerability reporting** in its settings under **Advanced Security**, because [SECURITY.md](SECURITY.md) depends on it.

1. Update `CHANGELOG.md`: replace "Unreleased" with the date. For the first release, also remove the "not published yet" line from both READMEs. Commit.
2. Set the version. This updates `package.json` and `manifest.json`, adds a line to `versions.json`, and creates a commit and a tag.

   ```sh
   npm version patch -m "chore: release %s"
   ```

   The first release is already at 0.1.0, so use `npm version 0.1.0 --allow-same-version -m "chore: release %s"` for it. Obsidian expects tags like `1.2.3`, without a `v`; `.npmrc` takes care of that.
3. Push the commit and the tag. The release workflow checks, builds and attests the files and creates a draft release.
4. Read the draft on GitHub and publish it.
