// Load Node.js's built-in test runner and assertion tools.
import test from "node:test";
import assert from "node:assert";

// Import the ID and booking reference generators from the parent folder.
import{ newId, newReference } from "../src/domain/ids.js";

// Check that separate calls generate different IDs.
test("newId generates unique IDs", () => {
    const id1 = newId();
    const id2 = newId();

    assert.notStrictEqual(id1, id2);
});

// Check that booking references contain exactly eight characters.
test("newReference generates an 8-character reference", () => {
    const reference = newReference();

    assert.strictEqual(reference.length, 8);
});

// Check that references use the configured readable character set.
test("newReference uses readable characters", () => {
    const reference = newReference();

    assert.match(reference, /^[A-HJ-NP-Z2-9]{8}$/);
});