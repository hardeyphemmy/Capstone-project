import test from "node:test";
import assert from "node:assert/strict";

import { server } from "../src/http/app.js";

//test health to return ok
test("GET /health returns status ok", async () => {
    await new Promise((resolve) => {
        server.listen(0, resolve);
    });

    const port = server.address().port;

    try {
        const response = await fetch(
            `http://localhost:${port}/health`
        );

        const data = await response.json();

        assert.equal(response.status, 200);
        assert.deepEqual(data, { status: "ok" });
    
    } finally {
        await new Promise((resolve, reject) => {
            server.close((error) => {
                if (error) reject(error);
                else resolve();
            });
        });
        
    }

});