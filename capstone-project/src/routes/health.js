import { sendJson } from '../http/responses.js';
import { getHealthStatus } from '../services/health-service.js';

export function handleHealth(_req, res) {
  sendJson(res, 200, getHealthStatus());
}
