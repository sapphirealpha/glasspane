# Architecture

Glasspane changes how the whole app looks, so its design is mostly about limits: what the directory review allows, what the renderer can do, and how a user gets back when a look goes wrong. This page records those decisions and the reasons behind them.

## Flow

```text
data.json ─┐
           ├─ sanitize ─► Look ─► compileLook() ─► classes + --gp-* variables ─► every window
local ─────┘                          ▲
storage                               └─ environment: theme colors, platform, battery, system settings
```

- `src/settings/model.ts` holds the data model, defaults and limits.
- `src/settings/sanitize.ts` rebuilds every field from an allow-list. Files, imports and synced data all pass through it.
- `src/style/compile.ts` is a pure function from a look to body classes and custom properties.
- `styles.css` holds every rule. It is inert until the classes appear.
- `src/engine.ts` decides when to recompile and keeps each window painted.
- `src/windows/` finds windows and writes to one document at a time.
- `src/pages/` draws glass behind single notes. It has its own data (`pages` in `data.json`) and does not go through the compiler.
- `src/native/window-material.ts` is the only file that touches Electron.
- `src/safety/` holds the ways back: trial period, start guard, conflict check.
- `src/main.ts` owns the data and is the only place that changes it.

## Decisions

### Static CSS, variable values

The community directory rejects plugins that create `<style>` or `<link>` elements, and fixed inline styles. All rules therefore live in `styles.css`, and code only toggles classes and writes `--gp-*` properties. Rules use a `body.glasspane.gp-…` prefix to outrank themes without `!important`. Elements that belong to the plugin, such as `.gp-page-backdrop` and its dialogs, do without the prefix.

### Page glass is a picture, not a filter

Glass over the whole window uses `backdrop-filter`, which the graphics card works out again for every frame in which something moves. For a note that is not necessary: the wallpaper behind it stands still. `src/pages/bake.ts` therefore draws the wallpaper, the blur, the bent edge and the highlights into one canvas. It does so when the note opens, when its size changes and when its settings change.

- `lens.ts` holds the optics as plain functions: the distance to the edge, how far a ray moves sideways in glass with a refractive index of 1.5, and where the edge catches light.
- `scenes.ts` draws the wallpapers. Refraction only shows on a picture with edges, which the smooth gradients of the window wallpapers do not have.
- `framing.ts` lays a picture of the user's own on a page of another shape, and fills what it leaves open.
- `glass-pane.ts` measures the real header and content, so a theme can give them any size. While a slider moves, it draws at half the density, or at a good third on a computer that is too slow for that, and adds the sharp version when things rest. A tab that stays in the background gives its canvas back after a few seconds.
- `page-glass.ts` follows open notes in all windows and takes the glass away again.
- `palette.ts` looks at the wallpaper and says whether text on it should be light or dark, and in which colours.
- `caret.ts` marks the place of the caret where no letter stands beside it. It is part of every editor, and shows nothing on a page without a text shadow.

The canvas has a compositor layer of its own (`will-change: transform`). Without one, the picture was drawn again with every scrolled line, and drawing it ahead of time saved nothing. Graphics time per frame while scrolling the same note, measured on one laptop with integrated graphics, two runs each:

| | ms per frame |
| --- | --- |
| No glass | 4.6 |
| Page glass | 4.1 |
| The same page with live blur | 6.6 |

Page glass comes out below no glass because the page has margins and the text lies on a layer without a background of its own. Take the numbers as a comparison, not as a promise for other machines.

A picture of the user's own rarely has the shape of the page, and a page changes its shape with every split. So its place is not kept in pixels but the way `background-position` does it: at 0 the left edges of picture and page lie on each other, at 100 the right ones, whichever of the two is wider. The view in the dialog shows page and picture at the same scale. Where the picture covers the page, the page is dragged over it. Otherwise it is the picture that is dragged, also once it has been enlarged beyond the page, and then the parts that stick out furthest may lie outside the view. The dialog also chooses where a picture lies until someone moves it (`firstFocus`): of a portrait that is cut off it shows the upper part, where faces are, and a picture that shows whole goes to the right end of the page, or to the bottom, because the text begins at the other end and does better on the calm part.

