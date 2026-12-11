import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InMemoryRepository } from '../src/data/in-memory-repository.js';
import { addTicketTier, createEvent, publishEvent } from '../src/domain/event.js';
import { createTicketTier } from '../src/domain/ticket-tier.js';

function createRepositoryWithNestedEvent() {
  const repository = new InMemoryRepository();
  const event = createEvent({
    title: 'Rollback Identity',
    city: 'Lagos',
    venue: 'Test Hall',
    date: '2027-02-01T12:00:00.000Z',
  });
  const firstTier = createTicketTier({ name: 'First', priceKobo: 100, capacity: 2 });
  const secondTier = createTicketTier({ name: 'Second', priceKobo: 200, capacity: 2 });
  addTicketTier(event, firstTier);
  addTicketTier(event, secondTier);
  publishEvent(event);
  const firstPart = { name: 'opening', order: 1 };
  const secondPart = { name: 'closing', order: 2 };
  event.metadata = { plan: { parts: [firstPart, secondPart] } };
  repository.addEvent(event);
  return { repository, event, firstTier, secondTier, firstPart, secondPart };
}

test('in-memory rollback restores original array order and nested object identities', () => {
  const { repository, event, firstTier, secondTier, firstPart, secondPart } = (
    createRepositoryWithNestedEvent()
  );
  const originalTiers = event.tiers;
  const originalMetadata = event.metadata;
  const originalPlan = event.metadata.plan;
  const originalParts = event.metadata.plan.parts;
  const insertedTier = createTicketTier({ name: 'Inserted', priceKobo: 300, capacity: 1 });

  assert.throws(() => repository.transaction(() => {
    event.tiers.reverse();
    event.tiers.splice(0, 1);
    event.tiers.push(insertedTier);
    event.metadata.plan.parts.reverse();
    event.metadata.plan.parts.push({ name: 'temporary', order: 3 });
    event.metadata = { replaced: true };
    event.tiers = [insertedTier];
    throw new Error('rollback');
  }), /rollback/);

  assert.equal(repository.getEvent(event.id), event);
  assert.equal(event.tiers, originalTiers);
  assert.deepEqual(event.tiers, [firstTier, secondTier]);
  assert.equal(event.tiers[0], firstTier);
  assert.equal(event.tiers[1], secondTier);
  assert.equal(event.metadata, originalMetadata);
  assert.equal(event.metadata.plan, originalPlan);
  assert.equal(event.metadata.plan.parts, originalParts);
  assert.equal(event.metadata.plan.parts[0], firstPart);
  assert.equal(event.metadata.plan.parts[1], secondPart);
  assert.deepEqual(event.metadata.plan.parts.map(({ name }) => name), ['opening', 'closing']);
});

test('nested in-memory rollback behaves like savepoints and successful transactions commit', () => {
  const { repository, event, firstTier, secondTier } = createRepositoryWithNestedEvent();

  repository.transaction(() => {
    event.title = 'outer start';
    assert.throws(() => repository.transaction(() => {
      event.tiers.reverse();
      event.title = 'inner failed';
      throw new Error('inner rollback');
    }), /inner rollback/);

    assert.equal(event.title, 'outer start');
    assert.equal(event.tiers[0], firstTier);
    assert.equal(event.tiers[1], secondTier);
    event.title = 'outer committed';
  });
  assert.equal(repository.getEvent(event.id).title, 'outer committed');

  assert.throws(() => repository.transaction(() => {
    repository.transaction(() => {
      event.tiers.reverse();
      event.title = 'inner committed';
    });
    throw new Error('outer rollback');
  }), /outer rollback/);

  assert.equal(repository.getEvent(event.id), event);
  assert.equal(event.title, 'outer committed');
  assert.equal(event.tiers[0], firstTier);
  assert.equal(event.tiers[1], secondTier);

  repository.transaction(() => {
    event.tiers[0].sold = 1;
  });
  assert.equal(event.tiers[0].sold, 1);
});
