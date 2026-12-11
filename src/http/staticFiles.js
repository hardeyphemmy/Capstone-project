import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentFile = fileURLToPath(import.meta.url);
const currentDirectory = path.dirname(currentFile);

const publicDirectory = path.resolve(
    currentDirectory,
    "../../public"
);

const mimeTypes = {
    ".html": "text/html",
    ".css": "text/css",
    ".js": "text/javascript",
    ".json": "application/json",
    ".png": "image/png",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml"
};

export async function serveStaticFile(pathname, res) {
    try {
        const requestedPath = decodeURIComponent(pathname);

        const filePath = path.resolve(
            publicDirectory,
            `.${requestedPath === "/" ? "/index.html" : requestedPath}`
        );

        if (
            filePath !== publicDirectory && !filePath.startsWith(publicDirectory + path.sep)
        ) {
            return false;

        }
        const content = await readFile(filePath);
        const extension = path.extname(filePath);
        const contentType = mimeTypes[extension] || "application/octet-stream";

        res.writeHead(200, {
            "Content-Type": contentType
        });

        res.end(content);

        return true;

    } catch (error) {
        if (error.code === "ENOENT" || error.code === "EISDIR") {
            return false;
        }
        throw error;
    }
    
}