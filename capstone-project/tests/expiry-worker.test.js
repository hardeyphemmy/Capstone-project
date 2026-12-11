import assert from "node:assert/strict";
import { test } from "node:test";
import { startExpiryWorker } from "../src/services/expiry-worker.js";

function createScheduler() {
  let callback;
  let cancelled = false;
  let unrefCalled = false;

  return {
    schedule(fn, intervalMs) {
      callback = fn;
      return {
        unref() {
          unrefCalled = true;
        },
      };
    },
    cancel() {
      cancelled = true;
    },
    tick() {
      callback();
    },
    get cancelled() {
      return cancelled;
    },
    get unrefCalled() {
      return unrefCalled;
    },
  };
}

function deferred() {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

test("expiry worker prevents overlapping runs", async () => {
  const scheduler = createScheduler();
  const bookingRun = deferred();
  let bookingCalls = 0;
  let waitlistCalls = 0;

  const stop = startExpiryWorker({
    bookingService: {
      expireDueBookings() {
        bookingCalls++;
        return bookingRun.promise;
      },
    },
    waitlistService: {
      processExpiredOffers() {
        waitlistCalls++;
      },
    },
    schedule: (callback, interval) => {
      assert.equal(interval, 1000);
      return scheduler.schedule(callback, interval);
    },
    cancel: () => scheduler.cancel(),
  });

  scheduler.tick();
  scheduler.tick();

  await Promise.resolve();
  await Promise.resolve();

  assert.equal(bookingCalls, 1);
  assert.equal(waitlistCalls, 1);

  bookingRun.resolve();
  await stop();

  assert.equal(scheduler.cancelled, true);
  assert.equal(scheduler.unrefCalled, true);
});

test("stopping the worker waits for an active run", async () => {
  const scheduler = createScheduler();
  const bookingRun = deferred();
  let completed = false;

  const stop = startExpiryWorker({
    bookingService: {
      expireDueBookings: () => bookingRun.promise,
    },
    waitlistService: {
      processExpiredOffers: async () => {},
    },
    schedule: (callback, interval) => scheduler.schedule(callback, interval),
    cancel: () => scheduler.cancel(),
  });

  scheduler.tick();

  const stopping = stop().then(() => {
    completed = true;
  });

  await Promise.resolve();
  assert.equal(completed, false);
  assert.equal(scheduler.cancelled, true);

  bookingRun.resolve();
  await stopping;

  assert.equal(completed, true);
});

test("a failure in one expiry task does not prevent the other task", async () => {
  const scheduler = createScheduler();
  const errors = [];
  let waitlistCalls = 0;

  const stop = startExpiryWorker({
    bookingService: {
      expireDueBookings: async () => {
        throw new Error("Booking expiry failed");
      },
    },
    waitlistService: {
      processExpiredOffers: async () => {
        waitlistCalls++;
      },
    },
    logger: {
      error: (...args) => errors.push(args),
    },
    schedule: (callback, interval) => scheduler.schedule(callback, interval),
    cancel: () => scheduler.cancel(),
  });

  scheduler.tick();
  await stop();

  assert.equal(waitlistCalls, 1);
  assert.equal(errors.length, 1);
  assert.match(errors[0][0], /booking expiry processing failed/i);
});
