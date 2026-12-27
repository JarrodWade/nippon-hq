// Polls can join an in-flight read. A user edit needs one *subsequent*
// authoritative read, even if several saves finish during the same request.
export function createTripSync(load: (force: boolean) => Promise<void>) {
  let running: Promise<void> | undefined;
  let again = false;
  function request(force: boolean): Promise<void> {
    if (running) {
      if (force) again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await load(force);
          force = true;
        } while (again);
      } finally {
        running = undefined;
      }
    })();
    return running;
  }
  return { poll: () => request(false), refresh: () => request(true) };
}
