import { parentPort, workerData } from 'node:worker_threads';
import { SQLiteRepository } from '../../src/data/sqlite-repository.js';
import { WaitlistService } from '../../src/services/waitlist-service.js';

const repository = new SQLiteRepository({ dbPath: workerData.dbPath });
try {
  const service = new WaitlistService(repository, {
    clock: { now: () => workerData.now },
    referenceGenerator: () => workerData.reference,
  });
  const booking = await service.accept(workerData.offerId, workerData.user);
  parentPort.postMessage({ status: 'accepted', reference: booking.reference });
} catch (error) {
  parentPort.postMessage({ status: 'rejected', code: error.code, message: error.message });
} finally {
  repository.close();
}
