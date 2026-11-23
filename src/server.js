import { server } from "./http/app.js";
import { PORT } from "./config.js";

//start the HTTP server
server.listen(PORT, () => {
    console.log("Event Booking API running at http://localhost:$(PORT)`");

});

//Handle server start up error
server.on("error", (error) => {
    console.error("Server failed to start:", error.message);
    process.exitCode = 1;
    
});