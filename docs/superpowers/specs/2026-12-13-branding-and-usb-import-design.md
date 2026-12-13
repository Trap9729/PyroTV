# PyroTV: shop branding and USB media import

## Why
The device will be used by other shops, so each shop must be able to set its own colours and logo, and load the catalogue's films and images from a USB stick without technical help.

## Goals
- Change the colours of the whole app from Settings.
- Upload a logo shown at the top left.
- Import the catalogue's films and images from a USB stick, skipping files already on the device.

## Non-goals
- Setting every colour one by one.
- A different catalogue per shop.
- Converting or transcoding imported films: files are copied as they are.
- Theming the "cannot connect" page in `deploy/offline.html`.

## Anti-goals
- A colour choice that makes text unreadable.
- A half-copied film showing up after a pulled stick or a power cut.
- Changing how the app looks for a shop that touches nothing.

## Approaches considered
| Option | Trade-off |
|---|---|
| A. Ready-made themes only | Always readable, cannot match a shop's brand |
| **B. Background and accent colour, plus presets (chosen by the owner)** | Matches most brands, readability is kept by the app |
| C. Every colour separately | Full control, easy to break |

## Appearance (new Settings section, "Utseende")
- Presets: Night (today's look, the default), Red, Green, Blue, Light.
- Two colour choices, **background** and **accent**, using an in-app picker that works by touch (swatches plus hue/lightness sliders; a phone can use the same control).
- All other colours (surfaces, lines, secondary text, gradient, focus ring, text on accent buttons) are derived from those two. Text is light or dark by contrast. If the accent is too close to the background, it is adjusted until it stands out, and the screen says so.
- Hard-coded colours in the CSS are replaced by the derived variables. The video player overlay stays dark, since it sits on video, but uses the accent.
- A change applies at once on the touchscreen, also when made from a phone.
- "Reset to default" returns to Night.

## Logo (same section)
- PNG, JPG or WebP, at most 10 MB. It is resized on the device, transparency is kept. No SVG.
- Sources: **upload** from a phone, or **from USB** (a list of the images on the stick).
- Replaces the firework icon in the top bar. A switch, "show shop name next to logo" (default on), covers logos that already contain the name. (My addition.)
- "Remove" brings back the firework icon.

## Import (new Settings section, "Importera från USB")
1. **Check the stick:** searches all folders for the filenames the catalogue expects (ignoring upper/lower case), then shows how many are new, how many are already on the device, and which are not on the stick.
2. **Import:** copies the new ones with a progress bar and a cancel button.
3. When done, the new fireworks appear without a restart. Hidden pieces and view counts are untouched.

Rules:
- A file is **already on the device** when a file with that name and the same size is there. Same name but different size counts as updated and is replaced. (My call: this is how a corrected film gets onto the device.)
- Only files the catalogue names are copied.
- Each file is copied to a temporary name and renamed when complete.
- If it will not fit, keeping 1 GB free, the screen says how much is missing and nothing is copied.
- A pulled stick stops the import with a message. Finished files stay, and running it again continues.
- The same filename twice on the stick: the first by folder path is used.
- **Also in the setup wizard** (my proposal): a button on the manufacturer step. A new device has no films, and pieces without a film are hidden, so the wizard would otherwise list nothing.

## Backups
The existing USB settings backup also carries the two colours, the name switch and the logo, so one shop's look can be copied to another device. Old backup files still load and give the default look.

## Constraints
- Swedish only; new strings go in `frontend/js/i18n.js`.
- Sticks must be FAT32 or exFAT, which is what the device mounts today. FAT32 cannot hold a file over 4 GB.
- Pi 4 with 1 GB: copy in chunks, one import at a time, no heavy effects.
- USB mounting has not been verified on a real Pi (noted in `deploy/99-pyrotv-usb.rules`). It needs a test with a real stick.

## Left to the builder
API shapes, how progress is reported, preset colour values, layout details, and the update to the comment in the udev rules file.
