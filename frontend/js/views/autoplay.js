// Autoplay: every enabled film back to back, round and round, until someone
// stops it or picks a film. Meant to fill the screen (or TV) in quiet moments.
// Views are not counted, so "Mest sedda" keeps showing what people chose.
import { getPieces, play } from "../api.js";
import { t } from "../i18n.js";
import { showToast } from "../toast.js";
import { renderGrid } from "./grid.js";
import { nextPiece } from "./player-logic.js";
import { renderLocalMode, renderTvPopup } from "./player.js";

// Give up after this many films in a row fail, rather than spin forever.
const MAX_FAILURES = 5;

export function renderAutoplay(root, ctx) {
  let disposed = false;
  let clipCleanup = null; // the current film's player or TV popup
  let gridCleanup = null; // TV mode only; stays mounted between films
  let currentKey = null;
  let failures = 0;

  function leave(notice) {
    if (disposed) return;
    if (ctx.nowPlaying?.key === currentKey) ctx.nowPlaying = null;
    if (notice) showToast(notice);
    ctx.navigate({ name: "grid" });
  }

  function dropClip() {
    clipCleanup?.();
    clipCleanup = null;
  }

  function show(np) {
    dropClip();
    if (np.mode === "tv") {
      // Keep the grid between films so someone browsing does not lose their place.
      if (!gridCleanup) gridCleanup = renderGrid(root, ctx);
      clipCleanup = renderTvPopup(root, ctx, np, leave, { onEnd: ended, countView: false });
    } else {
      gridCleanup?.();
      gridCleanup = null;
      root.replaceChildren();
      clipCleanup = renderLocalMode(root, np, leave, {
        onEnd: ended,
        onError: () => failed(t("player.videoError")),
        countView: false,
        caption: true,
      });
    }
  }

  function ended() {
    failures = 0;
    advance();
  }

  function failed(notice) {
    failures += 1;
    if (failures >= MAX_FAILURES) leave(notice);
    else advance();
  }

  async function advance() {
    // Fetched every time, so films added or switched off are picked up.
    let pieces;
    try {
      pieces = await getPieces({ sort: "name" });
    } catch (err) {
      console.error("autoplay: loading films failed", err);
      leave(t("grid.loadError"));
      return;
    }
    if (disposed) return;
    // Remembered on ctx: the next run carries on where this one stopped.
    const piece = nextPiece(pieces, ctx.autoplayLast);
    if (!piece) {
      leave(t("grid.empty"));
      return;
    }
    ctx.autoplayLast = piece.key;
    let np;
    try {
      np = await play(piece.key);
    } catch (err) {
      console.error("autoplay: play failed", err);
      if (!disposed) failed(t("grid.playError"));
      return;
    }
    if (disposed) return;
    currentKey = np.key;
    ctx.nowPlaying = np;
    show(np);
  }

  advance();

  return () => {
    disposed = true;
    dropClip();
    gridCleanup?.();
    gridCleanup = null;
  };
}
