# Security

## Reporting a problem

Please do not open a public issue. [Report it privately on GitHub](https://github.com/sapphirealpha/glasspane/security/advisories/new) instead. Only you and the maintainers can see the report. If that page does not open for you, open an issue that only asks for a private contact, without details.

Describe what an attacker could do, the steps to reproduce it, and the versions of Glasspane and Obsidian. If a look triggers the problem, attach its JSON.

Fixes go into the latest version only.

## In scope

Imported looks and styles are untrusted input, and so is `data.json`, because it can arrive through sync. Reports are welcome about any way to make either of them:

- put CSS, HTML or script into the app beyond the settings a look or a style is meant to change,
- cause a network request,
- reach files outside the vault,
- get around the pause after failed starts or the reset commands.

The same goes for an imported look that gets around the trial for risky changes while that setting is on. A look that arrives through `data.json` was confirmed on another device, so it applies without a trial by design.

Leaking private data through an exported look or style is in scope too, and so are the build and release workflows.

## Out of scope

- Problems in Obsidian or Electron that also happen without Glasspane. Report them to those projects.
- A look that is ugly or hard to read but can be reset.
