import { sendJson } from '../http/responses.js';
import { getHealthStatus } from '../services/health-service.js';

export function handleHealth(req, res) {
  sendJson(res, 200, getHealthStatus(), {}, { head: req.method === 'HEAD' });
}
