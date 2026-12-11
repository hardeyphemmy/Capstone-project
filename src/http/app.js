import http from "node:http";
import { createRouter } from "./router.js";
import { serveStaticFile } from "./staticFiles.js";
import { registerEventRoutes } from "./eventRoutes.js";
import { createMemoryRepository } from "../repositories/memory.js";
import { registerBookingRoutes } from "./bookingRoutes.js";


//create a router instance
const router = createRouter();
//register routes for events
const repository = createMemoryRepository();
//register event routes
registerEventRoutes(router, repository);
//register booking routes
registerBookingRoutes(router, repository);

//Health endpoint
router.get("/health", (req, res) => {
    res.writeHead(200, { 
        "Content-Type": "application/json"
    });

    res.end(JSON.stringify({ status: "ok" }));

});

//Error response
function sendError(res, statusCode, code, message) {
    res.writeHead(statusCode, {
        "Content-Type": "application/json"
    });
    res.end(JSON.stringify({ 
        error: {
            code, message 
        }
    }));

}
//map application error codes to HTTP status codes
    function getHttpStatus(code) {
        const statusCodes = {
            INVALID_JSON: 400,
            VALIDATION: 400,
            NOT_FOUND: 404,
            FORBIDDEN:403,
            SOLD_OUT: 409,
            INVALID_TRANSITION: 409,
            PAYMENT_DECLINED: 402
    };
    return statusCodes[code] || 500;
}

//create a JSON parser
async function parseJSON(req) {
    const body = await readBody(req);

    if (!body) {
        return{};
    }

    try {
        return JSON.parse(body);
    } catch {
        const error = new Error("Request body contains invalid JSON");
        error.code = "INVALID_JSON";
        throw error;
    }
}


// collect data
async function readBody(req) {
    let body = "";

    for await (const chunk of req) {
        body += chunk;
    }

    return body;

}

//create http server
const server = http.createServer(async(req, res) => {
    try {
        const url = new URL(req.url, `http://${req.headers.host || "localhost"}`

        );


        //find matching route
        const result = router.match(req.method, url.pathname);

        //serve static files only for paths outside the API
        if (!result && req.method === "GET" && !url.pathname.startsWith("/api/")) {
                const served = await serveStaticFile(url.pathname, res);

                if (served) {
                    return;
                }
            }
        //parse the request body first
        const body = await parseJSON(req);
        req.body = body;

        //return 404 if no routes matches
        if(!result) {

            sendError(res, 404, "NOT_FOUND", "Route not found");
            return;
        }

        //Execute matching route

        await result.handler(req, res, result.params);
    }


    catch (error) {
        const statusCode = getHttpStatus(error.code);

        console.error("server error", error);

        if(res.headersSent) {
            res.destroy();
            return;
        }

        if (statusCode === 500) {
            sendError(
                res,
                500,
                "INTERNAL_SERVER_ERROR",
                "An unexpected error occurred"
            );
            return;

        }

        sendError(res,
            statusCode,
            error.code || "INTERNAL_SERVER_ERROR",
            error.message || "An unexpected error occurred"
        );

    }
});

export { router, server };