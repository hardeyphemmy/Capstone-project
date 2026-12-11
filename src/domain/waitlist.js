// A linked-list node stores a value and a link to the next node.
class Node {
    constructor(value) {
        this.value = value;
        this.next = null;
    }
}

// A first-in, first-out queue backed by linked-list nodes.
class Queue {
    // Keep the queue's endpoints and item count private.
    #front;
    #rear;
    #size;

    constructor() {
        this.#front = null;
        this.#rear = null;
        this.#size = 0;
    }

    // Add an item to the rear of the queue.
    enqueue(value) {
        const newNode = new Node(value);

        // If empty, the new node is both the front and rear.
        if (this.#rear === null) {
            this.#front = newNode;
            this.#rear = newNode;
        } else {
            // Otherwise, link the current rear to the new node.
            this.#rear.next = newNode;
            this.#rear = newNode;
        }

        this.#size++;
    }

    // Remove and return the front item, or null if the queue is empty.
    dequeue() {
        if (this.#front === null) {
            return null;
        }

        const removedNode = this.#front;
        this.#front = this.#front.next;

        // If the last item was removed, clear the rear as well.
        if (this.#front === null) {
            this.#rear = null;
        }

        this.#size--;

        return removedNode.value;
    }

    // Return the front item without removing it, or null if empty.
    peek() {
        if (this.#front === null) {
            return null;
        }

        return this.#front.value;
    }

    // Return the number of items currently in the queue.
    size() {
        return this.#size;
    }

    // Return true when the queue contains no items.
    isEmpty() {
        return this.#size === 0;
    }
}

// Export the Queue class for use in other modules.
export default Queue;