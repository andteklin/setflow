import { MAX_CAPO, capoChoices } from "./chart";
import { h, load, save } from "./dom";

/**
 * Capo per song, in this browser tab only (issue #31). Like the Stage display
 * mode, each open tab chooses for itself: two tabs on one device can show
 * different capos, a reload keeps the tab's choice, and a new tab starts with
 * none. A capo chosen for one song never carries into the next: each song
 * shows its own remembered capo, or none. Nothing here reaches the host or
 * other screens.
 */
const STORE = "setflow.capo";

export function savedCapo(songId: string | undefined): number {
  if (!songId) return 0;
  const capo = load<Record<string, number>>(STORE, {}, "session")[songId] ?? 0;
  return Number.isInteger(capo) && capo >= 0 && capo <= MAX_CAPO ? capo : 0;
}

export function saveCapo(songId: string, capo: number): void {
  const all = load<Record<string, number>>(STORE, {}, "session");
  if (capo) all[songId] = capo;
  else delete all[songId];
  save(STORE, all, "session");
}

/** A capo picker for the loaded song; disabled until a song is loaded. */
export function capoPicker(songId: string | undefined, key: string, onChange: (capo: number) => void, className = ""): HTMLSelectElement {
  const current = savedCapo(songId);
  return h(
    "select",
    {
      class: className,
      title: "Capo in this tab only: chords show the shapes to play",
      "aria-label": "Capo",
      disabled: !songId,
      onchange: (e: Event) => {
        if (!songId) return;
        const capo = Number((e.target as HTMLSelectElement).value);
        saveCapo(songId, capo);
        onChange(capo);
      },
    },
    capoChoices(key).map((c) => h("option", { value: String(c.capo), selected: c.capo === current }, c.label)),
  );
}
