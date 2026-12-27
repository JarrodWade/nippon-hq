// Polls can join an in-flight read. A user edit needs one *subsequent*
// authoritative read, even if several saves finish during the same request.
export function createTripSync(load: (force: boolean, signal: AbortSignal) => Promise<void>) {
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
          // A mobile connection can disappear without rejecting fetch. Bound
          // each read separately so queued edits still get a fresh attempt.
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 20_000);
          try {
            await load(force, controller.signal);
          } finally {
            clearTimeout(timeout);
          }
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
