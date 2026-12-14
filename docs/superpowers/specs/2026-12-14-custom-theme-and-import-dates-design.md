# PyroTV: Custom theme profile and date-aware USB import

## Why
A shop's own colours are lost as soon as someone taps a ready-made theme. A corrected film or image with the same file size is skipped by the USB import.

## Goals
- Save the current background and accent colour as one "Egen" (Custom) profile and switch back to it with one tap.
- Import from USB also picks up files that are newer on the stick, and shows which files will be replaced.

## Non-goals
- Several or named profiles.
- Saving the logo or the shop-name switch in the profile.
- Choosing individual files to import.
- Reading dates stored inside the video (MP4 metadata).

## Anti-goals
- The same unchanged stick reporting changes on every check.

## Approaches
**Profile (owner picked one slot):**

| Option | Trade-off |
|---|---|
| **One Custom slot (picked)** | One button, nothing to type on the touchscreen |
| Several named profiles | Flexible, needs naming, deleting and more screen |

**Detecting changes:**

| Option | Trade-off |
|---|---|
| **File modified date plus size (picked)** | Instant, works for films and images |
| Date inside the MP4 | Often missing or unchanged after editing, images have none |
| Compare file contents | Exact, but reads every film on every check, too slow on the Pi |

## Custom profile
- A sixth button, "Egen", after the ready-made themes. It is not shown until something is saved.
- A "Spara nuvarande färger som Egen" button saves the current two colours. If a profile already exists, ask before replacing it.
- "Reset to default" and picking another theme leave the profile as it is.
- Stored as two settings, so the existing USB backup carries it. Loading a backup without one removes it, as with all other settings.

## Import
A file the catalogue names is:

| On the device | On the stick | Result |
|---|---|---|
| not there | any | new |
| different size | any date | updated (as today) |
| same size | more than 2 seconds newer | updated (new) |
| same size | same or older | already there |

- A copied file keeps the stick's modified date, so the next check finds nothing to do.
- The check screen lists the files that will be replaced, with the stick file's date, and whether it is newer or older than the device copy. (Showing "older" is my addition: a different size still replaces, so this warns before going back to an old version.)
- Applies to both Settings and the setup wizard, which share the panel.

## Constraints
- Swedish only; strings in `frontend/js/i18n.js`.
- FAT32 stores dates in 2-second steps and without a time zone, so a clock change could make unchanged files look one hour newer once. The result is one extra copy.
- Files already on the device carry the date they were copied (or their original date if installed with `rsync -t`). A stick file changed before that date, with the same size, stays undetected.
- If the Pi's clock was behind when those files were copied, the first check may list them all as newer. Importing once fixes it.

## Left to the builder
API field names, the date format in the list, layout.
