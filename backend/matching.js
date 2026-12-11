const { database, rowToMovie } = require("./database");
const {
    compareAudioFingerprints,
    compareImageFingerprints
} = require("../fingerprint/matcher");

const IMAGE_THRESHOLD = 0.91;
const AUDIO_THRESHOLD = 0.70;
const VIDEO_THRESHOLD = 0.78;
const CHROMAPRINT_FRAME_SECONDS = 1.48;

function movieForRecord(row) {
    return rowToMovie(row);
}

function imageMatch(hash) {
    const records = database.prepare(`
        SELECT f.movie_id, f.timestamp_seconds, f.hash,
            m.id, m.title, m.original_title, m.hausa_title, m.language, m.actors_json, m.description, m.country,
            m.year, m.studio, m.categories_json, m.episodes_json, m.duration_seconds,
            m.poster_path, m.poster_filename, m.permission_confirmed
        FROM fingerprints f JOIN movies m ON m.id = f.movie_id
        WHERE f.kind = 'image' AND m.permission_confirmed = 1 AND m.review_status = 'approved'
    `).all();
    const bestByMovie = new Map();
    for (const record of records) {
        const candidate = compareImageFingerprints(hash, [record]);
        const prior = bestByMovie.get(record.movie_id);
        if (!prior || candidate.score > prior.score) {
            bestByMovie.set(record.movie_id, {
                movie: movieForRecord(record),
                score: candidate.score,
                timestampSeconds: record.timestamp_seconds,
                modality: "image"
            });
        }
    }
    return [...bestByMovie.values()].sort((a, b) => b.score - a.score)[0] || null;
}

const IMAGE_AMBIGUITY_THRESHOLD = 0.78;
const IMAGE_AMBIGUITY_MARGIN = 0.04;
function imageMatchDetails(hash) {
    const records = database.prepare(`
        SELECT f.movie_id, f.timestamp_seconds, f.hash,
            m.id, m.title, m.original_title, m.hausa_title, m.language, m.actors_json, m.description, m.country,
            m.year, m.studio, m.categories_json, m.episodes_json, m.duration_seconds,
            m.poster_path, m.poster_filename, m.permission_confirmed
        FROM fingerprints f JOIN movies m ON m.id = f.movie_id
        WHERE f.kind = 'image' AND m.permission_confirmed = 1 AND m.review_status = 'approved'
    `).all();
    const bestByMovie = new Map();
    for (const record of records) {
        const candidate = compareImageFingerprints(hash, [record]);
        const prior = bestByMovie.get(record.movie_id);
        if (!prior || candidate.score > prior.score) {
            bestByMovie.set(record.movie_id, {
                movie: movieForRecord(record),
                score: candidate.score,
                timestampSeconds: record.timestamp_seconds,
                modality: "image"
            });
        }
    }
    const candidates = [...bestByMovie.values()]
        .sort((a, b) => b.score - a.score);
    const best = candidates[0] || null;
    const second = candidates[1] || null;
    const shared = Boolean(
        best &&
        second &&
        best.score >= IMAGE_AMBIGUITY_THRESHOLD &&
        second.score >= IMAGE_AMBIGUITY_THRESHOLD &&
        best.score - second.score <= IMAGE_AMBIGUITY_MARGIN
    );
    return {
        candidate: shared ? null : best,
        shared,
        candidates: candidates.slice(0, 5)
    };
}function visualVideoMatch(frames) {
    if (!Array.isArray(frames) || frames.length < 2) return null;
    const validFrames = frames
        .filter((frame) =>
            frame &&
            Number.isFinite(frame.offsetSeconds) &&
            frame.offsetSeconds >= 0 &&
            typeof frame.hash === "string"
        )
        .sort((a, b) => a.offsetSeconds - b.offsetSeconds);
    if (validFrames.length < 2) return null;
    const records = database.prepare(`
        SELECT f.movie_id, f.timestamp_seconds, f.hash,
            m.id, m.title, m.original_title, m.hausa_title, m.language, m.actors_json, m.description, m.country,
            m.year, m.studio, m.categories_json, m.episodes_json, m.duration_seconds,
            m.poster_path, m.poster_filename, m.permission_confirmed
        FROM fingerprints f JOIN movies m ON m.id = f.movie_id
        WHERE f.kind = 'image' AND m.permission_confirmed = 1 AND m.review_status = 'approved'
    `).all();
    if (!records.length) return null;
    const ALIGNMENT_TOLERANCE_SECONDS = 35;
    const MIN_FRAME_SCORE = VIDEO_THRESHOLD;
    const recordsByMovie = new Map();
    for (const record of records) {
        if (!Number.isFinite(record.timestamp_seconds)) continue;
        const list = recordsByMovie.get(record.movie_id) || [];
        list.push(record);
        recordsByMovie.set(record.movie_id, list);
    }
    const candidates = [];
    for (const [movieId, movieRecords] of recordsByMovie) {
        const matches = [];
        for (let frameIndex = 0; frameIndex < validFrames.length; frameIndex += 1) {
            const frame = validFrames[frameIndex];
            for (const record of movieRecords) {
                const candidate = compareImageFingerprints(frame.hash, [record]);
                if (candidate.score < MIN_FRAME_SCORE) continue;
                matches.push({
                    frameIndex,
                    queryOffset: frame.offsetSeconds,
                    movieTimestamp: record.timestamp_seconds,
                    alignment: record.timestamp_seconds - frame.offsetSeconds,
                    score: candidate.score,
                    record,
                    movie: movieForRecord(record)
                });
            }
        }
        if (!matches.length) continue;
        // Each possible alignment is used as a seed.
        for (const seed of matches) {
            const selectedByFrame = new Map();
            for (const match of matches) {
                if (
                    Math.abs(match.alignment - seed.alignment) >
                    ALIGNMENT_TOLERANCE_SECONDS
                ) {
                    continue;
                }
                const prior = selectedByFrame.get(match.frameIndex);
                if (
                    !prior ||
                    match.score > prior.score ||
                    (
                        match.score === prior.score &&
                        Math.abs(match.alignment - seed.alignment) <
                        Math.abs(prior.alignment - seed.alignment)
                    )
                ) {
                    selectedByFrame.set(match.frameIndex, match);
                }
            }
            const selected = [...selectedByFrame.values()]
                .sort((a, b) => a.queryOffset - b.queryOffset);
            if (selected.length < 2) continue;
            // A stored frame cannot support multiple query frames.
            const uniqueRecords = new Set(selected.map((item) => item.record));
            if (uniqueRecords.size !== selected.length) continue;
            const alignments = selected
                .map((item) => item.alignment)
                .sort((a, b) => a - b);
            const middle = Math.floor(alignments.length / 2);
            const alignedStart = alignments.length % 2
                ? alignments[middle]
                : (alignments[middle - 1] + alignments[middle]) / 2;
            const averageScore = selected.reduce(
                (total, item) => total + item.score,
                0
            ) / selected.length;
            const requiredSupport = Math.max(
                2,
                Math.ceil(validFrames.length * 0.4)
            );
            const supportFactor = Math.min(
                1,
                selected.length / requiredSupport
            );
            const score = averageScore * supportFactor;
            candidates.push({
                movie: selected[0].movie,
                score,
                timestampSeconds: Math.max(0, alignedStart),
                modality: "video",
                matchedFrames: selected.length
            });
        }
    }
    // Prefer stronger evidence, then more independent matching frames.
    candidates.sort((a, b) =>
        b.score - a.score ||
        b.matchedFrames - a.matchedFrames
    );
    return candidates[0] || null;
}
function audioMatch(rawFingerprint) {
    const records = database.prepare(`
        SELECT f.movie_id, f.timestamp_seconds, f.hash,
            m.id, m.title, m.original_title, m.hausa_title, m.language, m.actors_json, m.description, m.country,
            m.year, m.studio, m.categories_json, m.episodes_json, m.duration_seconds,
            m.poster_path, m.poster_filename, m.permission_confirmed
        FROM fingerprints f JOIN movies m ON m.id = f.movie_id
        WHERE f.kind = 'audio' AND m.permission_confirmed = 1 AND m.review_status = 'approved'
    `).all();
    const bestByMovie = new Map();
    for (const record of records) {
        const match = compareAudioFingerprints(rawFingerprint, record.hash);
        const prior = bestByMovie.get(record.movie_id);
        if (!prior || match.score > prior.score) {
            bestByMovie.set(record.movie_id, {
                movie: movieForRecord(record),
                score: match.score,
                timestampSeconds: record.timestamp_seconds + match.offset * CHROMAPRINT_FRAME_SECONDS,
                modality: "audio"
            });
        }
    }
    return [...bestByMovie.values()].sort((a, b) => b.score - a.score)[0] || null;
}

