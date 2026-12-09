/**
 * Arriving by a card's address (app/songs/[slug]/[card]): the card opens once, on that visit. Its history entry is then
 * marked, so coming back to it (Back from all songs, Forward) shows the song page without opening the card again; Next
 * keeps a history entry's own state when it restores one (app-router-state.js completeTraverseNavigation).
 */
const MARK = "soundscapeArrived";

/** Whether this history entry still has its card to open (not marked yet). */
export const arrivalPending = () => !(history.state as Record<string, unknown> | null)?.[MARK];

/**
 * The arrival made: this entry becomes the song's own (its address), marked. The open card's mark, which a reload keeps,
 * goes with the rest (CardDetail would think its step was already there); and as the data carries none of Next's own
 * state, Next copies its own in and takes the new address as its own too.
 */
export const markArrived = (songUrl: string) => history.replaceState({ [MARK]: true }, "", songUrl);
