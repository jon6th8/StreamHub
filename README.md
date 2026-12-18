# StreamHub
StreamHub is a free, open-source software built to be a unified app, built in Electron. For any questions or issues with the software, DM me on discord at jon6th8
It includes the ability to reorganize and customize based on which streaming sites you do and don't use.
Everything is a work in progress so please be patient with bug fixes or questions you need help with.

All your streaming services in one dark-themed window.

Built in: Disney+, Peacock, Paramount+, Prime Video, Netflix, Crunchyroll.
Add from the catalog: HBO Max, Hulu, ESPN, Fox One, Tubi, Apple TV, YouTube, YouTube TV, Pluto TV,
Plex, The Roku Channel, Starz, AMC+, discovery+, fuboTV, Sling TV, Philo, or any https site (Custom website).

## Run
    npm install
    npm start          # needs internet on first launch: Widevine downloads once

Node.js 18+. If Linux complains about the sandbox: `npm start -- --no-sandbox`.
Optional Linux hardware decode: `STREAMHUB_HWACCEL=1 npm start`.

## Use
- Ctrl+B hides/shows the sidebar while watching. Drag sidebar icons to reorder.
- Home button (top of sidebar, or Ctrl+0) shows all services as tiles. "+" adds/removes services.
- Ctrl+1..9 jump to a service. Alt+Left/Right back/forward. F11 fullscreen.
- Each service keeps its own login. Right-click a service: refresh, hard refresh, customize, ad blocking, open in system browser, sign out, remove.
- Switching away pauses and mutes the old service.
- Captions/subtitles: use each service's own CC button in its player (the app doesn't block them).

## Ad & tracker blocking
- Shield button (bottom of the sidebar): turns blocking on/off for every app (the page reloads). The badge counts blocked requests.
- Right-click an app > "Turn ad blocking off for this app" if a site misbehaves.
- Uses Ghostery's open-source adblocker engine with EasyList/EasyPrivacy/uBlock-style lists, downloaded and cached on first
  online launch. A small built-in list works instantly and offline. YouTube also gets extra ad-skipping.
- Ads that a service stitches into the video stream itself (Hulu, Peacock, Tubi, Pluto ad tiers) can't be removed this way.
- Developer test: `STREAMHUB_TEST_BLOCK=1 xvfb-run npx electron . --no-sandbox`.

## Customize apps
- "Customize apps" (home screen button or the sliders icon in the sidebar): switch apps on/off so only the ones
  you use appear, reorder them, add any website, and use the pencil to rename, recolour or choose your own icon image
  ("Use website icon" goes back to the site's own). Hidden apps keep their saved logins. Right-click a service > Customize…

## Saved logins
- Services stay signed in between launches on their own. If one signs you out, StreamHub can fill the login for you.
- When you sign in, a bar offers to Save / Not now / Never. Passwords are encrypted with the OS secure store
  (Windows DPAPI, macOS Keychain, Linux GNOME Keyring/KWallet) and only filled into the same service and website.
  You still press Sign in yourself. Manage or delete them with the key button in the sidebar.
- On Linux without a keyring, saving is disabled rather than storing passwords weakly.
- Developer test: `STREAMHUB_TEST_LOGIN=1 xvfb-run npx electron . --no-sandbox` (uses a local fake login page).

## Quality
This runs standard (software) Widevine, like Chrome: typically up to 720p on Netflix and
sometimes lower elsewhere. For 1080p/4K use "Open in system browser" (Edge on Windows for Netflix,
or the service's own app).

## Build an installer
    npm run dist

## Windows .exe
- `StreamHub-1.0.0-portable.exe`: double-click to run, no install needed.
- Real installer (Start Menu + desktop shortcut, uninstaller): on a Windows PC with Node.js run
      npm install
      npm run dist:win
  and open `release\StreamHub Setup 1.0.0.exe`. (Building the installer needs Windows or Wine.)
- Building on Windows/CI: electron-builder must use the castLabs build, e.g.
  `npx electron-builder --win --config.electronVersion=39.8.10+wvcus` after `npm install`.

## Icons
Tiles use each service's own icon, fetched from its website on first run (needs internet) and cached
locally. Nothing is bundled; if an icon can't be fetched, the coloured letter tile is shown.


## Installer
`StreamHub-Setup-1.6.1.exe` installs per-user to `%LOCALAPPDATA%\Programs\StreamHub`, adds Start Menu + Desktop shortcuts and an entry in Settings > Apps (with uninstaller). Built from `build/installer.nsi` with makensis; copy `build/icon.ico` and the `win-unpacked` build folder beside it to compile. User data in `%APPDATA%\streamhub` is kept on uninstall.

**Sidebar:** hide/show with Ctrl+B (works while a service is playing), the panel button at the bottom of the sidebar, or View > Toggle sidebar. While hidden, a small › tab at the left edge brings it back. The sidebar always starts visible.

## Repository / releases
- `npm install` then `npm start` to run from source.
- Pushing a tag like `v1.6.2` runs the **Build Windows installer** GitHub Action, which builds the NSIS installer and portable exe on a Windows runner and attaches them to the release. You can also run it manually from the Actions tab.
- `build/installer.nsi` is an optional hand-written installer script (used when building from Linux without Wine).
- StreamHub only loads each service's own website. Streaming logos and trademarks belong to their owners; no accounts or credentials are included. Saved passwords stay encrypted on your machine.
