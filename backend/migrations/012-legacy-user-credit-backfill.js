const crypto = require("node:crypto");
const { normalizePhoneNumber, validatePhoneNumber } = require("../phone-number");

const MIGRATION_ID = "legacy-user-credit-backfill";
const MIGRATION_VERSION = 1;
const CREDIT_MIGRATION_ID = "user-credits-and-film-search-limits";
const REQUIRED_STARTING_CREDITS = 10;

function applyLegacyUserCreditBackfill(database, {
    secret = process.env.SESSION_SECRET || "",
    now = new Date().toISOString()
} = {}) {
    if (!database || typeof database.exec !== "function" || typeof database.prepare !== "function") {
        throw new TypeError("Pass an open SQLite database connection.");
    }
    if (database.isTransaction) throw new Error("Credit backfill must run outside an existing transaction.");
    if (!database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='app_migrations'").get()) {
        throw new Error("The application migrations table is not available.");
    }

    database.exec("BEGIN IMMEDIATE");
    try {
        const existing = database.prepare("SELECT version FROM app_migrations WHERE migration_id=?").get(MIGRATION_ID);
        if (existing) {
            if (existing.version !== MIGRATION_VERSION) throw new Error("Unexpected legacy credit backfill version.");
            database.exec("COMMIT");
            return { applied: false, inspected: 0, granted: 0, skipped: {} };
        }

        const cutoff = database.prepare("SELECT applied_at FROM app_migrations WHERE migration_id=?")
            .get(CREDIT_MIGRATION_ID)?.applied_at;
        if (!cutoff) throw new Error("The original credits migration must be applied before legacy backfill.");
        const settings = database.prepare("SELECT starting_credits FROM platform_usage_settings WHERE id=1").get();
        if (!settings || settings.starting_credits !== REQUIRED_STARTING_CREDITS) {
            throw new Error("Starting credits must be 10 before running the legacy backfill.");
        }

        const accounts = database.prepare(`
            SELECT id, role, phone_number AS phoneNumber, created_at AS createdAt
            FROM users WHERE created_at < ? ORDER BY created_at, id
        `).all(cutoff);
        const eligibleRoleAccounts = accounts.filter(account => account.role === "user");
        const validAccounts = eligibleRoleAccounts.map(account => ({
            ...account,
            phone: normalizePhoneNumber(account.phoneNumber || "")
        })).filter(account => validatePhoneNumber(account.phone));
        if (validAccounts.length && (typeof secret !== "string" || secret.length < 32)) {
            throw new Error("A valid SESSION_SECRET is required to safely claim legacy signup credits.");
        }

        const skipped = {
            nonUserRole: accounts.length - eligibleRoleAccounts.length,
            invalidPhone: eligibleRoleAccounts.length - validAccounts.length,
            existingClaim: 0,
            priorSignupCredit: 0
        };
        const findClaim = database.prepare("SELECT 1 FROM credit_signup_claims WHERE user_id=? OR phone_hash=?");
        const hasSignupLedger = database.prepare("SELECT 1 FROM credit_ledger WHERE user_id=? AND event_type='signup_bonus' LIMIT 1");
        const insertClaim = database.prepare("INSERT INTO credit_signup_claims (phone_hash,user_id,created_at) VALUES (?,?,?)");
        const upsertCredits = database.prepare(`
            INSERT INTO user_credits (user_id,balance,created_at,updated_at) VALUES (?,?,?,?)
            ON CONFLICT(user_id) DO UPDATE SET
                balance=user_credits.balance+excluded.balance, updated_at=excluded.updated_at
        `);
        const insertLedger = database.prepare(`
            INSERT INTO credit_ledger (id,user_id,delta,event_type,note,created_at)
            VALUES (?,?,?,'signup_bonus','Legacy starting credit backfill',?)
        `);
        let granted = 0;
        for (const account of validAccounts) {
            const phoneHash = crypto.createHmac("sha256", secret).update(account.phone).digest("hex");
            if (findClaim.get(account.id, phoneHash)) {
                skipped.existingClaim += 1;
                continue;
            }
            if (hasSignupLedger.get(account.id)) {
                skipped.priorSignupCredit += 1;
                continue;
            }
            insertClaim.run(phoneHash, account.id, now);
            upsertCredits.run(account.id, settings.starting_credits, now, now);
            insertLedger.run(crypto.randomUUID(), account.id, settings.starting_credits, now);
            granted += 1;
        }

        database.prepare("INSERT INTO app_migrations (migration_id,version,applied_at) VALUES (?,?,?)")
            .run(MIGRATION_ID, MIGRATION_VERSION, now);
        database.exec("COMMIT");
        return { applied: true, cutoff, inspected: accounts.length, granted, skipped };
    } catch (error) {
        try { database.exec("ROLLBACK"); } catch {}
        throw error;
    }
}

module.exports = { MIGRATION_ID, MIGRATION_VERSION, applyLegacyUserCreditBackfill };
