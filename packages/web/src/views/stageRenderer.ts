import {
  fitText,
  liveView,
  occurrenceLines,
  occurrenceText,
  previewLines,
  renderLines,
  serviceView,
  withCapo,
  type DisplayMode,
} from "../chart";
import { h, mount } from "../dom";
import type { LiveSnapshot } from "../live";
import { sectionMap } from "../sectionMap";

/** The next section's opening lines to preview. */
const PREVIEW_LINES = 2;

export interface StageRenderer {
  /** Root element containing the complete Stage display. */
  el: HTMLElement;

  /** Render the latest network-delivered snapshot. */
  render(snapshot: LiveSnapshot): void;

  /** Change what is shown (chords or lyrics only) and redraw the last snapshot. */
  setDisplay(display: DisplayMode): void;

  /** Remove event listeners and release renderer resources. */
  dispose(): void;
}

export interface StageNavigation {
  /** Send NEXT or PREVIOUS for the whole band, through the same path as a clicker. */
  send(type: "NEXT" | "PREVIOUS"): void;

  /** Whether this screen may send right now: it is conducting, or the MD approved it as an input. */
  allowed(): boolean;
}

export interface StageRendererOptions {
  /**
   * Show PREVIOUS / NEXT buttons under the chart (issue #20). They move the
   * band, not this screen: a Stage display always mirrors the MD so the whole
   * band stays on the same section. Omitted by the Control View tab, which
   * has its own transport.
   */
  navigation?: StageNavigation;

  /**
   * Capo fret for this screen (issue #31), read on every render: chords show
   * the shapes to play and the header says so. Omitted (no capo) by the
   * Control View tab, which shows the band's real key.
   */
  capo?: () => number;
}

/** Shown on the PREVIOUS / NEXT buttons while this screen may not send. */
const NAVIGATION_LOCKED_HINT = "Ask the MD to allow this screen: move the mouse and choose “Use a clicker here”";

/**
 * Shared Stage display renderer.
 *
 * Used by both Stage View clients and the Control View Stage View tab.
 * Receives the same LiveSnapshot supplied by LiveClient, ensuring that
 * both displays use the same session state, content and rendering logic.
 * It always shows the MD's position, never a position of its own.
 *
 * This renderer does not:
 * - Establish network connections.
 * - Fetch or reconstruct song lyrics.
 * - Decide performance commands (navigation buttons call `options.navigation`).
 * - Handle clicker input.
 * - Persist display preferences.
 */
