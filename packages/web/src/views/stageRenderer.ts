import {
  fitText,
  liveView,
  occurrenceLines,
  occurrenceText,
  previewLines,
  renderLines,
  serviceView,
  type DisplayMode,
} from "../chart";
import type { SectionOccurrence } from "@setflow/core";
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

  /** Change what is shown (chords or lyrics only) and redraw the last snapshot. Keeps any local verse position. */
  setDisplay(display: DisplayMode): void;

  /** Step this display one occurrence back. Local only; a no-op unless `localNavigation` is on. */
  previous(): void;

  /** Step this display one occurrence forward. Local only; a no-op unless `localNavigation` is on. */
  next(): void;

  /** Jump back to the occurrence the MD is on. Local only; a no-op unless `localNavigation` is on. */
  returnToCurrent(): void;

  /** Remove event listeners and release renderer resources. */
  dispose(): void;
}

export interface StageRendererOptions {
  /**
   * Let this display look at other occurrences of the song than the one the
   * MD is on (issue #20). It never sends a command: the position is local to
   * this screen and snaps back whenever the MD moves or the session changes.
   * Off by default, so the Control View tab always follows the MD.
   */
  localNavigation?: boolean;
}

/**
 * Shared Stage display renderer.
 *
 * Used by both Stage View clients and the Control View Stage View tab.
 * Receives the same LiveSnapshot supplied by LiveClient, ensuring that
 * both displays use the same session state, content and rendering logic.
 *
 * This renderer does not:
 * - Establish network connections.
 * - Fetch or reconstruct song lyrics.
 * - Control the performance.
 * - Handle clicker input.
 * - Persist display preferences.
 */
export function stageRenderer(
  initialDisplay: DisplayMode = "chords",
  options: StageRendererOptions = {},
): StageRenderer {
  const localNavigation = options.localNavigation === true;
  let display = initialDisplay;

  // These elements persist across renders so the section map retains its
  // scroll position and internal state.
  const top = h("header", { class: "stage-top" });
  const map = sectionMap();
  const body = h("div", { class: "stage-body" });
  const screen = h("div", { class: "stage" }, top, map.el, body);

  let disposed = false;
  let resizeFrame = 0;
  let lastSnapshot: LiveSnapshot | null = null;

  // Local navigation state (only used when `localNavigation` is on).
  let localOccurrenceId: string | null = null;
  let controllerOccurrenceId: string | null = null;
  let currentSessionId: string | null = null;

  /** The occurrences of the loaded song, in play order. */
  const songOccurrences = (snap: LiveSnapshot): SectionOccurrence[] => {
    const content = snap.content;
    const sequence = snap.status?.state?.sequence;
    if (!content || !sequence) return [];
    return sequence.filter((occ) =>
      content.sections.some((section) => section.id === occ.sectionId),
    );
  };

  const navigate = (direction: -1 | 1): void => {
    if (!localNavigation || disposed || !lastSnapshot) return;

    const occurrences = songOccurrences(lastSnapshot);
    const index = occurrences.findIndex((occ) => occ.id === localOccurrenceId);
    if (index < 0) return;

    const target = Math.max(0, Math.min(occurrences.length - 1, index + direction));
    localOccurrenceId = occurrences[target].id;
    render(lastSnapshot);
  };

  const returnToCurrent = (): void => {
    if (!localNavigation || disposed || !lastSnapshot) return;

    const controllerId = lastSnapshot.status?.state?.currentOccurrenceId;
    if (!controllerId) return;

    localOccurrenceId = controllerId;
    render(lastSnapshot);
  };

  const render = (snap: LiveSnapshot): void => {
    if (disposed) return;
    lastSnapshot = snap;

    const state = snap.status?.state ?? null;
    const view = liveView(state, snap.content);
    const service = serviceView(snap.status);

    // What the chart, repetition label and next-section preview describe.
    // By default that is whatever the MD is on; with local navigation, it is
    // this screen's own position.
    let current = view.current;
    let next = view.next;
    let repetition = view.repetition;
    let navigation: HTMLElement | null = null;

    if (localNavigation) {
      // Snap back to the MD whenever the MD moves or the session changes.
      const sessionId = snap.content?.sessionId ?? null;
      const controllerId = state?.currentOccurrenceId ?? null;

      if (sessionId !== currentSessionId || controllerId !== controllerOccurrenceId) {
        currentSessionId = sessionId;
        controllerOccurrenceId = controllerId;
        localOccurrenceId = controllerId;
      }

      const sections = new Map(snap.content?.sections.map((s) => [s.id, s]) ?? []);
      const resolve = (occ: SectionOccurrence | undefined) => {
        const section = occ && sections.get(occ.sectionId);
        return occ && section ? { occ, section } : null;
      };

      const occurrences = songOccurrences(snap);
      const index = occurrences.findIndex((occ) => occ.id === localOccurrenceId);

      // Without a local position (nothing started yet), show what the MD shows.
      if (index >= 0) {
        current = resolve(occurrences[index]);
        next = resolve(occurrences[index + 1]);
        const occ = occurrences[index];
        repetition = occ.repetitionCount > 1 ? `${occ.repetitionIndex + 1}/${occ.repetitionCount}` : "";
      }

      navigation = h(
        "div",
        { class: "stage-navigation" },
        h("button", { class: "stage-previous", disabled: index <= 0, onclick: () => navigate(-1) }, "PREVIOUS"),
        h(
          "button",
          {
            class: "stage-return",
            disabled: !controllerOccurrenceId || localOccurrenceId === controllerOccurrenceId,
            onclick: returnToCurrent,
          },
          "CURRENT VERSE",
        ),
        h(
          "button",
          { class: "stage-next-button", disabled: index < 0 || index >= occurrences.length - 1, onclick: () => navigate(1) },
          "NEXT",
        ),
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
        view.key
          ? h("span", { class: "stage-key" }, view.key)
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
            view.semitones,
            { mode: display, key: view.key },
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
            view.semitones,
            { mode: display, key: view.key },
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

        // Local verse navigation (issue #20); absent unless enabled.
        navigation,
      ),
      side,
    );

    // Fit the lyrics to the available chart area.
    if (resizeFrame) cancelAnimationFrame(resizeFrame);

    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      if (disposed || !screen.isConnected) return;

      if (chart.clientHeight === 0 || chart.clientWidth === 0) return;

      fitText(
        chart,
        Math.round(chart.clientHeight / 7),
        14,
      );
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

    previous: () => navigate(-1),
    next: () => navigate(1),
    returnToCurrent,

    dispose(): void {
      if (disposed) return;

      disposed = true;

      window.removeEventListener("resize", onResize);

      if (resizeFrame) {
        cancelAnimationFrame(resizeFrame);
        resizeFrame = 0;
      }
    },
  };
}
