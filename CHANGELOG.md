# Changelog

All notable changes to this project are listed here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 0.2.1 - 2026-12-27

### Fixed

- The chat bar that the plugin Claudian floats over the notes while its sidebar is closed is glass too, where the wallpaper fills the window. Until now it was a block in the colour of the theme.

## 0.2.0 - 2026-12-26

### Added

- Another picture for dark mode, with a place and a size of its own.
- Styles of your own: save the glass of a page under a name, give it to other notes and folders, and share it as text or as a file.
- Glass for all notes with a tag, and the property `glass`, with which a note names one of your styles or says `none`.

If you sync your vault, update Glasspane on every computer. Version 0.1.1 takes styles and tags for notes. Their names and their glass come back once the newer version reads them, but pictures for dark mode are lost when the older one saves its settings.

## 0.1.1 - 2026-12-26

### Fixed

- The wallpaper of the window stays when its picture is renamed or moved, and so do the pictures of saved looks. Until now a built-in wallpaper took their place.

### Changed

- Glass is drawn a little faster, and less is done at the start in vaults with many files.

## 0.1.0 - 2026-12-25

First version.

### Added

- Page glass for single notes, for folders and for all notes at once, with a wallpaper of its own, refraction and highlights along the edge, a floating title bar and callouts as cards. It is drawn once and does not blur live.
- Bases, canvases and drawings of Excalidraw can lie on such glass too, with that of a folder also PDFs and media files, and with that of all notes graphs as well.
- Depth for page glass, and a style without any blur: the wallpaper looks a little larger through the glass, the edge throws a shadow onto it, and text can carry a soft outline of its own, only as strong as each wallpaper calls for, so that the wallpaper stays visible and keeps its colors.
- The wallpaper of a page can fill the whole window while the page is open, with glass under the sidebars, the ribbon, the tabs, the status bar and the buttons of the window. One that all notes share stands still while you go from note to note.
- Text in the colors of the wallpaper: dark on a bright one, light on a dark one, whatever the theme, with headings and links in the color that catches the eye. Text, and headings and links, can also have a color that you choose. It gets lighter or darker where it would be lost, or is used exactly as it is.
- Your own picture fits a page of any shape: drag to choose the part that shows, or show all of it and have the room beside it filled from its edges, with a blurred copy or with a solid color.
- Capsules of the floating title bar pick light or dark for their title and icons by what lies behind them.
- What other plugins put into a note goes with the glass: toolbars, icons, markers, colored words, drawings and formulas.
- Glass over the whole window, off by default, in two modes: a wallpaper drawn by the plugin on every desktop system, and experimental native glass on Windows 11 22H2 or later and on macOS.
- Opacity, blur and tint for ten regions of the interface.
- Built-in wallpapers, three-color gradients and images from the vault.
- Card layout, corners, outlines and spacing.
- Colors for light and dark mode, fonts, text size, line height and line width.
- Showing, fading or hiding seven parts of the interface.
- Ready-made looks, saved looks, and import and export as JSON.
- A readability guard that raises the opacity when text would lose contrast.
- Ways back from a look that went wrong: a 15 second trial for risky changes, a pause after two unfinished starts, commands and command line handlers.
- Settings are safe while a sync holds their file: it is read as soon as it can be opened, and nothing is written before. A damaged file is copied before the defaults take its place.
- A light performance level, also used on battery power.
- An icon in the ribbon that opens the settings of the current page.
- English, Traditional and Simplified Chinese, Japanese, Korean, German, French and Spanish.