export function stageRenderer(
  initialDisplay: DisplayMode = "chords",
  options: StageRendererOptions = {},
): StageRenderer {
  let display = initialDisplay;

  // These elements persist across renders so the section map retains its
  // scroll position and internal state.
  const top = h("header", { class: "stage-top" });
  const map = sectionMap();
  const body = h("div", { class: "stage-body" });
  const screen = h("div", { class: "stage" }, top, map.el, body);

  function fitChartText() {
    if (!chartElement || disposed) return;

    if (chartElement.clientHeight === 0 || chartElement.clientWidth === 0) {
      return;
    }

    fitText(
      chartElement,
      Math.round(chartElement.clientHeight / 7),
      14,
    );
  }
  let chartElement: HTMLElement | null = null;
  const resizeObserver = new ResizeObserver(() => {
    if (chartElement) {
      fitChartText();
    }
  });


  let disposed = false;
  let resizeFrame = 0;
  let lastSnapshot: LiveSnapshot | null = null;

  const render = (snap: LiveSnapshot): void => {
    if (disposed) return;
    lastSnapshot = snap;

    const state = snap.status?.state ?? null;
    const view = liveView(state, snap.content);
    const service = serviceView(snap.status);

    // Always the MD's position, so every Stage screen shows the same thing.
    const { current, next, repetition } = view;

    // Chords as this screen reads them: moved for its capo, if any. Lyrics-only
    // shows no chords, so a capo changes nothing there.
    const capo = display === "chords" ? (options.capo?.() ?? 0) : 0;
    const shapes = withCapo(view, capo);

    // PREVIOUS / NEXT for the whole band (issue #20). The host decides what a
    // press does at the edges (start, next song, reopen an ended song), as it
    // does for the MD's own buttons and clickers, and reports any refusal.
    let navigation: HTMLElement | null = null;

    if (options.navigation) {
      const { send, allowed } = options.navigation;
      const permitted = allowed();
      const locked = !snap.connected || !snap.content || !permitted;
      const hint = permitted ? undefined : NAVIGATION_LOCKED_HINT;

      navigation = h(
        "div",
        { class: "stage-navigation" },
        h("button", { class: "stage-previous", disabled: locked, title: hint, onclick: () => send("PREVIOUS") }, "PREVIOUS"),
        h("button", { class: "stage-next-button", disabled: locked, title: hint, onclick: () => send("NEXT") }, "NEXT"),
      );
    }

    // Update the section map using the same authoritative state and
    // content that Stage View receives.
    map.update(state, snap.content);

    // Stage header.
    mount(
      top,
      h(
        "span",
        { class: "stage-title" },
        (snap.content?.title ?? "SetFlow").toUpperCase(),
      ),
      h(
        "span",
        { class: "row" },
        service.position
          ? h("span", { class: "stage-position" }, service.position.toUpperCase())
          : null,
        capo
          ? h("span", { class: "stage-capo" }, shapes.key ? `CAPO ${capo} · ${shapes.key}` : `CAPO ${capo}`)
          : null,
        view.key
          ? h("span", { class: "stage-key", title: capo ? "Sounding key" : undefined }, view.key)
          : null,
      ),
    );

    // Preview the opening lines of the next section.
    const preview = next
      ? h(
          "div",
          { class: "stage-next-preview" },
          renderLines(
            previewLines(
              occurrenceLines(
                snap.content,
                next.occ,
                next.section,
              ),
              PREVIEW_LINES,
            ),
            shapes.semitones,
            { mode: display, key: shapes.key },
          ),
        )
      : null;

    const nextSong = service.nextSong
      ? h(
          "div",
          null,
          h("span", { class: "muted" }, "NEXT SONG: "),
          service.nextSong.toUpperCase(),
        )
      : null;

    // Next-section / vamp / ended sidebar.
    let side: HTMLElement;

    if (view.status === "ended") {
      side = h(
        "aside",
        { class: nextSong ? "stage-next" : "stage-next ended" },
        nextSong ?? "ENDED",
      );
    } else if (view.vamping) {
      side = h(
        "aside",
        { class: "stage-next" },
        h(
          "div",
          null,
          h("span", { class: "muted" }, "EXIT TO: "),
          occurrenceText(next?.section, next?.occ) || "END",
        ),
        preview,
      );
    } else if (next) {
      side = h(
        "aside",
        { class: "stage-next" },
        h(
          "div",
          null,
          h(
            "span",
            { class: "muted" },
            view.status === "ready" ? "FIRST: " : "NEXT: ",
          ),
          occurrenceText(next.section, next.occ),
        ),
        preview,
      );
    } else {
      side = h(
        "aside",
        { class: "stage-next" },
        view.status === "active"
          ? [
              h("div", { class: "muted" }, "LAST SECTION"),
              nextSong,
            ]
          : "",
      );
    }

    // Current section and lyrics chart.
    const chart = h("div", { class: "stage-chart" });
    // Each render replaces the chart: watch only the new one, so replaced
    // charts are not kept alive by the observer until dispose.
    if (chartElement) resizeObserver.unobserve(chartElement);
    chartElement = chart;
    resizeObserver.observe(chart);

    let heading: HTMLElement;

    if (view.status === "idle") {
      heading = h(
        "div",
        { class: "stage-current idle" },
        snap.status?.recovery ? "WAITING TO RESUME" : "WAITING FOR MD",
      );
    } else if (view.status === "ready") {
      heading = h(
        "div",
        { class: "stage-current idle" },
        "READY",
      );
    } else if (view.status === "ended") {
      heading = h(
        "div",
        { class: "stage-current idle" },
        "ENDED",
      );
    } else {
      heading = h(
        "div",
        { class: "stage-current" },
        h(
          "span",
          null,
          current?.section.sourceLabel.toUpperCase() ?? "",
        ),
        repetition && !view.vamping
          ? h("span", { class: "stage-rep" }, repetition)
          : null,
      );

      if (current) {
        chart.append(
          renderLines(
            occurrenceLines(
              snap.content,
              current.occ,
              current.section,
            ),
            shapes.semitones,
            { mode: display, key: shapes.key },
          ),
        );
      }
    }

    // Render the complete Stage body.
    mount(
      body,
      h(
        "main",
        { class: "stage-main" },

        // Preserve the last known state when disconnected.
        snap.connected
          ? null
          : h(
              "div",
              { class: "banner warn" },
              "Disconnected — last known state",
            ),

        heading,

        view.vamping
          ? h("div", { class: "vamp-badge" }, "VAMP — UNTIL CUE")
          : null,

        state?.cues.length
          ? h(
              "div",
              { class: "stage-cues" },
              state.cues.join(" · "),
            )
          : null,

        chart,

        // Band PREVIOUS / NEXT (issue #20); absent unless enabled.
        navigation,
      ),
      side,
    );

    // Fit the lyrics to the available chart area.
    if (resizeFrame) cancelAnimationFrame(resizeFrame);

   resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      if (disposed || !screen.isConnected) return;

      fitChartText();
    });
  };

  const onResize = (): void => {
    map.reflow();
  };


  window.addEventListener("resize", onResize);

  return {
    el: screen,

    render(snapshot: LiveSnapshot): void {
      if (disposed) return;
      render(snapshot);
    },

    setDisplay(mode: DisplayMode): void {
      if (disposed) return;
      display = mode;
      if (lastSnapshot) render(lastSnapshot);
    },

    dispose(): void {
      if (disposed) return;

      disposed = true;

      window.removeEventListener("resize", onResize);
      resizeObserver.disconnect();

      if (resizeFrame) {
        cancelAnimationFrame(resizeFrame);
        resizeFrame = 0;
      }
    },
  };
}
