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

## Testing in Obsidian

Do not test in the vault you work in. This plugin changes the whole interface, and an unfinished change can leave it hard to use.

1. Create a new, empty vault for testing.
2. Put `main.js`, `manifest.json` and `styles.css` in `.obsidian/plugins/glasspane` inside that vault, or clone the repository there.
3. Turn on Glasspane under **Settings → Community plugins**. After a rebuild, turn it off and on again.

Restart Obsidian when you go back to an earlier build. In Obsidian 1.15.1 on Windows, turning on a build that was there when the app started, after others had been loaded in its place, can end the whole app. A plugin of a few generated lines does the same, so there is nothing to look for in this one. Loading the same build again, or a new one, never caused it.

If the interface becomes unusable, the recovery section of the [README](README.md#recovery) lists the ways back.

For a change to the look, check a light and a dark theme, page glass in reading and editing mode, both window glass modes if your system has them, a split, a pop-out window and the settings window. Then turn the plugin off: nothing of it may stay behind. Say in the pull request which systems you tested on and what you could not test.

## Rules that shape the code

The Obsidian community directory reviews every plugin, and some of these rules come from there. [docs/architecture.md](docs/architecture.md) gives the reasons.

- All CSS lives in `styles.css`. Code only toggles classes and sets `--gp-*` properties. It creates no `<style>` or `<link>` elements and sets no fixed inline styles.
- Rules about the app start with `body.glasspane` and a feature class. Only elements that belong to the plugin, such as `.gp-page-backdrop` and `.gp-safe`, do without. There is no `!important`.
- No `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `eval`.
- No network access and no telemetry.
- Only `src/native/window-material.ts` touches Electron, and only `src/pages/drawn-views.ts` the colours of the app's graph (`testCSS`). Do not use other undocumented APIs.
- Everything that comes from a file, an import or sync passes through `src/settings/sanitize.ts`.
- `src/style/compile.ts` stays a pure function without access to the page, so that it can be tested.
- Text for users goes through `src/i18n`, in every language. The type check reports missing keys, and the tests look for lost placeholders and for texts that call a page by another name than its title. For a new language, copy `en.ts` to a file named after the code that Obsidian has for it, translate the texts and add it to `LANGUAGES` in `index.ts`.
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
