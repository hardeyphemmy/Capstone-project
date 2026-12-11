import {
    createBooking,
    payBooking,
    cancelBooking
} from "../services/bookingService.js";

export function registerBookingRoutes(router, repository) {
    //post/api/bookings
    router.post("/api/bookings", async (req, res) => {
        const userId = req.headers["x-user-id"];
        if (!userId) {
            res.writeHead(400, {
                "Content-Type": "application/json"
            });
            res.end(JSON.stringify({ error: "User ID is required" }));
            return;
        }
        const booking = await createBooking(repository, {
            ...req.body,
            userId
        });

        res.writeHead(201, {
        "Content-Type": "application/json"
        });
        res.end(JSON.stringify({ data: booking }));
    });
    

    //post/api/bookings/:reference/pay
    router.post("/api/bookings/:reference/pay", async (req, res, params) => {
        const userId = req.headers["x-user-id"];
        if (!userId) {
            res.writeHead(400, {
                "Content-Type": "application/json"
            });
            res.end(JSON.stringify({ error: "User ID is required" }));
            return;
        }
        const booking = await payBooking(
            repository,
            params.reference,
            userId,
            req.body
        );
        res.writeHead(200, {
            "Content-Type": "application/json"
        });
        res.end(JSON.stringify({ data: booking }));
    });
    //post/api/bookings/:reference/cancel
    router.post("/api/bookings/:reference/cancel", async (req, res, params) => {
        const userId = req.headers["x-user-id"];
        const booking = await cancelBooking(
            repository,
            params.reference,
            userId
        );
        res.writeHead(200, {
            "Content-Type": "application/json"
        });
        res.end(JSON.stringify({ data: booking }));
    });

}