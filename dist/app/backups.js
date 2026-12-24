/*
 * Backup copies of songs in use, 6.11.0 (they replace the ZIP copy every song used to keep).
 *
 * When a song is opened, edited or playtested, its outline and charts are copied once to
 * 'backup:<song>'. The copies are deleted when everything is saved and nothing has been done for five
 * minutes; the next use makes a new one. If the app stops in the middle of saving, the next start finds
 * the copy and takes any chart that is missing or broken from it (loadSplitSession). Media files are not
 * copied: they are written only when imported or replaced, each in one transaction with its index.
 */
'use strict';
const DCBackups = (() => {
  const PREFIX = 'backup:',
    IDLE = 5 * 60 * 1000,
    held = new Set();
  let timer = 0,
    lastActivity = 0;
  /** Makes the copy of a song unless it already has one. */
  function ensure(songId) {
    if (!ready || !songId || held.has(songId)) return;
    const item = session?.songs.find((s) => s.id === songId);
    // A song whose charts are not loaded has nothing new to copy (6.14.0).
    if (!item || item.charts.some((c) => c.stub)) return;
    held.add(songId);
    DCProject.sync(session);
    const record = { at: Date.now(), songId, title: item.song.title, item: C.clone(item) };
    writeChain = writeChain
      .catch(() => {})
      .then(() => DCStore.write({ put: [[PREFIX + songId, record]] }))
      .catch(() => held.delete(songId));
    activity();
  }
  /** Something was done: the copies are kept for another five minutes. */
  function activity() {
    lastActivity++;
    clearTimeout(timer);
    if (held.size) timer = setTimeout(sweep, IDLE);
  }
  /** Five quiet minutes: once the last save is through, the copies go. */
  async function sweep() {
    if (!held.size) return;
    // The save below counts as activity itself, so the mark is taken after it.
    flushSave(false);
    const started = lastActivity;
    await writeChain.catch(() => {});
    if (lastActivity !== started || saveFailed()) {
      activity();
      return;
    }
    const keys = [...held].map((id) => PREFIX + id);
    held.clear();
    await DCStore.write({ del: keys }).catch(() => {});
  }
  const saveFailed = () => /失败|异常/.test($('saveState')?.textContent || '');
  /** All copies found at start, by song id. */
  async function readAll() {
    const keys = await DCStore.keys(PREFIX).catch(() => []),
      values = await DCStore.getMany(keys).catch(() => []),
      out = new Map();
    keys.forEach((k, i) => values[i]?.item && out.set(k.slice(PREFIX.length), values[i]));
    return out;
  }
  /** After a good start the copies of the last session are not needed. */
  async function dropAll() {
    held.clear();
    const keys = await DCStore.keys(PREFIX).catch(() => []);
    if (keys.length) await DCStore.write({ del: keys }).catch(() => {});
  }
  return { ensure, activity, sweep, readAll, dropAll, held: () => [...held] };
})();
window.DCBackups = DCBackups;
