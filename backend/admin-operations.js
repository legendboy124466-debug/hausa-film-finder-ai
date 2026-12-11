const fs = require("node:fs");
const crypto = require("node:crypto");
const path = require("node:path");
const { verifyDatabase, verifyManifestFiles } = require("../scripts/backup");
const { readAiAdminSettings } = require("./ai-admin");

const projectRoot = path.resolve(__dirname, "..");

function isWithin(parent, child) {
    const relative = path.relative(parent, child);
    return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}

function configuredBackupRoot() {
    const configured = process.env.CINEORA_BACKUP_DIR;
    if (!configured) return { configured: false, root: null };
    try {
        const root = fs.realpathSync(path.resolve(configured));
        const project = fs.realpathSync(projectRoot);
        if (!fs.statSync(root).isDirectory() || isWithin(project, root)) return { configured: false, root: null };
        return { configured: true, root };
    } catch {
        return { configured: false, root: null };
    }
}

function listBackupFolders(root) {
    return fs.readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && /^hausa-film-finder-[0-9TZ]+$/.test(entry.name))
        .map((entry) => ({ name: entry.name, directory: path.join(root, entry.name) }))
        .sort((a, b) => b.name.localeCompare(a.name));
}

function createAdminOperationsRoutes(app, { database, sameOrigin, requireAdmin, checkMediaTools }) {
    let backupVerificationInProgress = false;
    app.get("/api/admin/operations", requireAdmin, async (request, response) => {
        const aiSettings = readAiAdminSettings(database);
        const backupRoot = configuredBackupRoot();
        let latestBackup = null;
        if (backupRoot.configured) {
            try {
                const latest = listBackupFolders(backupRoot.root)[0];
                if (latest) {
                    const manifestPath = path.join(latest.directory, "manifest.json");
                    const info = fs.lstatSync(manifestPath);
                    if (info.isSymbolicLink() || !info.isFile()) throw new Error("invalid-manifest");
                    const manifestBytes = fs.readFileSync(manifestPath);
                    const manifest = JSON.parse(manifestBytes.toString("utf8"));
                    const verification = database.prepare(`
                        SELECT manifest_sha256 AS manifestHash, file_count AS fileCount, verified_at AS verifiedAt
                        FROM admin_backup_verifications WHERE backup_name = ?
                    `).get(latest.name);
                    const currentManifestHash = crypto.createHash("sha256").update(manifestBytes).digest("hex");
                    latestBackup = {
                        name: latest.name,
                        createdAt: typeof manifest.created_at === "string" ? manifest.created_at : null,
                        verified: verification?.manifestHash === currentManifestHash,
                        verifiedAt: verification?.manifestHash === currentManifestHash ? verification.verifiedAt : null,
                        fileCount: verification?.manifestHash === currentManifestHash ? verification.fileCount : null
                    };
                }
            } catch {
                latestBackup = { name: null, createdAt: null, verified: false, status: "manifest-unavailable" };
            }
        }
        let databaseHealth = "attention";
        try {
            databaseHealth = database.prepare("PRAGMA quick_check").get()?.quick_check === "ok" ? "healthy" : "attention";
        } catch {}
        let mediaTools = [];
        try { mediaTools = await checkMediaTools(); } catch {}
        const jobs = database.prepare(`
            SELECT status, COUNT(*) AS count FROM processing_jobs GROUP BY status
        `).all().reduce((output, row) => ({ ...output, [row.status]: row.count }), {});
        response.set("Cache-Control", "no-store").json({
            generatedAt: new Date().toISOString(),
            maintenance: {
                database: databaseHealth,
                activeMediaJobs: Number(jobs.queued || 0) + Number(jobs.running || 0) + Number(jobs.processing || 0),
                failedMediaJobs: Number(jobs.failed || 0)
            },
            integrations: {
                gemini: { configured: Boolean(process.env.GEMINI_API_KEY?.trim()) },
                openai: { configured: Boolean(process.env.OPENAI_API_KEY?.trim()) },
                localModel: { configured: Boolean(aiSettings.ollama_model || process.env.MOHAMMAD_AI_MODEL?.trim()) },
                mediaTools: mediaTools.map((tool) => ({ name: tool.name, available: Boolean(tool.available) }))
            },
            backups: {
                configured: backupRoot.configured,
                verifiedWorkflow: "Manual, while the app is stopped; verification runs against the newest backup only.",
                latest: latestBackup
            }
        });
    });

    app.post("/api/admin/operations/backup/verify", sameOrigin, requireAdmin, async (request, response) => {
        const backupRoot = configuredBackupRoot();
        if (!backupRoot.configured) {
            response.status(409).json({ error: "Set a separate CINEORA_BACKUP_DIR before verifying backups." });
            return;
        }
        const latest = listBackupFolders(backupRoot.root)[0];
        if (!latest) {
            response.status(404).json({ error: "No timestamped backup folder was found." });
            return;
        }
        if (backupVerificationInProgress) {
            response.status(409).json({ error: "A backup verification is already running." });
            return;
        }
        backupVerificationInProgress = true;
        try {
            const directoryInfo = fs.lstatSync(latest.directory);
            if (directoryInfo.isSymbolicLink() || !directoryInfo.isDirectory()) throw new Error("invalid-backup-directory");
            const manifestPath = path.join(latest.directory, "manifest.json");
            const manifestInfo = fs.lstatSync(manifestPath);
            if (manifestInfo.isSymbolicLink() || !manifestInfo.isFile()) throw new Error("invalid-manifest");
            const manifestBytes = fs.readFileSync(manifestPath);
            const manifest = JSON.parse(manifestBytes.toString("utf8"));
            await verifyManifestFiles(latest.directory, manifest);
            if (manifest.database !== "database/hausa-film-finder.sqlite") throw new Error("invalid-database-entry");
            verifyDatabase(path.join(latest.directory, manifest.database));
            const verifiedAt = new Date().toISOString();
            const manifestHash = crypto.createHash("sha256").update(manifestBytes).digest("hex");
            database.prepare(`
                INSERT INTO admin_backup_verifications (backup_name, manifest_sha256, file_count, verified_by, verified_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(backup_name) DO UPDATE SET manifest_sha256 = excluded.manifest_sha256,
                    file_count = excluded.file_count, verified_by = excluded.verified_by, verified_at = excluded.verified_at
            `).run(latest.name, manifestHash, manifest.files.length, request.admin.username, verifiedAt);
            response.json({ verified: true, name: latest.name, createdAt: manifest.created_at || null, fileCount: manifest.files.length });
        } catch {
            response.status(422).json({ verified: false, name: latest.name, error: "The latest backup did not pass manifest, hash, or SQLite integrity verification." });
        } finally {
            backupVerificationInProgress = false;
        }
    });
}

module.exports = { createAdminOperationsRoutes, configuredBackupRoot, listBackupFolders };
