import { parentPort, workerData } from 'node:worker_threads';
import { SQLiteRepository } from '../../src/data/sqlite-repository.js';
import { BookingService } from '../../src/services/booking-service.js';

const repository = new SQLiteRepository({
  dbPath: workerData.dbPath,
  initialize: false,
  busyTimeoutMs: 20000,
});
const bookingService = new BookingService(repository);

parentPort.postMessage({ type: 'ready' });
parentPort.once('message', async () => {
  try {
    const booking = await bookingService.create(workerData.eventId, {
      tierId: workerData.tierId,
      quantity: 1,
    }, { id: workerData.attendeeId, role: 'attendee' });
    parentPort.postMessage({ type: 'result', outcome: 'booked', reference: booking.reference });
  } catch (error) {
    parentPort.postMessage({
      type: 'result',
      outcome: 'rejected',
      code: error.code ?? 'UNEXPECTED',
    });
  } finally {
    repository.close();
  }
});
