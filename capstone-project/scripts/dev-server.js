import { createServer } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createApp } from "../src/server/app.js";
import { createApiRouter } from "../src/http/router.js";
import { SQLiteRepository } from "../src/data/sqlite-repository.js";
import { BookingService } from "../src/services/booking-service.js";
import { WaitlistService } from "../src/services/waitlist-service.js";
import { startExpiryWorker } from "../src/services/expiry-worker.js";

const PORT = Number(process.env.PORT) || 3000;
const projectRoot = fileURLToPath(new URL("../", import.meta.url));

const dbPath =
  process.env.TICKETING_DB_PATH ||
  resolve(projectRoot, "data", "event-ticketing.sqlite");

const repository = new SQLiteRepository({ dbPath });
const clock = { now: () => Date.now() };

const bookingExpiry = new BookingService(repository, { clock });
const waitlistService = new WaitlistService(repository, { clock });

const apiRouter = createApiRouter({
  repository,
  clock,
  waitlistService,
});

const server = createServer(createApp({ apiRouter }));

const stopExpiryWorker = startExpiryWorker({
  bookingService: bookingExpiry,
  waitlistService,
});

server.listen(PORT, () => {
  console.log(
    `Dev server running at http://localhost:${PORT} (SQLite: ${dbPath})`,
  );
});

let shuttingDown = false;

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;

  // Stop future expiry runs immediately and wait for any active run.
  const workerStopped = stopExpiryWorker();

  // Stop accepting new connections and wait for active requests.
  server.close(async (error) => {
    try {
      await workerStopped;
    } catch (workerError) {
      console.error("Failed to stop expiry worker:", workerError);
      process.exitCode = 1;
    } finally {
      repository.close();
    }

    if (error) {
      console.error("Failed to close the HTTP server:", error);
      process.exitCode = 1;
    }
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