function combineVideoAndAudio(visual, audio) {
    if (!visual) return audio;
    if (!audio) return visual;
    if (visual.movie.id !== audio.movie.id) {
        if (visual.score >= VIDEO_THRESHOLD && audio.score >= AUDIO_THRESHOLD) return null;
        return visual.score >= VIDEO_THRESHOLD ? visual
            : audio.score >= AUDIO_THRESHOLD ? audio
                : visual.score >= audio.score ? visual : audio;
    }
    return {
        movie: visual.movie,
        score: visual.score * 0.55 + audio.score * 0.45,
        timestampSeconds: visual.score >= audio.score ? visual.timestampSeconds : audio.timestampSeconds,
        modality: "audio+video"
    };
}

function result(candidate, threshold) {
    if (!candidate || candidate.score < threshold) {
        return {
            identified: false,
            message: "Ba a iya gano fim ɗin da tabbaci daga fingerprints ɗin da aka adana ba."
        };
    }
    return {
        identified: true,
        movie: {
            id: candidate.movie.id,
            title: candidate.movie.title,
            originalTitle: candidate.movie.originalTitle,
            hausaTitle: candidate.movie.hausaTitle,
            description: candidate.movie.description,
            country: candidate.movie.country,
            year: candidate.movie.year,
            studio: candidate.movie.studio,
            episode: candidate.movie.episodes?.length === 1 ? candidate.movie.episodes[0] : null,
            episodes: candidate.movie.episodes || [],
            language: candidate.movie.language || "",
            actors: candidate.movie.actors || [],
            durationSeconds: candidate.movie.durationSeconds,
            posterUrl: candidate.movie.posterUrl,
            timestampSeconds: candidate.timestampSeconds,
            confidence: Math.round(candidate.score * 100),
            matchedBy: candidate.modality
        }
    };
}

module.exports = {
    imageMatch,
    imageMatchDetails,
    visualVideoMatch,
    audioMatch,
    combineVideoAndAudio,
    result,
    IMAGE_THRESHOLD,
    AUDIO_THRESHOLD,
    VIDEO_THRESHOLD,
    AUDIO_VIDEO_THRESHOLD: 0.76
};
