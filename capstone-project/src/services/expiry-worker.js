export function startExpiryWorker({
  bookingService,
  waitlistService,
  intervalMs = 1000,
  logger = console,
  schedule = setInterval,
  cancel = clearInterval,
}) {
  let currentRun = null;
  let stopped = false;

  const timer = schedule(() => {
    if (stopped || currentRun) return;

    currentRun = Promise.allSettled([
      Promise.resolve().then(() => bookingService.expireDueBookings()),
      Promise.resolve().then(() => waitlistService.processExpiredOffers()),
    ])
      .then((results) => {
        const tasks = ["booking expiry", "waitlist expiry"];

        results.forEach((result, index) => {
          if (result.status === "rejected") {
            logger.error(
              `Scheduled ${tasks[index]} processing failed:`,
              result.reason,
            );
          }
        });
      })
      .finally(() => {
        currentRun = null;
      });
  }, intervalMs);

  timer.unref?.();

  return async function stop() {
    if (!stopped) {
      stopped = true;
      cancel(timer);
    }

    await currentRun;
  };
}