Where the whole picture is to show, there is room on two sides or on one. "Extended edges" lets the background of the picture go on. Its ground is the colours of the edge, which are those of the last two percent of the picture, blurred along it, or every bright spot would become a stripe across the page. But an edge is not always background. Where hair or a hand reaches it, drawing it out would lay bars in their colours across the page. Such an edge goes back and forth between colours (`restlessness`). Gradients do not count for that, like that of a sky that gets paler towards the horizon, and neither does the horizon itself, which is the largest step on the left or on the right side. Then the ground is what lies behind instead (`beyondEdges`): on the left and on the right that is a mixture of what both sides have at the same height, in which the one that is more like the solid colour described below has the greater weight. The picture has to have that colour above this side too, or somewhere on the upper half of it (`liesBehind`), or a wall at one side would paint the sky at the other. Above and below it is the solid colour itself. Where there is next to no room, the edge goes on as it is all the same: a bar of a few pixels cannot be seen, but a line of pale background beside dark hair can.

On that ground the picture itself goes on for a while, turned over at its side so that the colours meet, in three sheets that are the more blurred the further they reach (`GLOW`). So a figure that is cut off there dissolves like something that goes out of focus, instead of ending at a line, and a horizon runs through. Each sheet is moved a part of the way to the brightness of the ground (`towards`). Hair and a dark jacket would otherwise leave grey smudges on a white page, and this way it is a breath of their colours. What has less colour than its ground, or is brighter, takes on the colour of the ground too, or a white cloud would get grey on its way into a blue sky. Above and below, the sheets reach no further than about a third of the height of the picture (`GLOW_ABOVE`), or the ground would come up in the sky. The sharp picture fades into that along a line that sways a little (`sway`), because the eye finds a straight one however soft it is.

"Blurred picture" turns the picture over at its side, so that the colours fit at the edge by themselves. Above and below it takes only the nearest quarter for that, or the ground would come up in the sky. The solid colour is the one that most of the edge is close to (`commonColor`). A mean, or the middle value of each channel, can be a colour that the picture does not have at all, like the violet between red hair and a blue jacket. Left and right share one colour, or the page would fall into three parts, and the upper end of the sides counts more, because what stands in front of a background comes into a picture from below. Above and below the picture each side has its own, one from the sky and one from the ground. Where hair or a tree reaches such an edge and no colour has most of it, the corners have a say as well, because that is where the background shows. A picture of which any edge is transparent for more than two fifths is taken for a figure that was cut out, and only a colour of the user's own is filled in beside it. What it has at an edge is a part of the figure, and going on with that would paint the page in the colour of its clothes. A single side that is clear from end to end does not count, as long as the other three are there for at least four fifths: that is a margin, or a picture that fades out.

All that lies beside the picture is worked out on a sheet 192 px long, whatever the size of the page, and stretched over the page once. So a draft, the view in the dialog and the finished drawing have the same colours, and with extended edges they share that sheet as long as the picture stays where it is (`surroundingsOf`). A drawing needs the picture itself several times, and a drag needs it at the same few sizes for every step, so it is scaled once for each size and kept (`copyOf`), unless it is enlarged beyond two pages, which would take too much memory. With a photo that saves a tenth of the time at most, with an SVG of many shapes about half. To be laid down as it is, such a copy has to lie on whole pixels (`inWholePixels`). Where two sides are open, the two fillings go over into each other under the picture, because a picture with holes would show a line where they met. The picture fades into what lies beside it, over no more than three times the room that there is, because a gap of a single pixel would otherwise cost it its edges. A colour of the user's own need not go with the picture. The closer it is to the colour that the picture has there, the softer the edge, and where the two have nothing in common it stays sharp. Gradients this wide show the steps between one level of a channel and the next, so they get a grain that is too fine to see. All of this is part of the wallpaper before the glass is drawn, so the choice of text colours and the readability guard judge it like any other picture.

