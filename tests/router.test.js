import test from "node:test";
import assert from "node:assert/strict";

import { createRouter } from "../src/http/router.js";

//test router and get route
test("router matches GET route", () => {
    const router = createRouter();

    const handler = () => {};
    router.get("/health", handler);

    const result = router.match("GET", "/health");
    assert.ok(result);
    assert.equal(result.handler, handler);
    assert.deepEqual(result.params, {});
}

);

//router extracts parameter
test("router extracts dynamic route parameters", () => {
    const router = createRouter();

    const handler = () => {};
    router.get("/api/bookings/:id", handler);

    const result = router.match("GET", "/api/bookings/123");
    assert.ok(result);
    assert.equal(result.handler, handler);
    assert.deepEqual(result.params, { id: "123" });
});

//router does not match wrong method
test("router does not match wrong HTTP method", () => {
    const router = createRouter();

    router.get("/health", () => {});

    const result = router.match("POST", "/health");
    assert.equal(result, null);
});

//router returns null for wrong path
test("router returns null for an unknown path", () => {
    const router = createRouter();

    const result = router.match("GET", "/unknown");
    assert.equal(result, null);
});

