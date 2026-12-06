import {
    createEvent, addTicketTier,
    publishEvent, searchAndSortEvents
} from "../services/eventService.js";

export function registerEventRoutes(router, repository) {

    //post/api/events
    router.post("/api/events", async (req, res) => {
        const event = await createEvent(repository, req.body);

        res.writeHead(201, {
            "Content-Type": "application/json"
        });
        res.end(JSON.stringify({ data: event}));

    });
    //post/api/events/:id/tier
    router.post("/api/events/:id/tiers", async (req, res, params) => {
        const tier = await addTicketTier(
            repository,
            params.id,
            req.body
        );
        res.writeHead(201, {
            "Content-Type": "application/json"
        });
        res.end(JSON.stringify({ data: tier }));
    });
    //post/api/events/:id/publish
    router.post("/api/events/:id/publish", async (req, res, params) => {
        const event = await publishEvent(repository, params.id);
        res.writeHead(200, {
            "Content-Type": "application/json"
        });
        res.end(JSON.stringify({ data: event }));
    });
    //get/api/events
    router.get("/api/events", async (req, res) => {
        const events = await searchAndSortEvents(
            repository,
            Object.fromEntries(new URL(req.url, "http://localhost").searchParams)
        );
        res.writeHead(200, {
            "Content-Type": "application/json"
        });
        res.end(JSON.stringify({ data: events }));
    });
    //get/api/events/:id
    router.get("/api/events/:id", async (req, res, params) => {
        const event = await repository.findEventById(params.id);
        res.writeHead(200, {
            "Content-Type": "application/json"
        });
        res.end(JSON.stringify({ data: event }));
    });

}