/** Tells the app-wide banner that a sync just started, so it follows along. */
export const SYNC_STARTED_EVENT = "trackflow:sync-started";

export function announceSyncStarted() {
  window.dispatchEvent(new Event(SYNC_STARTED_EVENT));
}
