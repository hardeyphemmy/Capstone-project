import { sendJson, sendJsonError } from '../http/responses.js';

export function createBookingRoutes({ bookingService }) {
  return async function handleBookingRoutes(req, res, pathname) {
    const segments = pathname.split('/').filter(Boolean);
    if (segments[0] !== 'api' || segments[1] !== 'bookings') {
      return false;
    }

    const head = req.method === 'HEAD';
    if (segments.length === 3) {
      if (req.method !== 'DELETE') {
        sendJsonError(
          res,
          405,
          'METHOD_NOT_ALLOWED',
          'Method not allowed.',
          { Allow: 'DELETE' },
          { head },
        );
        return true;
      }
      const booking = await bookingService.cancel(segments[2]);
      sendJson(res, 200, { data: booking });
      return true;
    }

    if (segments.length !== 4) return false;
    if (segments[3] === 'pay') {
      if (req.method !== 'POST') {
        sendJsonError(
          res,
          405,
          'METHOD_NOT_ALLOWED',
          'Method not allowed.',
          { Allow: 'POST' },
          { head },
        );
        return true;
      }
      const booking = await bookingService.pay(segments[2]);
      sendJson(res, 200, { data: booking });
      return true;
    }

    return false;
  };
}
