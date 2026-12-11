const EVIDENCE_SOURCES = new Set([
    "metadata", "image", "audio", "video", "dialogue", "subtitle", "scene", "cast", "story"
]);
const EVIDENCE_CLASSES = new Set(["verified-database", "verified-fingerprint", "ai-interpretation"]);
const SOURCE_FAMILY = Object.freeze({
    metadata: "text",
    dialogue: "text",
    subtitle: "text",
    story: "text",
    image: "visual",
    video: "visual",
    scene: "visual",
    audio: "audio",
    cast: "cast"
});

function boundedText(value, maximum = 160) {
    return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

function createEvidence({
    source,
    evidenceClass,
    rawSimilarity,
    provenance = {},
    timestampSeconds
} = {}) {
    if (!EVIDENCE_SOURCES.has(source)) throw new TypeError("Unsupported NEXUS evidence source.");
    if (!EVIDENCE_CLASSES.has(evidenceClass)) throw new TypeError("Unsupported NEXUS evidence class.");
    if (rawSimilarity !== undefined &&
        (!Number.isFinite(rawSimilarity) || rawSimilarity < 0 || rawSimilarity > 1)) {
        throw new TypeError("Raw similarity must be a number between zero and one.");
    }
    if (timestampSeconds !== undefined &&
        (!Number.isFinite(timestampSeconds) || timestampSeconds < 0)) {
        throw new TypeError("Evidence timestamps must be non-negative finite values.");
    }
    const safeProvenance = {};
    for (const key of ["kind", "recordId", "algorithm", "queryMethod"]) {
        const value = boundedText(provenance[key], 120);
        if (value) safeProvenance[key] = value;
    }
    const evidence = { source, evidenceClass, provenance: safeProvenance };
    if (rawSimilarity !== undefined) {
        evidence.rawSimilarity = rawSimilarity;
        evidence.scoreMeaning = "raw-similarity-not-probability";
    }
    if (timestampSeconds !== undefined) evidence.timestampSeconds = timestampSeconds;
    return evidence;
}

function rankNexusCandidates(retrievals, { limit = 5, reliableMovieIds = [] } = {}) {
    if (!Array.isArray(retrievals)) throw new TypeError("NEXUS retrievals must be an array.");
    if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
        throw new TypeError("NEXUS candidate limit must be from one to twenty.");
    }
    const reliableIds = new Set(reliableMovieIds.filter((id) => typeof id === "string"));
    const candidates = new Map();

    for (const retrieval of retrievals) {
        if (!retrieval || !EVIDENCE_SOURCES.has(retrieval.source) || !Array.isArray(retrieval.candidates)) continue;
        retrieval.candidates.forEach((candidate, index) => {
            // Fail closed: retrieval sources must explicitly mark catalog entries as approved.
            if (candidate?.approved !== true || typeof candidate.movieId !== "string" || !candidate.movieId) return;
            const evidenceClass = candidate.evidenceClass || "verified-database";
            if (evidenceClass === "ai-interpretation" && !candidates.has(candidate.movieId)) return;
            const title = boundedText(candidate.title, 200);
            if (!title) return;
            let item = candidates.get(candidate.movieId);
            if (!item) {
                item = {
                    movieId: candidate.movieId,
                    title,
                    evidence: [],
                    familyRanks: new Map()
                };
                candidates.set(candidate.movieId, item);
            }
            const evidence = createEvidence({
                source: retrieval.source,
                evidenceClass,
                rawSimilarity: candidate.rawSimilarity,
                provenance: candidate.provenance,
                timestampSeconds: candidate.timestampSeconds
            });
            const retrieverRank = Number.isInteger(candidate.rank) && candidate.rank > 0
                ? candidate.rank
                : index + 1;
            item.evidence.push({ ...evidence, retrieverRank });
            if (evidence.evidenceClass === "ai-interpretation") return;
            const family = SOURCE_FAMILY[evidence.source];
            item.familyRanks.set(family, Math.min(item.familyRanks.get(family) || Infinity, retrieverRank));
        });
    }

    const ranked = [...candidates.values()].map((candidate) => {
        const fusionScore = [...candidate.familyRanks.values()]
            .reduce((score, rank) => score + 1 / (60 + rank), 0);
        const reliable = reliableIds.has(candidate.movieId) && fusionScore > 0;
        const evidence = candidate.evidence
            .sort((left, right) => left.source.localeCompare(right.source) || left.retrieverRank - right.retrieverRank);
        delete candidate.familyRanks;
        return { ...candidate, fusionScore, status: reliable ? "reliable-match" : "possible-candidate", evidence };
    }).sort((left, right) => right.fusionScore - left.fusionScore || left.movieId.localeCompare(right.movieId))
        .slice(0, limit)
        .map((candidate, index) => ({ rank: index + 1, ...candidate }));

    const hasReliableMatch = ranked.some((candidate) => candidate.status === "reliable-match");
    return {
        status: hasReliableMatch ? "matches" : "no-reliable-match",
        message: hasReliableMatch ? undefined : "No reliable movie match was established from verified evidence.",
        candidates: ranked
    };
}

async function searchWithRetrievers(query, retrievers, options) {
    if (!Array.isArray(retrievers)) throw new TypeError("NEXUS retrievers must be an array.");
    const results = await Promise.all(retrievers.map(async (retriever) => ({
        source: retriever.source,
        candidates: await retriever.search(query)
    })));
    return rankNexusCandidates(results, options);
}

module.exports = { createEvidence, rankNexusCandidates, searchWithRetrievers };
