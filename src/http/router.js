//export createRouter
export function createRouter() {
    const routes = [];

    function add(method, path, handler) {
        const keys = [];

        //convert paths such as api/bookings/:id into a pattern
        const pattern = path
            .split("/")
            .map((part) => {
                if (part.startsWith(":")) {
                    keys.push(part.slice(1));
                    return "([^/]+)";
                }

                return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            })
            .join("/");

        routes.push({ 
            method: method.toUpperCase(),
            path,
            keys,
            handler,
            regex: new RegExp(`^${pattern}$`)
        });
    }

    //get path
    function get(path, handler) {
        add("GET", path, handler);
    }

    function post(path, handler) {
        add("POST", path, handler);
    }

    function put(path, handler) {
        add("PUT", path, handler);
    }

    function deleteRoute(path, handler) {
        add("DELETE", path, handler);
    }

    function match(method, pathname) {
        for (const route of routes) {
            if (route.method !== method.toUpperCase()) {
                continue;
            }

            const result = pathname.match(route.regex);
            if (!result) {

                continue;
            }
                
            const params = {};

            route.keys.forEach((key, index) => {
                params[key] = result[index + 1];
            });

            return { handler: route.handler, params };
        }

        return null;

    }
    
    //return router methods
    return {
        get,
        post,
        put,
        delete: deleteRoute,
        match
    };

}