Glass without blur has to show its thickness in another way, and the Depth setting does that with things that are all part of the still picture. The picture is drawn a few percent larger inside a panel than beside it, as it looks under a slab of glass. The near edge throws a narrow shadow onto the picture below, and the far edge gathers a little light. Both keep within a few pixels of the edge: a line that narrow reads as the side of a slab, while a wide soft one reads as dirt on the glass and turns a bright picture grey. In a dark theme a faint reflection lies at the near corner. These three are soft all over, so they are drawn at half the size and stretched. The bright rim is not equally bright along a straight edge, as it would be if only the direction of the edge counted: it is strongest at the corner that faces the light, fades along the edge and comes back at the far corner. Outside, the panel has two shadows, a wide one and one close to the glass that is gone within the margin, and it is the close one that lifts the panel off the picture. Where the middle is blurred, the bent edge shows the blurred picture too: the sharp one would leave scratches where the bend folds the picture over. Where the middle is sharp, the bent edge has to run into it line for line: the edge then follows the same picture at the same scale, instead of fading from a sharp picture into a blurred one.

One part of this is not a still picture: the shadow of the text, which is a `text-shadow` in `styles.css` and is drawn again for every piece of the page that scrolls into view. Its layers are copies of the letter 1.5px out in eight directions, because that hides far more beside a letter than the same number of shadows straight below it. A wallpaper that needs more gets eight more, half way between the first. A later run on a note with much text, with glass without blur:

| | ms per frame |
| --- | --- |
| No glass | 4.3 |
| Page glass | 4.1 |
| Page glass with text shadow, eight layers | 5.1 |
| The same with sixteen layers | 6.0 |

All four ran at 60 frames a second. A shadow filter on the icons of the title bar cost another 0.3 ms per frame, so icons get no shadow: they are looked after in other ways, described below. Drawing the picture once took about 0.15 seconds on the same laptop for a pane of 1.1 million device pixels, and takes longer in step with that number.

### Other plugins in a note

