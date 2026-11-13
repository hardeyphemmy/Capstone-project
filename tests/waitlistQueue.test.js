// Load Node.js's built-in test runner and assertion tools.
import test from "node:test";
import assert from "node:assert/strict";

// Import the Queue class from the parent folder.
import Queue from "../src/domain/waitlist.js";

// Check that enqueue adds items and updates the queue size.
test("enqueue adds items to the queue", () => {
    const queue = new Queue();

    queue.enqueue("David");
    queue.enqueue("Blessing");

    assert.strictEqual(queue.size(), 2);
});

// Check that dequeue removes items in first-in, first-out order.
test("dequeue follows FIFO order", () => {
    const queue = new Queue();

    queue.enqueue("David");
    queue.enqueue("Blessing");
    queue.enqueue("John");

    assert.strictEqual(queue.dequeue(), "David");
    assert.strictEqual(queue.dequeue(), "Blessing");
});

// Check that peek returns the front item without removing it.
test("peek returns the first item without removing it", () => {
    const queue = new Queue();

    queue.enqueue("David");

    assert.strictEqual(queue.peek(), "David");
    assert.strictEqual(queue.size(), 1);
});

// Check that dequeue returns null when there are no items.
test("dequeue returns null when queue is empty", () => {
    const queue = new Queue();

    assert.strictEqual(queue.dequeue(), null);
});

// Check that removing the last item resets the queue to empty.
test("queue becomes empty after removing all items", () => {
    const queue = new Queue();

    queue.enqueue("David");
    queue.dequeue();

    assert.strictEqual(queue.isEmpty(), true);
    assert.strictEqual(queue.size(), 0);
});