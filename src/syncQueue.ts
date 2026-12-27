// A sync reads a snapshot. Calls made after it starts must await a new
// snapshot, including the last edit made before sharing or publishing.
export function syncQueue(run: () => Promise<boolean>) {
  let tail = Promise.resolve(false);
  let pending: Promise<boolean> | undefined;
  function start() {
    pending = undefined;
    return run();
  }
  return () => {
    if (!pending) pending = tail = tail.then(start, start);
    return pending;
  };
}
