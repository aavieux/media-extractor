<img src="icons/icon-128.png" width="96" alt="">

# Media Extractor

Chrome extension: hover over anything on a page, click, and the original image opens in a new tab on its own.

## Screenshots

Hover over a photo: it gets outlined, even through the caption overlay on top of it.

![Hovering a gallery tile](screenshots/1-hover-gallery.png)

It also finds images set as CSS backgrounds, like this banner.

![Hovering a background image](screenshots/2-background-image.png)

Click, and the original image opens on its own in a new tab.

![The original image in a new tab](screenshots/3-original-in-new-tab.png)

## Install

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose this `media-extractor` folder.
4. Optional: pin it from the puzzle-piece menu so the icon is always visible.

After editing any file, press the reload icon on the extension's card in `chrome://extensions`.

## Use

1. Click the extension icon, or press **Alt+Shift+E** (change it at `chrome://extensions/shortcuts`). The icon shows **ON**.
2. Hover: the image under the cursor is outlined, with its file name.
3. **Click** to open the original in a new tab. **Shift+click** opens it and keeps picking. **Esc** stops.

## How it finds the original

- Looks at everything under the cursor, top to bottom, so it sees through invisible overlays that block right-click saving.
- Checks `<img>`, `<picture>`, `srcset` (takes the largest), lazy-load attributes (`data-src`, …), lightbox attributes (`data-original`, `data-zoom-image`, …), a link around the image pointing to an image file, CSS background images, video posters, SVG images and canvases.
- Undoes common "resized copy" URLs, and only uses the result if it loads: WordPress `-300x200.jpg`, X/Twitter `name=orig`, Pinterest `/originals/`, Reddit previews, Google `=s0`, Shopify sizes.
- `data:` and `blob:` images open in a small built-in viewer page.

## Limits

- Chrome doesn't allow extensions on its own pages (`chrome://…`, the Chrome Web Store).
- Only the main page is searched, not images inside embedded frames (iframes).
- Some sites only send a small image and keep the original on their servers; then the largest one the page has is what you get.
