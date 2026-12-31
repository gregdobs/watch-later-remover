# Watch Later Remover

A Chrome extension for removing videos from your YouTube
[Watch Later playlist](https://www.youtube.com/playlist?list=WL) without digging through the menu.

## Features

- A trash button next to the 3 dots on every video.
- Checkboxes for multi-select, with shift-click for a range.
- Bulk removal with a confirmation click, progress and a Stop button.
- Escape clears the selection.

## Install

1. Download or clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the project folder.
4. Reload your Watch Later page.

After changing the code, click the reload arrow on the extension, then refresh the page.

## How it works

The script clicks YouTube's own "Remove from Watch Later" menu item, matched to the
row's video, so there are no API keys or extra permissions.

## Limits

- "Select all" covers only the videos YouTube has loaded. Scroll down to load more.
- Bulk removal runs one video at a time, so keep the tab open until it finishes.
- A YouTube redesign of the playlist page could break it.
