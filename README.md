# Glasspane

English | [繁體中文](README.zh-TW.md)

Glasspane is an Obsidian desktop plugin that puts glass on the notes you pick. A home page, for example, can lie on a sheet of clear glass over a wallpaper of its own, with bent light along the edge and floating buttons, while every other note stays as it is. Or one glass is there for all notes, and those with settings of their own keep them. If you like, the wallpaper fills the whole window, and the sidebars turn to glass with it. The plugin can also restyle the rest of the window: shape, colors, fonts, which parts are visible, and glass over the whole interface if you want it.

![The whole window on one wallpaper: the note, the sidebar and all bars are clear glass, and the edges of the panels bend the picture behind them](docs/images/window-dark.webp)

| On a bright wallpaper the text turns dark | Glass for one note, and none for its neighbor |
| --- | --- |
| ![The same window on a bright desert, with dark text](docs/images/window-light.webp) | ![Two notes side by side, the left one on glass over colored spheres, the right one in the default theme](docs/images/one-note.webp) |

The wallpapers in these pictures are drawn by the plugin, on the default theme of Obsidian.

## Requirements

- Obsidian 1.13.4 or later on Windows, macOS or Linux. The plugin is desktop only.
- So far the look has been checked by eye on Windows 11 only. On macOS and Linux the automated tests pass, but nobody has looked at the plugin in the app there yet. If something looks wrong, please [open an issue](https://github.com/sapphirealpha/glasspane/issues).
- Native glass, an experimental option for the whole window, needs more than that. See [Window glass](#window-glass).

## Page glass

Click the icon of Glasspane in the ribbon to set the glass of the note that is open, or right-click a note or a folder and choose **Add page glass**. There is a command too, **Set glass for the current note**. Each page has its own settings:

- **Wallpaper.** Five drawn by the plugin, each with a light and a dark version, or an image from your vault.
- **One glass for all notes.** At the end of the dialog, **Use this for all notes** gives the glass of this page to every note that has no settings of its own, new ones too. Notes, folders and tags that have their own keep them, and so do notes that name a style. It lies behind graphs, bases, canvases, PDFs, media files and drawings of Excalidraw as well. You can also set it at the top of **Settings → Glasspane → Page glass**, or with the command **Set glass for all notes**.
- **Sidebars too.** While the page is open, its wallpaper fills the whole window, and everything around the note lies on glass as well: a panel for each group of tabs in a sidebar, and capsules for the ribbon, the tabs, the name of the vault, the status bar and the buttons of the window. All of it takes its colors from the wallpaper, and what you click stays where it was. Open a note without this, and the window looks as your theme draws it again. It is off until you switch it on for a page. With one glass for all notes the wallpaper stands still while you go from note to note, and it stays around what has no glass, such as the board of another plugin. Of two pages with wallpapers of their own side by side, the one you used last has the window. In a pop-out window, which has no sidebars, only the page has glass, and so it is with stacked tabs, which slide over each other.
- **A picture of any shape.** Your image fills the page, and you drag to choose the part that shows. Or all of it shows, and you drag it along the room that is left. That room is filled in: with the edges of the picture drawn out softly, with a blurred copy, or with a solid color, from the picture or of your choice. Beside a figure with a transparent background only a color of your choice is filled in. A slider enlarges the picture up to four times.
- **Another picture for dark mode.** Your own picture can have a second one for dark mode, with a place and a size of its own. Without one, the same picture shows in both.
- **Style.** Crystal, clear, balanced or frosted as a starting point, then sliders for veil, blur, edge refraction, edge highlight, shadow, depth, margin and corners. Crystal, which a page starts with that has no glass from a style, its tag, its folder or all notes, has no blur at all: the wallpaper stays sharp, and the glass shows by its thickness.
- **Depth.** How far the wallpaper seems to lie behind the glass. Through the glass it looks a little larger, the edge of the glass throws a shadow onto it, and shadows fall further.
- **Text in the colors of the wallpaper.** On a bright wallpaper text is dark and the glass pale, on a dark one text is light and the glass deep, whatever the theme. A strong veil in a tint of your own counts too, because it is what lies behind the text then. Headings, links and ticked boxes take the color that catches the eye in the wallpaper, or your tint. Links have a thin line under them. Tables of a database, search results and other parts with a surface of their own have it in the color of the glass. The colors of code get darker or lighter in the same way. Diagrams keep the ground of the theme where their colors would be lost on the glass. Switched off, text has the colors of the theme.
- **Colors of your own.** The text can have a color that you choose, and so can headings and links. A color that would be lost on the wallpaper keeps its hue and gets lighter or darker until it reads well, and the dialog says so. The glass and the wallpaper stay the same. If you want your colors exactly as they are, switch off **Text in the colors of the wallpaper**: then only the outline around the letters gets stronger where they need help, and that can be a light one around dark letters. The floating title bar has your color too if it reads there. One click goes back to automatic.
- **Text shadow.** A soft outline around the letters. Text then stays readable on glass without blur, where the veil would otherwise have to hide most of the wallpaper. The wallpaper itself is never changed: the outline is only as strong as each wallpaper calls for, and it is light around dark text and dark around light text, so on most of the picture it is hardly there. Where a wallpaper calls for a strong one, the title of the note and the first two levels of headings get a lighter one. Every style but frosted has it switched on.
- **Tint.** Taken from the wallpaper, or a color you choose for the glass, the headings and the links. Yours gets darker or lighter as far as text needs it, so that the glass stays see-through.
- **Floating title bar.** Title and buttons in glass capsules above the page. A capsule that lies over a part of the wallpaper where the text color of the page would not show uses another one for its title and icons, so its glass can stay clear.
- **Callouts as cards.** Callouts become thin sheets of clear glass with round corners and a fine edge.

![The dialog with the settings of a page beside the note that it changes](docs/images/dialog.webp)

A folder passes its glass on to all notes inside it, and a tag to all notes that have it or a tag under it. Set up a tag under **Settings → Glasspane → Page glass → Add a page**. Of all that fits a note, the first of these counts:

1. the glass of the note itself,
2. the style that its property names (see below),
3. the glass of its tag, of several the longest,
4. the glass of the closest folder,
5. the glass for all notes.

### Styles of your own

**Save as style** in the dialog keeps the whole glass of a page under a name, with its wallpaper and all colors. There are two ways to use it:

- **Give it to a page**: pick it under **My styles** in the dialog, right-click a note or folder and choose **Use one of my styles**, or run the command of the same name. The page gets a copy, which you can go on adjusting.
- **Name it in the note**: add the property `glass` with the name of the style. The note then follows every change of the style. With `glass: none` a note has no glass, whatever its tags and folder have.

  ```yaml
  ---
  glass: My glass
  ---
  ```

Under **Settings → Glasspane → Page glass** you can adjust, rename, share and import styles. A shared style holds no pictures and no paths from your vault, so a built-in wallpaper takes the place of a picture.

A few things look different on every page with glass, because they would spoil a picture otherwise: tables have lines between their rows only, and the thumb of the scrollbar is a thin pill that keeps clear of the edge of the glass (on Windows and Linux; macOS draws its own scrollbars).

The glass is not live. It is drawn once when a note opens, changes size or gets new settings, and stays a still picture while you scroll and type. That took about 0.15 seconds for a pane of a million device pixels on one laptop, and takes longer in step with the size of the pane and the scale of the screen. A whole window of two million took about 0.3 seconds, but going to another note with the same glass draws only the title, the tabs and the status bar. While something is dragged, a rougher version follows the pointer. In a test on the same laptop, scrolling a page with glass took no more graphics time than scrolling it without, while live blur took about 40% more. The text shadow is the one part that is drawn while you scroll: it added about a fifth to the graphics time of scrolling a long note, twice that on the wallpapers that need its full strength, and the page still moved at the full 60 frames a second. The numbers are in [docs/architecture.md](docs/architecture.md).

Page glass works for Markdown notes, in reading and editing mode, and for bases and canvases. With the glass of a folder or of all notes, PDFs and media files have it too, and with that of all notes also the graph and empty tabs. A drawing of Excalidraw lies on the wallpaper as a card, on the ground that it has. Views of other plugins keep the ground of the theme. Notes in floating windows, such as those of the plugin Hover Editor, stay as they are, like the app's own preview of a link. The plugins it was tried with are listed in [docs/architecture.md](docs/architecture.md#compatibility-notes).

## Window glass

Glass over the whole window is off by default. It blurs live and therefore needs more power. There are two modes. Native glass is experimental: in the one check on a real screen so far, on Windows 11, it was hardly visible.

| | Wallpaper glass | Native glass |
| --- | --- | --- |
| What shows through | A wallpaper drawn by the plugin | What is behind the Obsidian window, drawn by the system |
| Blur | Adjustable for each region | Strength fixed by the system, except for menus, command palette and dialogs |
| Menus, command palette and dialogs | Frost the notes and wallpaper behind them | Frost the notes behind them, not the desktop |
| Systems | Windows, macOS and Linux | Windows 11 22H2 (build 22621) or later; macOS, not tested on a real Mac yet |
| Electron | Any recent Obsidian installer will do | On Windows, Electron 38 or later |
| Window frame style | Any | On Windows, anything but **Native frame** |
| The system turns it solid | Only with reduced transparency, see [Limits](#limits) | On Windows, while the window is inactive, in energy saver, or with transparency effects off; on macOS, with reduced transparency on |
| Built on | Standard CSS | Electron's window object, which Obsidian exposes but does not document |

The two modes cannot be combined; [docs/architecture.md](docs/architecture.md) explains why. Where native glass is not available, such as on Linux and Windows 10, the same look uses wallpaper glass.

Electron comes with the Obsidian installer, and updates inside the app do not replace it. If your installer is too old for native glass, download the current one from the Obsidian website and run it.

## Features

- **Page glass.** Glass, wallpaper and refraction for single notes, folders, tags or all notes, as described above.
- **Ten regions.** For glass over the whole window, the ribbon, left sidebar, right sidebar, tab bar, editor, status bar, menus, command palette, dialogs and settings each have their own switch, opacity and tint. All except the tab bar, which sits on another region, also have their own blur.
- **Window glass.** Edge highlight and shadow, saturation in wallpaper mode, and a choice of system materials in native mode: acrylic, mica or tabbed on Windows, five vibrancy materials on macOS. Only acrylic shows what is behind the window; mica and tabbed take a tint from the desktop wallpaper. Pop-out windows can be left out.
- **Window wallpapers.** Eight built-in ones with light and dark versions, a gradient of three colors, or an image from your vault. Dimming and blur are adjustable.
- **Shape and density.** The theme's own layout or separate cards, with adjustable gaps, corners and outlines, and compact or comfortable spacing.
- **Colors.** Accent, background, surface and text, set separately for light and dark.
- **Fonts.** Interface, text and monospace fonts, text size, line height and line width.
- **Show, fade or hide.** Ribbon buttons, status bar, tab title bar, sidebar toolbars, vault profile, tab buttons and scrollbars. Faded parts come back when you point at them.
- **Looks.** Nine ready-made looks for the window, up to 50 of your own, and import and export as JSON. An export leaves out the path of your wallpaper image. Page glass is not part of a look.
- **Readability guard.** Raises the opacity of a region or the veil of a page when text would get too little contrast against what shines through.
- **Performance.** A light level without live blur, used on battery power by default. This choice stays on the device and is not synced.
- **Languages.** English, Traditional and Simplified Chinese, Japanese, Korean, German, French and Spanish, following the language of Obsidian. In any other language the plugin speaks English. The six from Simplified Chinese on were translated by an AI and checked by another, with the words that Obsidian itself uses, but not by native speakers yet: corrections are welcome.

## Install

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/sapphirealpha/glasspane/releases/latest).
2. Put them in `<vault>/.obsidian/plugins/glasspane`. If you chose another configuration folder for the vault, use that one in place of `.obsidian`.
3. Restart Obsidian, open **Settings → Community plugins** and turn on Glasspane.

## First steps

1. After you turn it on, nothing changes yet. Open a note, click the icon of Glasspane in the ribbon, and adjust the glass in the dialog. The page shows every change at once.
2. For the rest of the window, run the command **Choose a look**, or open **Settings → Glasspane** to change things one at a time.
3. When a change could make the interface hard to use, a notice asks whether to keep it. Without an answer, the previous look comes back after 15 seconds.
4. Save the look once you like it. **Reset the look to the default** replaces the current look, but not the saved ones and not the page glass.

## Recovery

If a look goes wrong, these ways back are ordered from the mildest to the strongest:

1. **Wait 15 seconds.** Hiding a part of the interface, switching to native glass and choosing colors that make text nearly invisible all start a trial. While it runs, the previous look stays on disk.
2. **Use a command.** **Reset the look to the default** and **Turn the look on or off** are in the command palette, and you can give them hotkeys.
3. **Use the command line.** Set this up beforehand: turn on the command line interface in Obsidian under **Settings → General**, and choose **Register** when it offers to add `obsidian` to PATH.

   ```sh
   obsidian glasspane:reset
   obsidian glasspane:off
   obsidian glasspane:on
   ```

   With several vaults, name the vault first: `obsidian vault="My vault" glasspane:reset`.
4. **Restart after a crash.** If a look makes Obsidian hang or crash while it starts, Glasspane stays off after two such starts and asks what to do. Your look and your page glass stay saved. If a page with glass caused it, remove its glass in the settings before you turn the plugin back on. Closing Obsidian normally does not count, so this does not help with a look that is only hard to read.
5. **Turn on restricted mode** under **Settings → Community plugins**. This turns off all community plugins.

## Limits

- Native glass relies on something Obsidian does not document, so an update may break it. The plugin then falls back to the wallpaper.
- Only one plugin should control the window material. Glasspane warns you when it finds one of the plugins listed in [src/safety/conflicts.ts](src/safety/conflicts.ts).
- When the system asks for reduced transparency, Glasspane turns all glass off, also on single pages. On Windows this is the **Transparency effects** switch under Settings > Personalization > Colors, on macOS **Reduce transparency** under Accessibility > Display. You can change this in the Glasspane settings.
- Page glass shows its own wallpaper. It does not show the desktop or other panes, and its highlights do not move.
- The readability guard checks normal text, and on pages whose text has the colors of the wallpaper also headings and links. It does not check muted text or the accent colors of the theme. On a page a small part of the wallpaper, up to a twentieth, may leave text a third less contrast than the rest, unless the guard is strict: otherwise the sun in a picture would give every word a heavy outline. On a page with a text shadow it also looks after buttons, checkboxes, bullets, fold arrows, the lines of tables and the caret where a line has no text yet. The icons of callouts keep their hue there, but become lighter or darker to stand out.
- On a page with a text shadow, finished tasks are not struck through: the line would carry the outline too and turn into a bar across the words. The tick and the fainter color remain.
- While you drag the edge of a sidebar or the line between two notes, the glass of a wallpaper that fills the window goes along without being worked out again: its middle shows the wallpaper as it lies there, and its bent edge shows what lay behind it before, until you let go or hold still for two seconds. A note that has a wallpaper to itself is drawn again at every step instead, and that dragging is less smooth than without the plugin. Scrolling and typing are not affected.
- Text that you copy from the reading view takes its color along, as it does without the plugin. On a page whose text has the colors of the wallpaper and not of the theme, pasted into another program it can have too little contrast there. Copying from the editor is not affected.
- In the cards layout with a gap wider than 5 px, the commands **Focus on tab group above/below/to the left/to the right** go by the order of the panes and not by where they lie. This only shows where panes of different sizes meet.
- A theme or CSS snippet with very specific rules can still override some settings.

Planned for later: switching looks by time, custom CSS, and picking an element on screen to style it.

Not planned: mobile, icon packs, custom JavaScript, and an online theme gallery.

## Privacy

Glasspane makes no network requests and has no telemetry, accounts or payments. Apart from its own settings, it uses:

- the list of enabled community plugins in the vault's configuration folder, to warn about conflicts,
- the names of notes, folders and images, so that you can pick them; the paths you pick are saved in the plugin's `data.json`,
- the wallpaper images you choose from your vault,
- the system version, the reduced transparency setting and whether the device is charging, to choose suitable effects,
- the tags of your notes and their property `glass`, to find the glass of a note and to let you pick a tag,
- the clipboard, only when you copy a look or a style to share it, or paste one.

## Development

You need Node.js 22 or later.

```sh
npm ci
npm run build
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Builds `main.js` and rebuilds it when a source file changes |
| `npm run build` | Checks the types and builds `main.js` for release |
| `npm run lint` | Checks the TypeScript and CSS against the Obsidian plugin rules |
| `npm test` | Runs the tests |

[CONTRIBUTING.md](CONTRIBUTING.md) covers the setup and the rules for changes, [docs/architecture.md](docs/architecture.md) the design, and [CHANGELOG.md](CHANGELOG.md) the versions. Report security problems as described in [SECURITY.md](SECURITY.md).

The plugin was written with the help of an AI assistant (Claude).

## Licence

[MIT](LICENSE). Glasspane is an independent project and is not affiliated with Obsidian.
