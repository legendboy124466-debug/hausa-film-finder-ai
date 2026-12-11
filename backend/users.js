const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const root = path.resolve(__dirname, "..");
const usersPath = path.join(root, "data", "users.json");

// Minimum password length requirement
const MIN_PASSWORD_LENGTH = 12;

// Maximum password length (security best practice)
const MAX_PASSWORD_LENGTH = 256;

// Maximum age for a session (30 minutes)
const SESSION_TIMEOUT_MS = 30 * 60 * 1000;

// In-memory user sessions (short-lived for rate limiting)
const userSessions = new Map();
const sessionTimers = new Map();

function loadUsers() {
  if (!fs.existsSync(usersPath)) {
    const defaultUsers = {
      admin: {
        id: "admin",
        username: "admin",
        passwordHash: scryptHash("adminhausafilmsfinderai1133"),
        role: "admin",
        createdAt: new Date().toISOString(),
        language: "en",
        followers: [],
        following: [],
      },
    };
    fs.mkdirSync(path.dirname(usersPath), { recursive: true });
    fs.writeFileSync(usersPath, JSON.stringify(defaultUsers, null, 2));
    return defaultUsers;
  }
  try {
    return JSON.parse(fs.readFileSync(usersPath, "utf8"));
  } catch {
    return {};
  }
}

function saveUsers(users) {
  fs.mkdirSync(path.dirname(usersPath), { recursive: true });
  fs.writeFileSync(usersPath, JSON.stringify(users, null, 2));
}

/**
 * Hash a password using scrypt (secure, memory-hard function)
 * @param {string} password - Plaintext password
 * @returns {string} - Scrypt hash in format: 'salt:hash'
 */
function scryptHash(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const key = crypto.scryptSync(password, salt, 32);
  return `${salt}:${key.toString("hex")}`;
}

/**
 * Verify a password against a scrypt hash
 * @param {string} password - Plaintext password to check
 * @param {string} hash - stored hash in 'salt:hash' format
 * @returns {boolean} - true if password matches
 */
function verifyScryptHash(password, hash) {
  try {
    const [salt, storedHash] = hash.split(":");
    if (!salt || !storedHash) return false;
    const key = crypto.scryptSync(password, salt, 32);
    return key.toString("hex") === storedHash;
  } catch {
    return false;
  }
}

/**
 * Validate password strength
 * @param {string} password - Password to validate
 * @returns {object} - { valid: boolean, reason?: string }
 */
function validatePasswordStrength(password) {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      valid: false,
      reason: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long (you provided ${password.length})`,
    };
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return {
      valid: false,
      reason: `Password must not exceed ${MAX_PASSWORD_LENGTH} characters`,
    };
  }
  // Check for at least one number, one letter
  if (!/(?=\\D*\\d)[0-9]/.test(password)) {
    return { valid: false, reason: "Password should contain at least one number" };
  }
  if (!/(?=.*[a-zA-Z])./.test(password)) {
    return { valid: false, reason: "Password should contain at least one letter" };
  }
  return { valid: true };
}

function validatePasswordLength(password) {
  if (typeof password !== "string") {
    return { valid: false, reason: "Password is required." };
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { valid: false, reason: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.` };
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return { valid: false, reason: `Password must not exceed ${MAX_PASSWORD_LENGTH} characters.` };
  }
  return { valid: true };
}

/**
 * Hash a password for storage
 * @param {string} password - Plaintext password
 * @returns {string} - Scrypt hash in format: 'salt:hash'
 */
function hashPassword(password) {
  return scryptHash(password);
}

/**
 * Verify a password against a stored hash
 * @param {string} password - Plaintext password to check
 * @param {string} hash - stored hash in 'salt:hash' format
 * @returns {boolean} - true if password matches
 */
function validatePassword(password, hash) {
  return verifyScryptHash(password, hash);
}

/**
 * Generate a session ID
 * @returns {string} - Random session ID
 */
function generateSessionId() {
  return crypto.randomBytes(32).toString("base64url");
}

/**
 * Create a session for a user
 * @param {string} username - Username to create session for
 * @returns {object} - Session object with token and expiresAt
 */
function createSession(username) {
  const ttlMs = SESSION_TIMEOUT_MS;
  const now = Date.now;
  const token = generateSessionId();
  const expiresAt = now() + ttlMs;
  userSessions.set(token, { username, expiresAt });
  return { token, expiresAt };
}

/**
 * Get a session by token
 * @param {string} token - Session token
 * @returns {object|null} - Session data or null if invalid/expired
 */
function getSession(token) {
  if (!token || typeof token !== "string") return null;
  const session = userSessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    userSessions.delete(token);
    return null;
  }
  return { ...session };
}

/**
 * Invalidate a session by token
 * @param {string} token - Session token to invalidate
 * @returns {boolean} - true if session was invalidated
 */
function invalidateSession(token) {
  if (!token || typeof token !== "string") return false;
  return userSessions.delete(token);
}

/**
 * Check rate limit for a user
 * @param {string} username - Username to check rate limit for
 * @returns {object} - Rate limit info
 */
function checkRateLimit(username) {
  const now = Date.now();
  const userEntries = sessionTimers.get(username) || new Map();

  for (const [time] of userEntries) {
    if (now - time > 60 * 1000) {
      userEntries.delete(time);
    }
  }

  sessionTimers.set(username, userEntries);

  const attempts = userEntries.size || 0;
  return {
    success: attempts < 5,
    remaining: Math.max(0, 5 - attempts),
  };
}

/**
 * Find a user by username
 * @param {string} username - Username to search for
 * @returns {object|null} - User object or null if not found
 */
function findUserByUsername(username) {
  const users = loadUsers();
  for (const [, user] of Object.entries(users)) {
    if (user.username === username) {
      return user;
    }
  }
  return null;
}

/**
 * Create a new user account
 * @param {object} userData - User registration data
 * @returns {object} - Result with success flag and user/messages
 */
function registerUser(userData) {
  const strengthValidation = validatePasswordStrength(userData.password);
  if (!strengthValidation.valid) {
    return { success: false, reason: strengthValidation.reason };
  }

  const existingUser = findUserByUsername(userData.username);
  if (existingUser) {
    return { success: false, reason: "Username already exists" };
  }

  const passwordHash = hashPassword(userData.password);

  const user = {
    id: userData.id || userData.username,
    username: userData.username,
    passwordHash,
    role: userData.role || "user",
    createdAt: new Date().toISOString(),
    profilePicture: userData.profilePicture || null,
    language: userData.language || "en",
    // Follow relationships
    followers: [],      // Array of user IDs who follow this user
    following: [],     // Array of user IDs this user follows
  };

  const users = saveUser(user);

  return { success: true, user };
}

module.exports = {
  loadUsers,
  saveUsers,
  hashPassword,
  validatePassword,
  generateSessionId,
  createSession,
  getSession,
  invalidateSession,
  checkRateLimit,
  scryptHash,
  verifyScryptHash,
  validatePasswordStrength,
  validatePasswordLength,
  findUserByUsername,
  registerUser,
};
