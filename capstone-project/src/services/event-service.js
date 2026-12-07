import { addTicketTier, createEvent, publishEvent } from '../domain/event.js';
import { createTicketTier } from '../domain/ticket-tier.js';
import { searchEvents, sortEvents } from '../domain/event-search.js';
import { DomainError } from '../domain/errors.js';
import { requireOwnership, requireRole } from './authorization.js';

export class EventService {
  constructor(repository) {
    this.repository = repository;
  }

  async create(payload, user) {
    const organizer = requireRole(user, 'organizer');
    const event = createEvent(payload);
    event.ownerId = organizer.id;
    return this.repository.addEvent(event);
  }

  async addTier(eventId, payload, user) {
    const organizer = requireRole(user, 'organizer');
    const event = this.repository.getEvent(eventId);
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found.');
    requireOwnership(organizer, event.ownerId);

    const tier = createTicketTier(payload);
    addTicketTier(event, tier);
    this.repository.saveEvent(event);
    return tier;
  }

  async publish(eventId, user) {
    const organizer = requireRole(user, 'organizer');
    const event = this.repository.getEvent(eventId);
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found.');
    requireOwnership(organizer, event.ownerId);

    publishEvent(event);
    return this.repository.saveEvent(event);
  }

  async search(criteria, sortKey = 'date') {
    const events = searchEvents(this.repository.listEvents(), criteria);
    return sortEvents(events, sortKey);
  }
}
