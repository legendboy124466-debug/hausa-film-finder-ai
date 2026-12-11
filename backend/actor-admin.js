const crypto = require("node:crypto");

const ACTOR_STATUS = new Set(["unverified", "pending_review", "verified", "rejected"]);
const CAST_STATUS = new Set(["pending_review", "verified", "rejected"]);
const CAST_ROLES = new Set(["lead", "supporting", "guest", "cameo", "unknown"]);

function cleanText(value, max, fallback = "") {
    return typeof value === "string" ? value.trim().slice(0, max) : fallback;
}

function normalizedAlias(value) {
    return value.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ").trim();
}

function createActorAdminRoutes(app, { database, sameOrigin, requireAdmin }) {
    app.get("/api/admin/actors", requireAdmin, (request, response) => {
        const query = cleanText(request.query.q, 100);
        const limit = Math.min(Math.max(Number.parseInt(request.query.limit, 10) || 50, 1), 100);
        const pattern = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
        const rows = database.prepare(`
            SELECT a.id, a.canonical_name AS canonicalName, a.biography, a.country, a.industry,
                a.languages_json AS languagesJson, a.verification_status AS verificationStatus,
                a.source, a.created_at AS createdAt, a.updated_at AS updatedAt,
                (SELECT COUNT(*) FROM movie_cast mc WHERE mc.actor_id = a.id) AS castCount
            FROM actors a
            WHERE ? = '' OR a.canonical_name LIKE ? ESCAPE '\\'
                OR EXISTS (SELECT 1 FROM actor_aliases aa WHERE aa.actor_id = a.id AND aa.alias LIKE ? ESCAPE '\\')
            ORDER BY a.canonical_name COLLATE NOCASE LIMIT ?
        `).all(query, pattern, pattern, limit);
        const ids = rows.map((row) => row.id);
        const aliases = ids.length ? database.prepare(`
            SELECT id, actor_id AS actorId, alias FROM actor_aliases
            WHERE actor_id IN (${ids.map(() => "?").join(",")}) ORDER BY alias COLLATE NOCASE
        `).all(...ids) : [];
        const byActor = new Map();
        for (const alias of aliases) {
            if (!byActor.has(alias.actorId)) byActor.set(alias.actorId, []);
            byActor.get(alias.actorId).push({ id: alias.id, alias: alias.alias });
        }
        response.json({ actors: rows.map((row) => ({
            ...row,
            languages: (() => { try { return JSON.parse(row.languagesJson || "[]"); } catch { return []; } })(),
            aliases: byActor.get(row.id) || []
        })) });
    });

    app.post("/api/admin/actors", sameOrigin, requireAdmin, (request, response) => {
        const body = request.body || {};
        const canonicalName = cleanText(body.canonicalName, 160);
        const biography = cleanText(body.biography, 4000);
        const country = cleanText(body.country, 120);
        const industry = cleanText(body.industry, 120);
        const languages = Array.isArray(body.languages) && body.languages.length <= 20 &&
            body.languages.every((value) => typeof value === "string" && value.length <= 80)
            ? [...new Set(body.languages.map((value) => cleanText(value, 80)).filter(Boolean))] : null;
        if (!canonicalName || languages === null) {
            response.status(400).json({ error: "Enter an actor name and up to 20 valid languages." });
            return;
        }
        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        try {
            database.prepare(`
                INSERT INTO actors (id, canonical_name, biography, country, industry, languages_json,
                    verification_status, source, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, 'unverified', 'manual', ?, ?)
            `).run(id, canonicalName, biography, country, industry, JSON.stringify(languages), now, now);
        } catch (error) {
            if (String(error?.code || "").startsWith("SQLITE_CONSTRAINT")) {
                response.status(409).json({ error: "An actor with that name may already exist." });
                return;
            }
            throw error;
        }
        response.status(201).json({ actor: { id, canonicalName, biography, country, industry, languages, verificationStatus: "unverified" } });
    });

    app.patch("/api/admin/actors/:id", sameOrigin, requireAdmin, (request, response) => {
        const actor = database.prepare("SELECT id FROM actors WHERE id = ?").get(request.params.id);
        if (!actor) { response.status(404).json({ error: "Actor not found." }); return; }
        const body = request.body || {};
        const updates = {
            canonical_name: body.canonicalName === undefined ? undefined : cleanText(body.canonicalName, 160),
            biography: body.biography === undefined ? undefined : cleanText(body.biography, 4000),
            country: body.country === undefined ? undefined : cleanText(body.country, 120),
            industry: body.industry === undefined ? undefined : cleanText(body.industry, 120)
        };
        if (body.languages !== undefined) {
            if (!Array.isArray(body.languages) || body.languages.length > 20 ||
                body.languages.some((value) => typeof value !== "string" || value.length > 80)) {
                response.status(400).json({ error: "Actor languages are invalid." }); return;
            }
            updates.languages_json = JSON.stringify([...new Set(body.languages.map((value) => cleanText(value, 80)).filter(Boolean))]);
        }
        if (body.verificationStatus !== undefined) {
            if (!ACTOR_STATUS.has(body.verificationStatus)) { response.status(400).json({ error: "Actor review status is invalid." }); return; }
            updates.verification_status = body.verificationStatus;
        }
        const entries = Object.entries(updates).filter(([, value]) => value !== undefined);
        if (!entries.length || (updates.canonical_name !== undefined && !updates.canonical_name)) {
            response.status(400).json({ error: "Provide at least one valid actor field." }); return;
        }
        const now = new Date().toISOString();
        database.prepare(`UPDATE actors SET ${entries.map(([key]) => `${key} = ?`).join(", ")}, updated_at = ? WHERE id = ?`)
            .run(...entries.map(([, value]) => value), now, actor.id);
        response.json({ updated: true });
    });

    app.post("/api/admin/actors/:id/aliases", sameOrigin, requireAdmin, (request, response) => {
        const actorId = request.params.id;
        if (!database.prepare("SELECT 1 FROM actors WHERE id = ?").get(actorId)) {
            response.status(404).json({ error: "Actor not found." }); return;
        }
        const alias = cleanText(request.body?.alias, 160);
        const normalized = normalizedAlias(alias);
        if (!alias || !normalized) { response.status(400).json({ error: "Enter a valid actor alias." }); return; }
        const id = crypto.randomUUID();
        try {
            database.prepare("INSERT INTO actor_aliases (id, actor_id, alias, normalized_alias, created_at) VALUES (?, ?, ?, ?, ?)")
                .run(id, actorId, alias, normalized, new Date().toISOString());
        } catch (error) {
            if (String(error?.code || "").startsWith("SQLITE_CONSTRAINT")) {
                response.status(409).json({ error: "That alias is already linked to this actor." }); return;
            }
            throw error;
        }
        response.status(201).json({ alias: { id, alias } });
    });

    app.delete("/api/admin/actors/:id/aliases/:aliasId", sameOrigin, requireAdmin, (request, response) => {
        const result = database.prepare("DELETE FROM actor_aliases WHERE id = ? AND actor_id = ?")
            .run(request.params.aliasId, request.params.id);
        if (!result.changes) { response.status(404).json({ error: "Actor alias not found." }); return; }
        response.json({ removed: true });
    });

    app.get("/api/admin/movies/:movieId/cast", requireAdmin, (request, response) => {
        const movie = database.prepare("SELECT id FROM movies WHERE id = ?").get(request.params.movieId);
        if (!movie) { response.status(404).json({ error: "Movie not found." }); return; }
        const cast = database.prepare(`
            SELECT mc.id, mc.actor_id AS actorId, a.canonical_name AS actorName,
                mc.character_name AS characterName, mc.role_type AS roleType,
                mc.confidence, mc.verification_status AS verificationStatus,
                mc.source, mc.created_at AS createdAt
            FROM movie_cast mc JOIN actors a ON a.id = mc.actor_id
            WHERE mc.movie_id = ? ORDER BY a.canonical_name COLLATE NOCASE
        `).all(movie.id);
        response.json({ cast });
    });

    app.post("/api/admin/movies/:movieId/cast", sameOrigin, requireAdmin, (request, response) => {
        const movieId = request.params.movieId;
        if (!database.prepare("SELECT 1 FROM movies WHERE id = ?").get(movieId)) {
            response.status(404).json({ error: "Movie not found." }); return;
        }
        const body = request.body || {};
        const actorId = cleanText(body.actorId, 80);
        const characterName = cleanText(body.characterName, 160);
        const roleType = body.roleType || "unknown";
        if (!database.prepare("SELECT 1 FROM actors WHERE id = ?").get(actorId) ||
            !CAST_ROLES.has(roleType) || !characterName) {
            response.status(400).json({ error: "Actor, character name, or role is invalid." }); return;
        }
        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        try {
            database.prepare(`
                INSERT INTO movie_cast (id, movie_id, actor_id, character_name, role_type,
                    confidence, evidence_json, verification_status, source, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, NULL, '{}', 'pending_review', 'manual', ?, ?)
            `).run(id, movieId, actorId, characterName, roleType, now, now);
        } catch (error) {
            if (String(error?.code || "").startsWith("SQLITE_CONSTRAINT")) {
                response.status(409).json({ error: "That actor and character are already linked to the movie." }); return;
            }
            throw error;
        }
        response.status(201).json({ castMember: { id, movieId, actorId, characterName, roleType, verificationStatus: "pending_review" } });
    });

    app.patch("/api/admin/cast/:id", sameOrigin, requireAdmin, (request, response) => {
        const row = database.prepare("SELECT id FROM movie_cast WHERE id = ?").get(request.params.id);
        if (!row) { response.status(404).json({ error: "Cast entry not found." }); return; }
        const body = request.body || {};
        const updates = [];
        if (body.characterName !== undefined) {
            const value = cleanText(body.characterName, 160);
            if (!value) { response.status(400).json({ error: "Character name is required." }); return; }
            updates.push(["character_name", value]);
        }
        if (body.roleType !== undefined) {
            if (!CAST_ROLES.has(body.roleType)) { response.status(400).json({ error: "Cast role is invalid." }); return; }
            updates.push(["role_type", body.roleType]);
        }
        if (body.verificationStatus !== undefined) {
            if (!CAST_STATUS.has(body.verificationStatus)) { response.status(400).json({ error: "Cast review status is invalid." }); return; }
            updates.push(["verification_status", body.verificationStatus]);
        }
        if (!updates.length) { response.status(400).json({ error: "Provide a cast field to update." }); return; }
        database.prepare(`UPDATE movie_cast SET ${updates.map(([key]) => `${key} = ?`).join(", ")}, updated_at = ? WHERE id = ?`)
            .run(...updates.map(([, value]) => value), new Date().toISOString(), row.id);
        response.json({ updated: true });
    });

    app.delete("/api/admin/cast/:id", sameOrigin, requireAdmin, (request, response) => {
        const result = database.prepare("DELETE FROM movie_cast WHERE id = ?").run(request.params.id);
        if (!result.changes) { response.status(404).json({ error: "Cast entry not found." }); return; }
        response.json({ removed: true });
    });
}

module.exports = { createActorAdminRoutes };
