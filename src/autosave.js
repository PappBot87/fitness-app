// Automatic copies kept by the browser on this phone: one a day, the last 7, plus one from just before an import.
// They help after a bad import or a mistake. They go away if the app is deleted, so exported files still matter.
const KEEP = 7;
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('copies', { create: true });

export async function listCopies() {
  if (!navigator.storage?.getDirectory) return [];
  const out = [];
  for await (const [name, handle] of (await folder()).entries()) {
    if (handle.kind !== 'file' || !/^(day-\d{4}-\d\d-\d\d|before-import)\.json$/.test(name)) continue;
    const file = await handle.getFile();
    if (file.size) out.push({ name, at: file.lastModified, size: file.size });
  }
  return out.sort((a, b) => b.at - a.at);
}
export async function saveCopy(name, data) {
  if (!navigator.storage?.getDirectory) return false;
  const dir = await folder();
  // createWritable swaps the file in only when it is complete, so a crash never leaves half a copy.
  const w = await (await dir.getFileHandle(`${name}.json`, { create: true })).createWritable();
  await w.write(JSON.stringify(data));
  await w.close();
  const days = (await listCopies()).filter((c) => c.name.startsWith('day-')).map((c) => c.name).sort().reverse();
  for (const old of days.slice(KEEP)) await dir.removeEntry(old);
  return true;
}
export const readCopy = async (name) => JSON.parse(await (await (await (await folder()).getFileHandle(name)).getFile()).text());