Plugins put toolbars, icons, drawings, coloured words and boxes into a note, and they colour them for the theme. On a page whose text has crossed to the other side that can mean dark on dark. Page glass was tried together with the plugins listed under [Compatibility notes](#compatibility-notes), and these are the rules that came of it:

- A page names the base palette of the app again (`--color-base-00` to `--color-base-100`, `--mono-rgb-0`, `--mono-rgb-100`), and not only the names above it. In a note only plugins take their colours straight from there, and one rule settles it for all of them. The same goes for menus and dialogs that a plugin moves into a note.
- The shadow of the text belongs to letters on bare glass. Words on a marker in a colour of its own go without it, and so does the text in a drawing. A line under words is a border, and words with a line through them have a plate instead of the shadow, because the line would carry the shadow too.
- `<font color>` keeps its hue, but gets dark enough for pale glass or light enough for deep glass. On a marker it stays as it was chosen for that, except on the half-clear pens of Highlightr and Editing Toolbar on pale glass, which shows through them. A colour in a `style` attribute is left alone.
- The glass follows what can be seen. Themes and plugins hide the header by pulling it up beyond the page or by folding it down to nothing, and capsules of a header that is hidden are not drawn.
- A note in something that floats over the workspace has no glass (`isFloating`). Such windows are small, and a glance at a note should not have to wait for a picture to be drawn. The command and the menu work there all the same, because the glass shows once the note is in a tab. Until then the dialog says that it is not on the screen.
- Colours that the user has chosen for the window are tied to the scheme they were made for (`gp-for-dark`, `gp-for-light`), because a plugin may read the colours of both schemes from a copy of the page.

Rules for one plugin alone are the last resort. The few there are name what they are for.

### Two window glass modes that exclude each other

| | Wallpaper | Native |
| --- | --- | --- |
| Shows | An image or gradient drawn by the plugin | The desktop behind the window |
| Blur | Adjustable, per region | Fixed by the system |
| Window root | Opaque | Transparent |
| Systems | All desktop systems | Windows 11 22H2 and later, macOS |

They cannot be combined, because of how the renderer composites. Chromium draws a `backdrop-filter` result over the original content. With a transparent window root the blurred copy is transparent too, so the sharp original shows through and nothing looks blurred. Measured in Obsidian 1.15.1 on Electron 39.8.3, a striped test pattern kept a brightness range of 77 through a panel in a transparent window, against 4 in an opaque one.

An SVG filter alone does not help. Laying an opaque color under the content first does: the range drops to 1. That is what `src/windows/frost-filter.ts` does for menus, the command palette and dialogs in native mode. The price is that those panels show frosted notes and not the desktop.

### Finding every window

Pop-out windows fire `window-open`. The settings window, separate since Obsidian 1.13, does not. Opening it does move focus, so `WindowTracker` checks `activeDocument` whenever a known window loses focus.

The app copies the main window's body classes and custom properties to every other window, when it opens and again after each change. It does not copy SVG filters. A window that should look different, for example without glass, is therefore overwritten every time focus moves. `WindowTracker` watches the body of each extra window and has it painted again. That only settles because `writeLook()` compares with the page and writes nothing when nothing differs.

### Readability guard

For page glass, the baker looks at the blurred picture itself and raises the veil in the same way. There it looks at every colour of the picture, not only at a few samples, since a small sun can still lie behind a whole word. The colour of the veil comes from the picture, so that the veil can be thin. A tint of the user's own takes its place, but gives way before the glass does. Many colours leave text so little contrast that only a solid veil could carry it, and a page of clear glass would turn into a coloured slab. So the tint gets darker under light text and lighter under dark text, until the veil can be as thin as in the picture's own colour (`closestTint`). On glass without a text shadow, where the veil alone carries the text, it may take a tenth more than that, because hardly a hint of the colour would be left otherwise.

Glass without blur would need a veil so strong that little of the wallpaper is left. With the text shadow on, the shadow carries the text instead, and the wallpaper is never changed. An earlier version toned the picture down behind the glass, which kept the veil thin but turned a bright sky grey. Now the baker works out how strong the shadow has to be for this wallpaper: `HALO_COVER` says how much of the picture the shadow hides one CSS pixel away from a letter, measured at several sizes of text and scales of screen, and the baker takes the weakest strength at which every colour of the wallpaper leaves the text its contrast. On a dark picture under light text that is next to nothing. The second eight layers come in only when the first eight at full strength are not enough, and the veil rises only when all sixteen are not.

What keeps the shadow light, more than anything else, is text on the right side. White text on a bright picture needs a heavy dark outline, and looks like the subtitles of a film. So the text of a page takes its colours from the wallpaper (`palette.ts`), unless the user wants those of the theme. `moodOf` looks at some ten thousand spots of the picture without its blur, so that no slider of the glass can change the answer. The mean of the logarithm of their luminance behind the page says whether dark or light text does better on most of it. Both need equally much shadow a little below the middle grey (`BALANCE`), because the pale shadow around dark text does more for it than the deep one around light text. Close to that the theme decides.

A tint of the user's own is the one exception: text sees the picture through it, so it counts as far as the veil covers the picture, and there the strength of the veil can turn the text. Without that, a white tint on a dark picture ended as a grey slab under light text. On glass without a text shadow even that is not enough, because the tint gives way by a different amount under light and under dark text. There `dressPage` works out both, and text goes to the other side where that saves a good deal of veil. Before, a slider could go from a veil of 35 to one of 75 percent in one step.

The picture is judged with the space around the glass, down to the end of the page, or that space would have a say in the hue and even in light or dark (`withMargin`). As long as picture, place and tint stay the same, and with a tint its veil as well, a draft does not look again but takes what the last finished drawing has found: it has a quarter of the pixels, and where two hues weigh nearly the same, headings would jump from one to the other with every move of a slider. The hue of the accent is the one with the most weight in the picture when every spot counts by the square of its chroma, which finds the colour that catches the eye rather than the one there is most of. Lightness and chroma of text, accent and glass are fixed in OKLCH, where equal steps look equal, so that every hue gives colours of the same weight. Text on the glass is judged first. Then the accent gets as dark or as light as the text, as far as headings and links need it to read too, and only from there on gives up its colour: headings at two thirds of the contrast and links at four fifths, because at all of it they would have hardly any colour of their own. Headings are fitted to nine tenths of the shadow that the text has. Fitted to all of it, the accent would use up what they need less, and leave them the heavy outline of small text.

The shadow always has the colour that the glass has without a tint, very light around dark text and very dark around light text. On most of the picture it runs into what is there already. In the colour of a tint, or only of its hue, it would show as a line around every letter.

A small bright spot, such as the sun or a lamp, would still set the strength of the shadow for the whole page. So on a twentieth of the picture (`SPARED`) text may have a third less contrast than elsewhere (`EASED`), unless the guard is strict. Where the shadow has nearly the colour of the picture anyway, as on a night sky, nothing would be gained by that, and text keeps all of its contrast on the moon too. The change from one to the other is a gradual one (`HARDLY_SEEN`), or the shadow would jump while a slider moves, and the glass keeps its colour through it. Capsules are too small to spare anything: a whole title can lie on the one bright spot behind it.

The user can also choose a colour for the text, and another for headings and links. Such a colour is used as it is, and it has no say in the glass: `dressPage` works the page out without it and keeps the colour, the relief and the strength of the veil of the result. An earlier idea was to let the guard raise the veil for it as it does for other text, but white text on a bright picture would then end on a grey slab, and the wallpaper would pay for the choice of a colour. So only the shadow answers to it. The shadow that goes with the glass is hardly seen there, so a colour keeps that one as long as it has a contrast of 3.3 with it (`OWN_SIDE`). A rose in the middle of the scale would otherwise get a black outline on a bright picture, only because black is a little further from it than white. Only a colour that would be lost gets the other shadow: a dark one for white on a bright picture, a pale one for dark blue on a night sky. Headings and links are asked by themselves, and selections, rules and the ring around a match, which have no shadow, take the one of the two that stands out from the glass (`--gp-page-mark`). A colour in the middle of the scale hardly reads on anything, so it is asked for three quarters (`OWN_PART`) of the contrast that it can have, though for no less than 3 where it can have that, or the shadow would have to hide the picture completely. Where a colour stays below a contrast of three all the same, the dialog says so. Capsules keep their glass as well (`capsuleInOwn`). Icons have no shadow, so a capsule shows the chosen colour only where that reads on it, and otherwise the ink that it has without it.

Where the user has chosen the colours of the theme, text with a shadow is not shown in the theme's own text colour but half way from it to white in a dark theme, and two thirds of the way to black in a light one (`INK_PUSH`): text on a picture reads by its distance from the shadow around it, so this is shadow that the letters need not carry. Headings of the first two levels and the title of the note get a shadow of their own strength in either case, because large bold text reads at two thirds of the contrast and the same layers hide more beside its thick strokes.

A page can have dark text in a dark theme that way. The app works out most of its colours once, on the body of the window, where it does not know about the page. So `styles.css` names every variable again that a note can show, and most of them follow from the colour of the text. The surfaces are among them. A database, a list of search results or the bar of a PDF would otherwise put the text of the page on a surface of the theme, dark on dark. A list of the elements that have a surface would be shorter, but it would have to grow with the app, and plugins that use the same variables would not be on it. Code and diagrams are the exception: they have many colours that belong to a theme, so on a page whose text has crossed to the other side (`gp-page-crossed`) they keep the surface of the theme.

Links have a thin line under them. On pale glass the accent is so dark that its hue alone does not tell them from the text, and some themes have taken the line away. It is a border, not the underline of the text, because that would carry the shadow of the text and turn into a bar.

Icons, checkboxes, bullets and fold arrows have no shadow, and neither has the caret. So the baker also works out how much of the colour of the shadow they need around them, and `styles.css` gives them that: the buttons of a header without capsules get one plate for each group, a checkbox a fill and a ring, a bullet a ring, icons and fold arrows a small round plate, and the lines of a table a line beside them. The plates have the colour of the shadow and are worked out for marks in the colour of the text, so that is the colour these marks have. The icon and the fold arrow of a callout keep its hue, but at nearly the lightness of the text: colours of callouts lie half way between light and dark, where a plate would make some of them harder to see. The caret borrows the shadow of the letters beside it. Where the text of a line would begin there are no letters yet, so `caret.ts` adds a small layer to the editor that puts a box behind the caret there. A capsule of the floating title bar is judged on its own, by what lies behind it. Its veil has to carry its icons without help, and where the text colour of the page would need much of it, the capsule shows the opposite ink instead, on a veil from the other end of the scale. Capsules side by side should not differ for nothing, so where one has turned, the others follow if that costs them no veil.

The wallpaper is judged by the average of a square of two CSS pixels, taken at every place that the square fits into, for the page and for every capsule alike (`coloursBehind`). That way a bright line as thin as two strokes of a letter counts for at least three quarters of what it is wherever it lies, and a single star does not. Where a strong blur works on a smaller copy of the picture, one pixel of that copy is the least, which holds no finer detail anyway. A grid of such squares would be cheaper, but a line that falls between two of them would count half. Every colour that is found is checked, not only the darkest and the lightest, because under a coloured veil one in between can come out worse. Colours are gathered in steps of eight levels a channel, and both ends of each step are asked, so that the answer does not depend on which pixel of a step came first. The reflection and the inner shadow of the glass are counted as far as they can lie under text, and they give way where text would not read with them even on a solid veil, or where keeping them would cost more than a little veil.

A translucent pane is only as readable as the worst color behind it. For each region the compiler works out the lowest opacity at which the theme's text still reaches the chosen contrast against the darkest and lightest backdrop colors, and raises the opacity if the user went below it. Image wallpapers are sampled so that the real picture is judged. In native mode anything can be behind the window, so black and white are assumed. The same goes for menus, the command palette and dialogs in both modes, because they cover notes. The tab bar is left out: it lies on another region, which is checked itself.

### Ways back

1. Risky changes start a 15 second trial: hiding interface parts, switching to native glass, or colors and tints close to the text color. No answer restores the previous look, and a look on trial is not saved. Risky changes made while the look is off go on trial when it is turned on.
2. Two starts in a row that end in a crash or a hang leave the plugin off on the third. Closing the window normally counts as a finished start.
3. The commands "Reset the look to the default" and "Turn the look on or off" are always available, also from the Obsidian command line as `glasspane:reset`, `glasspane:off` and `glasspane:on`.
4. Turning the plugin off removes every class, variable, filter and canvas, and gives the window its solid background back.

### Data that stays on the device

Performance level, battery saving and permission for native glass live in local storage, because they describe a machine. Everything else is in `data.json` and can be synced.

## Compatibility notes

- Tried together, all at once, on Obsidian 1.15.1 and 1.16.2 for Windows with the theme AnuPpuccin: Advanced Tables 0.23.2, Calendar 1.5.10, Claudian 2.3.52, Editing Toolbar 4.1.11, Excalidraw 2.26.4, Highlightr 1.2.2, Homepage 4.6.0, Hover Editor 0.11.30, Iconize 2.14.7, LaTeX Math 1.4.2, Linter 1.35.0, Spaced Repetition 1.15.4, Style Settings 1.0.9, Tag Wrangler 0.6.5 and Templater 2.27.0. An embedded drawing without a background keeps the colours of its own theme, so a drawing made for a dark theme does not show on pale glass.
- The Electron version comes from the Obsidian installer, not from the app version. On Windows, native glass needs Electron 38 or later; this is checked at run time.
- Structural selectors use descendants, not direct children, because Obsidian 1.16 adds wrappers around some views and settings tabs. Its settings have a window of their own, and the dialog for page glass opens in that window too when it is called from there, so nothing may count on both being in the document of the page.
- A `backdrop-filter` turns its element into the containing block for absolutely positioned children. The ribbon needed an explicit position for that reason, or its corner button dropped onto the first icon.
- Accent colors: the app writes `--accent-h`, `-s` and `-l` inline, so `styles.css` replaces the variables derived from them too.
