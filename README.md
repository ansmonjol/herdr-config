# Personal Herdr setup

This repo is my `~/.config/herdr-app`: the files that make up my Herdr window.

- `layouts/my-main.json`: my layout, cloned from the shipped `main`.
- `mods/my-side/`: my sidebar, cloned from `sheet-side`.
- `mods/lago-bar/`: the Lago bar in the title row.
- `keys.json`, `settings.json`, `themes/`: personal keys, settings and theme.
- `docs/`: design notes.

Only these files are tracked (see `.gitignore`, an allow-list). Herdr's own
layouts, mods and state files are not.

## Restore

1. Install Herdr and start it once so it creates a fresh `~/.config/herdr-app`.
2. Quit Herdr, then clone this repo into that folder:
   `cd ~/.config/herdr-app && git init -b main && git remote add origin <url> && git fetch && git checkout -f origin/main`
   (or clone elsewhere and copy the tracked files over).
3. Start Herdr and pick the layout: `herdr-app do layout.switch --name my-main`.
