import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/server/app.js';
import { createApiRouter } from '../src/http/router.js';
import { SQLiteRepository } from '../src/data/sqlite-repository.js';
import { BookingService } from '../src/services/booking-service.js';
import { WaitlistService } from '../src/services/waitlist-service.js';

const PORT = Number(process.env.PORT) || 3000;
const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const dbPath = process.env.TICKETING_DB_PATH
  || resolve(projectRoot, 'data', 'event-ticketing.sqlite');
const repository = new SQLiteRepository({ dbPath });
const clock = { now: () => Date.now() };
const bookingExpiry = new BookingService(repository, { clock });
const waitlistService = new WaitlistService(repository, { clock });
const apiRouter = createApiRouter({ repository, clock, waitlistService });
const server = createServer(createApp({ apiRouter }));
let scheduledWorkRunning = false;
const expiryTimer = setInterval(() => {
  if (scheduledWorkRunning) return;
  scheduledWorkRunning = true;
  Promise.all([
    bookingExpiry.expireDueBookings(),
    waitlistService.processExpiredOffers(),
  ]).catch((error) => {
    console.error('Scheduled booking and waitlist expiry processing failed:', error);
  }).finally(() => {
    scheduledWorkRunning = false;
  });
}, 1000);
expiryTimer.unref();

server.listen(PORT, () => {
  console.log(`Dev server running at http://localhost:${PORT} (SQLite: ${dbPath})`);
});

function shutdown() {
  clearInterval(expiryTimer);
  server.close((error) => {
    repository.close();
    if (error) {
      console.error('Failed to close the HTTP server:', error);
      process.exitCode = 1;
    }
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
