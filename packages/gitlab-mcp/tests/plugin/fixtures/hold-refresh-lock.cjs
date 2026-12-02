const { RefreshGuard } = require(process.argv[2]);
const lock = new RefreshGuard(process.argv[3]);
// The holder owns its guard as the plugin's authorization does: an unreferenced guard is
// collected, and closing its database releases the lock.
globalThis.refreshLockHolder = lock;
process.on('disconnect', () => process.exit(0));
void lock.run(async () => {
  // Reported once the operation is suspended and a collection has run.
  setTimeout(() => {
    global.gc();
    process.send('locked');
  }, 0);
  await new Promise(() => {});
});
