import { addTicketTier, createEvent, publishEvent } from '../domain/event.js';
import { createTicketTier } from '../domain/ticket-tier.js';
import { searchEvents, sortEvents } from '../domain/event-search.js';
import { DomainError } from '../domain/errors.js';

export class EventService {
  constructor(repository) {
    this.repository = repository;
  }

  async create(payload) {
    const event = createEvent(payload);
    return this.repository.addEvent(event);
  }

  async addTier(eventId, payload) {
    const event = this.repository.getEvent(eventId);
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found.');

    const tier = createTicketTier(payload);
    addTicketTier(event, tier);
    this.repository.saveEvent(event);
    return tier;
  }

  async publish(eventId) {
    const event = this.repository.getEvent(eventId);
    if (!event) throw new DomainError('NOT_FOUND', 'Event not found.');

    publishEvent(event);
    return this.repository.saveEvent(event);
  }

  async search(criteria, sortKey = 'date') {
    const events = searchEvents(this.repository.listEvents(), criteria);
    return sortEvents(events, sortKey);
  }
}
