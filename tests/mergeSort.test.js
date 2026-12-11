// Load Node.js's built-in test runner and assertion tools.
import test from "node:test";
import assert from "node:assert/strict";

// Load mergeSort from the parent folder.
import mergeSort from "../src/domain/mergeSort.js";

// Check that mergeSort orders numbers from smallest to largest.
test("sort numbers in ascending order", () => {
    const numbers = [8, 3, 5, 1, 9];

    const result = mergeSort(numbers, (a, b) => a - b);

    assert.deepStrictEqual(result, [1, 3, 5, 8, 9]);
});

// An empty array should remain empty after sorting.
test("handle an empty array", () => {
    assert.deepStrictEqual(
        mergeSort([], (a, b) => a - b),
        []
    );
});

// An array with one element is already sorted.
test("handle an array with one element", () => {
    assert.deepStrictEqual(
        mergeSort([5], (a, b) => a - b),
        [5]
    );
});