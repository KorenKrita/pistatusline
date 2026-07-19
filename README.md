# pistatusline

A customizable status line for the [pi coding agent](https://github.com/earendil-works),
rendered in the TUI footer.

This is a port of [**ccstatusline**](https://github.com/sirmalloc/ccstatusline)
by Matthew Breedlove. It reproduces ccstatusline's visual style — widgets,
colors, gradients, powerline separators — while sourcing its data from pi's
native session/model APIs instead of Claude Code.

## Features

- Renders a multi-line status line in pi's TUI footer, replacing the built-in footer.
- A broad widget set ported from ccstatusline: model, context usage (length /
  percentage / bar / window), Git and Jujutsu repository status, session cost /
  clock / name, token counters, memory and speed, and custom text / commands /
  symbols.
- pi-native widgets with no ccstatusline equivalent: **Skills** usage (explicit
  `/skill:` calls plus implicit skill reads) and context-**compaction** telemetry.
- Interactive configuration UI (run `/pistatusline`): per-line widget editor,
  widget picker, per-item colors, Powerline setup, terminal width / color-level
  options, and global overrides — all with a live preview.
- Powerline separators and gradients, with 16 / 256 / true-color output.
- Settings persisted to disk via pi-native storage; widget data comes from pi's
  session and model APIs.

## Relationship to ccstatusline

The rendering engine, ANSI/color/gradient/powerline utilities, widget render
logic, and type definitions are derived from ccstatusline and remain under its
original MIT license (© 2025 Matthew Breedlove). Widgets that depend on
Anthropic/Claude-specific data with no pi equivalent are omitted. See
[`NOTICE`](./NOTICE) for full attribution.

## Requirements

- pi coding agent (`@earendil-works/pi-coding-agent`)
- Node.js ≥ 18 (or Bun)

## Install (local development)

```sh
git clone https://github.com/KorenKrita/pistatusline.git ~/Code/pistatusline
cd ~/Code/pistatusline
bun install            # or: npm install
ln -s ~/Code/pistatusline ~/.pi/agent/extensions/pistatusline
```

pi loads the extension from `~/.pi/agent/extensions/` on startup. The entry
point is declared in `package.json` under `pi.extensions`.

## Development

```sh
bun run typecheck      # tsc --noEmit
bun test               # unit tests
```

## License

MIT — see [`LICENSE`](./LICENSE). Derivative of ccstatusline (MIT © 2025
Matthew Breedlove); port and pi integration © 2026 KorenKrita.
