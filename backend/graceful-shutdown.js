"use strict";

function installShutdownRequestGate(app) {
    app.locals.shuttingDown = false;
    app.use((request, response, next) => {
        if (app.locals.shuttingDown) return response.status(503).json({ error: "Server is shutting down. Please retry shortly." });
        next();
    });
}

function installGracefulShutdown({ server, app, workers, fingerprintWorker, database,
    processRef = process, graceMs = 25000 }) {
    if (!server || !app || !Array.isArray(workers) || !fingerprintWorker || !database) {
        throw new TypeError("Server, app, workers, fingerprint worker, and database are required.");
    }
    if (!Number.isSafeInteger(graceMs) || graceMs < 1000 || graceMs > 120000) {
        throw new RangeError("Shutdown grace period must be between 1000 and 120000 ms.");
    }
    let shutdownPromise;
    let timer;

    const shutdown = (signal = "shutdown") => {
        if (shutdownPromise) return shutdownPromise;
        app.locals.shuttingDown = true;
        console.info("Graceful shutdown started", { signal });

        shutdownPromise = new Promise(resolve => {
            let serverClosed = !server.listening;
            const closeServer = new Promise(done => {
                if (!server.listening) return done();
                server.close(() => { serverClosed = true; done(); });
                server.closeIdleConnections?.();
            });
            const workerStops = workers.map(worker => Promise.resolve(worker.stop?.()));
            fingerprintWorker.stopAcceptingJobs();
            const fingerprintDrain = fingerprintWorker.waitForIdle(graceMs);
            timer = setTimeout(() => {
                console.error("Graceful shutdown deadline reached; forcing process exit.");
                server.closeAllConnections?.();
                processRef.exit(1);
                resolve(false);
            }, graceMs);
            Promise.allSettled([closeServer, ...workerStops, fingerprintDrain]).then(results => {
                const drained = serverClosed && results.every(result => result.status === "fulfilled" && result.value !== false);
                if (!drained) return;
                clearTimeout(timer);
                timer = null;
                database.close();
                console.info("Graceful shutdown complete.");
                resolve(true);
            }).catch(error => {
                console.error("Graceful shutdown coordination failed.", { errorType: String(error?.name || "Error") });
            });
        });
        return shutdownPromise;
    };

    const onSigterm = () => { void shutdown("SIGTERM"); };
    const onSigint = () => { void shutdown("SIGINT"); };
    processRef.on("SIGTERM", onSigterm);
    processRef.on("SIGINT", onSigint);
    return { shutdown, dispose() {
        clearTimeout(timer);
        processRef.off("SIGTERM", onSigterm);
        processRef.off("SIGINT", onSigint);
    } };
}

module.exports = { installGracefulShutdown, installShutdownRequestGate };
