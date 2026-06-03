/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express, { Request, Response, NextFunction } from "express";
import path from "path";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { createServer as createViteServer } from "vite";

// Local imports
import { dbInstance, DbUserSchema } from "./src/db.js";
import { UserRole, UserStatus, UserPermission, UserSession, AuditLog, LeadStatus, Lead, AITemplate, AIGeneration } from "./src/types.js";
import { generatePersonalizedContent, sanitizeInput } from "./src/openaiService.js";

dotenv.config();

const app = express();
const PORT = 3000;

// JWT Token Configuration with robust fallbacks
const JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "enterprise_jwt_access_secret_9988_key";
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "enterprise_jwt_refresh_secret_1122_key";
const ACCESS_TOKEN_EXPIRY = "15m";  // Short-lived access token
const REFRESH_TOKEN_EXPIRY = "7d"; // Long-lived refresh token

// Body parser
app.use(express.json());

// 🛡️ SECURITY HARDENING HEADERS (CSP, HSTS, XSS, Clickjacking)
app.use((req: Request, res: Response, next: NextFunction) => {
  // Allow frame embedding in Google AI Studio and localhost environments
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self' 'unsafe-inline' 'unsafe-eval' https: http:; img-src 'self' data: https: http:; connect-src 'self' https: http: ws: wss:;"
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-XSS-Protection", "1; mode=block");
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.setHeader("X-Frame-Options", "ALLOW-FROM https://ai.studio"); // fallbacks handled by CSP
  next();
});

// Mock Location Provider based on IP
function getIPLocation(ip: string): string {
  if (ip === "127.0.0.1" || ip === "::1" || ip.startsWith("192.168")) {
    return "Local Office Network";
  }
  const cities = ["New York, USA", "San Francisco, USA", "London, UK", "Singapore", "Berlin, Germany", "Tokyo, Japan"];
  const hash = ip.split(".").reduce((acc, octet) => acc + parseInt(octet || "0", 10), 0);
  return cities[hash % cities.length] || "Unknown Location";
}

// Extract Client User Agent Information with detailed device fingerprinting
function parseUserAgent(uaString: string | undefined) {
  if (!uaString) return { browser: "Unknown Browser", device: "Desktop", os: "Unknown OS", platform: "Unknown Platform" };
  const str = uaString.toLowerCase();
  let browser = "Chrome";
  if (str.includes("firefox")) browser = "Firefox";
  else if (str.includes("safari") && !str.includes("chrome")) browser = "Safari";
  else if (str.includes("edge")) browser = "Edge";
  else if (str.includes("postman")) browser = "Postman Workspace";

  let device = "Desktop";
  if (str.includes("mobile") || str.includes("iphone") || str.includes("android")) device = "Mobile Device";
  else if (str.includes("tablet") || str.includes("ipad")) device = "Tablet Device";

  let os = "Windows";
  if (str.includes("macintosh") || str.includes("mac os") || str.includes("mac os x")) os = "macOS";
  else if (str.includes("linux")) os = "Linux";
  else if (str.includes("android")) os = "Android";
  else if (str.includes("iphone") || str.includes("ipad") || str.includes("ipod")) os = "iOS";

  let platform = "x86_64";
  if (str.includes("arm") || str.includes("silicon") || str.includes("mac os x 10_15") || (str.includes("macintosh") && !str.includes("intel"))) {
    platform = "Apple Silicon / ARM64";
  } else if (str.includes("win64") || str.includes("wow64") || str.includes("x64")) {
    platform = "x86_64";
  }

  return { browser, device, os, platform };
}

// ⚠️ SECURITY SUITE: Evaluating Session Risk Indicators
function evaluateSessionRisks(userId: string, currentSession: any, userEmail: string) {
  const existingSessions = dbInstance.getSessionsForUser(userId);
  if (existingSessions.length === 0) return;

  const now = new Date();

  // 1. Check for New Device/OS Fingerprint
  const isNewDevice = !existingSessions.some(
    s => s.browser === currentSession.browser && s.device === currentSession.device
  );
  if (isNewDevice) {
    dbInstance.createAuditLog({
      userId,
      userEmail,
      action: "security.new_device_login",
      ip: currentSession.ip,
      userAgent: `${currentSession.browser} / ${currentSession.device}`,
      metadata: JSON.stringify({
        alert: "A new device/browser was detected logging into this account",
        currentDevice: { browser: currentSession.browser, os: currentSession.os, platform: currentSession.platform }
      })
    });
  }

  // 2. Suspicious Location / Impossible Travel Speed Checks
  for (const prev of existingSessions) {
    if (prev.id === currentSession.id) continue;
    if (prev.location !== currentSession.location) {
      const prevTime = new Date(prev.lastActivity);
      const timeDiffMs = Math.abs(now.getTime() - prevTime.getTime());
      const hoursDiff = timeDiffMs / (1000 * 60 * 60);

      // If locations differ and activity occurs within 1 hour, flag impossible travel speed
      if (hoursDiff < 1) {
        dbInstance.createAuditLog({
          userId,
          userEmail,
          action: "security.impossible_travel",
          ip: currentSession.ip,
          userAgent: `${currentSession.browser} / ${currentSession.device}`,
          metadata: JSON.stringify({
            alert: "CRITICAL: logins are geographically inconsistent (Impossible Travel)",
            currentSession: { ip: currentSession.ip, location: currentSession.location, time: now.toISOString() },
            conflictingSession: { ip: prev.ip, location: prev.location, time: prev.lastActivity }
          })
        });
        break;
      }
    }
  }

  // 3. High Volume of Concurrent active sessions across different networks
  const uniqueIPs = new Set(existingSessions.map(s => s.ip));
  uniqueIPs.add(currentSession.ip);
  if (uniqueIPs.size >= 3) {
    dbInstance.createAuditLog({
      userId,
      userEmail,
      action: "security.concurrent_sessions_risk",
      ip: currentSession.ip,
      userAgent: `${currentSession.browser} / ${currentSession.device}`,
      metadata: JSON.stringify({
        alert: "WARNING: High quantity of concurrent active sessions from multiple distinct networks detected",
        connectionsCount: uniqueIPs.size,
        activeIps: Array.from(uniqueIPs)
      })
    });
  }
}

// 🔐 UTILITY: JWT Generation & Validation with exact Permission claims and device binding
function generateAccessToken(user: DbUserSchema): string {
  const permissionsMap: Record<UserRole, UserPermission[]> = {
    [UserRole.ADMIN]: [
      UserPermission.CREATE, UserPermission.READ, UserPermission.UPDATE, UserPermission.DELETE,
      UserPermission.MANAGE_USERS, UserPermission.MANAGE_LEADS, UserPermission.MANAGE_CAMPAIGNS,
      UserPermission.MANAGE_ANALYTICS, UserPermission.MANAGE_INTEGRATIONS, UserPermission.MANAGE_BILLING,
      UserPermission.MANAGE_SETTINGS
    ],
    [UserRole.MANAGER]: [
      UserPermission.CREATE, UserPermission.READ, UserPermission.UPDATE,
      UserPermission.MANAGE_LEADS, UserPermission.MANAGE_CAMPAIGNS, UserPermission.MANAGE_SETTINGS,
      UserPermission.MANAGE_ANALYTICS, UserPermission.MANAGE_INTEGRATIONS
    ],
    [UserRole.USER]: [
      UserPermission.READ,
      UserPermission.MANAGE_LEADS
    ]
  };
  const permissions = permissionsMap[user.role] || [];
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
      permissions
    },
    JWT_ACCESS_SECRET,
    { expiresIn: ACCESS_TOKEN_EXPIRY }
  );
}

function generateRefreshToken(user: DbUserSchema, sessionId: string, deviceId?: string): string {
  return jwt.sign(
    {
      sub: user.id,
      sessionId: sessionId,
      deviceId: deviceId || "fingerprint-session"
    },
    JWT_REFRESH_SECRET,
    { expiresIn: REFRESH_TOKEN_EXPIRY }
  );
}

// 👮 AUTHORIZATION MIDDLEWARE
interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email: string;
    role: UserRole;
    status: UserStatus;
  };
  sessionId?: string;
}

function authenticateToken(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) {
    return res.status(401).json({ error: "Access token required" });
  }

  if (dbInstance.isTokenBlacklisted(token)) {
    return res.status(401).json({ error: "Access token is revoked or logged out" });
  }

  try {
    const decoded = jwt.verify(token, JWT_ACCESS_SECRET) as any;
    
    // Check status
    if (decoded.status === UserStatus.SUSPENDED) {
      return res.status(403).json({ error: "Your account is suspended. Please contact support." });
    }

    req.user = {
      id: decoded.sub,
      email: decoded.email,
      role: decoded.role,
      status: decoded.status
    };
    next();
  } catch (err: any) {
    if (err.name === "TokenExpiredError") {
      return res.status(401).json({ error: "AccessTokenExpired", message: "Token has expired" });
    }
    return res.status(403).json({ error: "Invalid access token" });
  }
}

// RBAC Permission Check decorator
function requirePermission(permission: UserPermission) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: "Unauthorized" });

    const role = req.user.role;
    let allowed = false;

    // Direct mapping of role -> permissions permissions table:
    const permissionsMap: Record<UserRole, UserPermission[]> = {
      [UserRole.ADMIN]: [
        UserPermission.CREATE, UserPermission.READ, UserPermission.UPDATE, UserPermission.DELETE,
        UserPermission.MANAGE_USERS, UserPermission.MANAGE_LEADS, UserPermission.MANAGE_CAMPAIGNS,
        UserPermission.MANAGE_ANALYTICS, UserPermission.MANAGE_INTEGRATIONS, UserPermission.MANAGE_BILLING,
        UserPermission.MANAGE_SETTINGS,
        UserPermission.LEAD_READ, UserPermission.LEAD_CREATE, UserPermission.LEAD_UPDATE, UserPermission.LEAD_DELETE,
        UserPermission.LEAD_ASSIGN, UserPermission.LEAD_IMPORT, UserPermission.LEAD_EXPORT,
        UserPermission.LEAD_BULK_UPDATE, UserPermission.LEAD_BULK_DELETE
      ],
      [UserRole.MANAGER]: [
        UserPermission.CREATE, UserPermission.READ, UserPermission.UPDATE,
        UserPermission.MANAGE_LEADS, UserPermission.MANAGE_CAMPAIGNS, UserPermission.MANAGE_SETTINGS,
        UserPermission.MANAGE_ANALYTICS, UserPermission.MANAGE_INTEGRATIONS,
        UserPermission.LEAD_READ, UserPermission.LEAD_CREATE, UserPermission.LEAD_UPDATE, UserPermission.LEAD_DELETE,
        UserPermission.LEAD_ASSIGN, UserPermission.LEAD_IMPORT, UserPermission.LEAD_EXPORT,
        UserPermission.LEAD_BULK_UPDATE
      ],
      [UserRole.USER]: [
        UserPermission.READ,
        UserPermission.MANAGE_LEADS,
        UserPermission.LEAD_READ, UserPermission.LEAD_CREATE, UserPermission.LEAD_UPDATE
      ]
    };

    const userPermissions = permissionsMap[role] || [];
    if (userPermissions.includes(permission)) {
      allowed = true;
    }

    if (!allowed) {
      // Audit standard access violations
      dbInstance.createAuditLog({
        userId: req.user.id,
        userEmail: req.user.email,
        action: "security.access_denied",
        ip: req.ip || "127.0.0.1",
        userAgent: req.headers["user-agent"] || "System",
        metadata: JSON.stringify({ attemptedPermission: permission, attemptedPath: req.path })
      });
      return res.status(403).json({ error: "Forbidden: Missing required permission " + permission });
    }

    next();
  };
}

// Simple IP Rate limiter database tracker (API protection)
const IP_RATE_LIMITS: Record<string, { count: number; resetAt: number }> = {};
function apiRateLimiter(req: Request, res: Response, next: NextFunction) {
  const ip = req.ip || "127.0.0.1";
  const now = Date.now();
  
  if (!IP_RATE_LIMITS[ip] || IP_RATE_LIMITS[ip].resetAt < now) {
    IP_RATE_LIMITS[ip] = { count: 1, resetAt: now + 60 * 1000 }; // 60s windows
  } else {
    IP_RATE_LIMITS[ip].count += 1;
  }

  if (IP_RATE_LIMITS[ip].count > 100) { // Max 100 requests per minute
    return res.status(429).json({ error: "Too many requests. Please try again later." });
  }
  next();
}

app.use("/api", apiRateLimiter);


// ── AUTHENTICATION ENDPOINTS ──────────────────────────────────────────────────

// 1. Password Strength and Schema Validators
const RegisterSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters long")
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[a-z]/, "Password must contain at least one lowercase letter")
    .regex(/[0-9]/, "Password must contain at least one number")
    .regex(/[^A-Za-z0-9]/, "Password must contain at least one special character"),
  name: z.string().min(2, "Name must be at least 2 characters")
});

// POST /api/auth/register
app.post("/api/auth/register", async (req: Request, res: Response) => {
  try {
    const validated = RegisterSchema.parse(req.body);
    const existing = dbInstance.findUserByEmail(validated.email);

    if (existing) {
      return res.status(400).json({ error: "Email already registered" });
    }

    const salt = await bcrypt.genSalt(12); // Production-grade 12 rounds
    const passwordHash = await bcrypt.hash(validated.password, salt);

    const user = dbInstance.createUser({
      email: validated.email.toLowerCase().trim(),
      name: validated.name,
      passwordHash,
      role: UserRole.USER,
      status: UserStatus.PENDING, // Needs verification
      avatar: `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(validated.name)}`,
      isVerified: false,
      verificationToken: "token_" + Math.random().toString(36).substring(2, 15),
      resetToken: null,
      resetTokenExpiry: null
    });

    // Logging
    dbInstance.createAuditLog({
      userId: user.id,
      userEmail: user.email,
      action: "user.register",
      ip: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "System",
      metadata: JSON.stringify({ name: user.name, status: user.status })
    });

    res.status(201).json({
      message: "Registration successful. Please verify check your email mock inbox to complete setup.",
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        status: user.status,
        avatar: user.avatar,
        isVerified: user.isVerified
      }
    });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.issues[0].message });
    }
    res.status(500).json({ error: "Registration failed. Internal error." });
  }
});

// POST /api/auth/login
app.post("/api/auth/login", async (req: Request, res: Response) => {
  const { email, password } = req.body;
  const ip = req.ip || "127.0.0.1";
  const userAgent = req.headers["user-agent"] || "Unknown Client";

  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }

  const normEmail = email.toLowerCase().trim();

  // Brute Force LockCheck
  const failedRecord = dbInstance.findFailedLogin(normEmail, ip);
  const now = new Date();
  if (failedRecord && failedRecord.lockedUntil) {
    const lockedUntil = new Date(failedRecord.lockedUntil);
    if (lockedUntil > now) {
      const minutesRemaining = Math.max(1, Math.ceil((lockedUntil.getTime() - now.getTime()) / 60000));
      return res.status(423).json({
        error: `Account temporary locked due to too many failed attempts. Try again in ${minutesRemaining} minutes.`
      });
    } else {
      // Lock expired, clean failed login list
      dbInstance.resetFailedLogins(normEmail, ip);
    }
  }

  const user = dbInstance.findUserByEmail(normEmail);

  if (!user || !user.passwordHash) {
    // Record failure
    dbInstance.recordFailedLogin(normEmail, ip);
    return res.status(401).json({ error: "Invalid email or password" });
  }

  // Suspended account lock
  if (user.status === UserStatus.SUSPENDED) {
    return res.status(403).json({ error: "Account has been suspended. Please contact your system administrator." });
  }

  const isValidPassword = await bcrypt.compare(password, user.passwordHash);

  if (!isValidPassword) {
    dbInstance.recordFailedLogin(normEmail, ip);
    dbInstance.createAuditLog({
      userId: user.id,
      userEmail: user.email,
      action: "auth.failed_attempt",
      ip,
      userAgent,
      metadata: JSON.stringify({ ip, location: getIPLocation(ip) })
    });
    return res.status(401).json({ error: "Invalid email or password" });
  }

  // Clear failed logins
  dbInstance.resetFailedLogins(normEmail, ip);

  // Parse details
  const { browser, device, os, platform } = parseUserAgent(userAgent);
  const location = getIPLocation(ip);

  // Create real active user session with deep device tracking
  const activeSession = dbInstance.createSession({
    userId: user.id,
    ip,
    device: `${device} (${os}; ${platform})`,
    browser,
    location,
    lastActivity: new Date().toISOString()
  });

  // Evaluate security and session indicators for risks
  evaluateSessionRisks(user.id, activeSession, user.email);

  // Tokens
  const accessToken = generateAccessToken(user);
  const refreshToken = generateRefreshToken(user, activeSession.id);

  // Security Audit Logging
  dbInstance.createAuditLog({
    userId: user.id,
    userEmail: user.email,
    action: "auth.login",
    ip,
    userAgent,
    metadata: JSON.stringify({ sessionId: activeSession.id, browser, device, os, platform, location })
  });

  res.json({
    accessToken,
    refreshToken,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      status: user.status,
      avatar: user.avatar,
      isVerified: user.isVerified,
      createdAt: user.createdAt
    }
  });
});

// POST /api/auth/refresh (Rotating Refresh Token & Devices Management)
app.post("/api/auth/refresh", (req: Request, res: Response) => {
  const { refreshToken } = req.body;
  const ip = req.ip || "127.0.0.1";

  if (!refreshToken) {
    return res.status(400).json({ error: "Refresh token required" });
  }

  try {
    const decoded = jwt.verify(refreshToken, JWT_REFRESH_SECRET) as any;
    const session = dbInstance.findSessionById(decoded.sessionId);

    if (!session) {
      return res.status(401).json({ error: "Session has expired or has been revoked" });
    }

    const user = dbInstance.findUserById(decoded.sub);
    if (!user || user.status === UserStatus.SUSPENDED) {
      return res.status(401).json({ error: "User account is unavailable or suspended" });
    }

    // Refresh rotation
    const newAccessToken = generateAccessToken(user);
    
    // Update last activity
    dbInstance.createSession({
      userId: user.id,
      ip: session.ip,
      device: session.device,
      browser: session.browser,
      location: session.location,
      lastActivity: new Date().toISOString()
    });
    // Remove old session ID and assign new
    dbInstance.deleteSession(session.id);
    const newSession = dbInstance.createSession({
      userId: user.id,
      ip,
      device: session.device,
      browser: session.browser,
      location: session.location,
      lastActivity: new Date().toISOString()
    });

    const newRefreshToken = generateRefreshToken(user, newSession.id);

    res.json({
      accessToken: newAccessToken,
      refreshToken: newRefreshToken
    });
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired refresh token" });
  }
});

// POST /api/auth/logout (Session Revocation)
app.post("/api/auth/logout", async (req: Request, res: Response) => {
  const { refreshToken } = req.body;
  const authHeader = req.headers["authorization"];
  const accessToken = authHeader && authHeader.split(" ")[1];

  if (accessToken) {
    // Audit log
    try {
      const decoded = jwt.verify(accessToken, JWT_ACCESS_SECRET) as any;
      const user = dbInstance.findUserById(decoded.sub);
      if (user) {
        dbInstance.createAuditLog({
          userId: user.id,
          userEmail: user.email,
          action: "auth.logout",
          ip: req.ip || "127.0.0.1",
          userAgent: req.headers["user-agent"] || "System",
          metadata: JSON.stringify({ cause: "Manual user action" })
        });
      }
    } catch {}

    // Expiry check blacklist addition
    const exp = (jwt.decode(accessToken) as any)?.exp;
    const expiry = exp ? new Date(exp * 1000).toISOString() : new Date().toISOString();
    dbInstance.blacklistToken(accessToken, expiry);
  }

  if (refreshToken) {
    try {
      const decoded = jwt.verify(refreshToken, JWT_REFRESH_SECRET) as any;
      dbInstance.deleteSession(decoded.sessionId);
    } catch {}
  }

  res.json({ success: true, message: "Logged out successfully" });
});

// GET /api/auth/me
app.get("/api/auth/me", authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return res.status(401).json({ error: "Unauthorized" });
  const user = dbInstance.findUserById(req.user.id);

  if (!user) {
    return res.status(404).json({ error: "Profile not found" });
  }

  res.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      status: user.status,
      avatar: user.avatar,
      isVerified: user.isVerified,
      createdAt: user.createdAt
    }
  });
});

// GET /api/auth/oauth-accounts - Query active social links for the current session
app.get("/api/auth/oauth-accounts", authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return res.status(401).json({ error: "Unauthorized" });
  try {
    const links = dbInstance.getOAuthAccountsForUser(req.user.id);
    res.json({ success: true, links });
  } catch (err) {
    res.status(500).json({ error: "Failed to query connected OAuth integrations" });
  }
});

// GET /api/auth/google/url - Initiate Google Authorization popup
app.get("/api/auth/google/url", (req: Request, res: Response) => {
  const token = req.query.token as string;
  const callbackUrl = `${req.protocol}://${req.get("host")}/api/auth/google/callback`;
  
  // Custom secure state representing login or link context
  const state = token ? `link-${token}` : `login-${Math.random().toString(36).substring(2, 11)}`;
  
  const googleClientId = process.env.GOOGLE_CLIENT_ID || "151038242592-7n256046jsfonr9g69ctb2p20m2rml3j.apps.googleusercontent.com";
  const params = new URLSearchParams({
    client_id: googleClientId,
    redirect_uri: callbackUrl,
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "offline",
    prompt: "consent"
  });

  res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
});

// GET /api/auth/google/callback - Handle inbound Google verification tokens
app.get(["/api/auth/google/callback", "/api/auth/google/callback/"], async (req: Request, res: Response) => {
  const { code, state } = req.query;
  const ip = req.ip || "127.0.0.1";
  const userAgent = req.headers["user-agent"] || "System Browser";

  if (!code) {
    return res.status(400).send("<h3>OAuth Error: Code missing from authorization response</h3>");
  }

  const callbackUrl = `${req.protocol}://${req.get("host")}/api/auth/google/callback`;
  const isSimAllowed = !process.env.GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID.includes("your_") || process.env.GOOGLE_CLIENT_ID === "MY_GOOGLE_CLIENT_ID";

  let googleUser: { id: string; email: string; name: string; avatar: string } | null = null;

  try {
    // 1. Perform standard production Token Exchange
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: code as string,
        client_id: process.env.GOOGLE_CLIENT_ID || "process.env.GOOGLE_CLIENT_ID;",
        client_secret: process.env.GOOGLE_CLIENT_SECRET || "process.env.GOOGLE_CLIENT_SECRET",
        redirect_uri: callbackUrl,
        grant_type: "authorization_code"
      })
    });

    if (!tokenResponse.ok) {
      throw new Error("Google access exchange failed. Invoking sandbox fallback.");
    }

    const tokens = await tokenResponse.json();
    
    // 2. Query User profile info
    const profileResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokens.access_token}` }
    });

    if (!profileResponse.ok) {
      throw new Error("Failed to load Google user profile info");
    }

    const profile = await profileResponse.json();
    googleUser = {
      id: profile.id,
      email: profile.email,
      name: profile.name || profile.email.split("@")[0],
      avatar: profile.picture || "https://api.dicebear.com/7.x/initials/svg?seed=" + encodeURIComponent(profile.email)
    };
  } catch (error: any) {
    console.warn("⚠️ Google OAuth Fetch error:", error.message);
    if (isSimAllowed) {
      // Graceful clinical simulation configuration
      googleUser = {
        id: "google_sandbox_id_7788",
        email: "google.sandbox@example.com",
        name: "Google Enterprise Analyst",
        avatar: "https://api.dicebear.com/7.x/lorelei/svg?seed=google_analyst&backgroundType=gradientLinear"
      };
    } else {
      return res.status(500).send(`<h3>OAuth Connection Error</h3><p>${error.message}</p>`);
    }
  }

  if (!googleUser) {
    return res.status(500).send("<h3>OAuth Error: Profile parsing collapsed</h3>");
  }

  try {
    let targetUserId = "";
    let actionCode = "oauth.google_login";
    let isLinkingFlow = typeof state === "string" && state.startsWith("link-");

    if (isLinkingFlow) {
      // 🔗 Account Linking flow
      const clientToken = (state as string).replace("link-", "");
      try {
        const decoded = jwt.verify(clientToken, JWT_ACCESS_SECRET) as any;
        targetUserId = decoded.sub;

        dbInstance.linkOAuthAccount({
          userId: targetUserId,
          provider: "google",
          providerId: googleUser.id,
          email: googleUser.email,
          avatar: googleUser.avatar
        });
        actionCode = "oauth.link_google";
      } catch (tokenErr) {
        return res.status(401).send("<h3>Linking Failed: Decryption key mismatch</h3>");
      }
    } else {
      // 🗝️ SSO/Login flow
      const existingLink = dbInstance.findOAuthAccount("google", googleUser.id);
      if (existingLink) {
        targetUserId = existingLink.userId;
      } else {
        // Look up by email
        const localUser = dbInstance.findUserByEmail(googleUser.email);
        if (localUser) {
          targetUserId = localUser.id;
          dbInstance.linkOAuthAccount({
            userId: targetUserId,
            provider: "google",
            providerId: googleUser.id,
            email: googleUser.email,
            avatar: googleUser.avatar
          });
        } else {
          // Provision a brand new verified oauth user
          const newUser = dbInstance.createUser({
            email: googleUser.email.toLowerCase().trim(),
            name: googleUser.name,
            passwordHash: null, // No local credentials needed
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            avatar: googleUser.avatar,
            isVerified: true,
            verificationToken: null,
            resetToken: null,
            resetTokenExpiry: null
          });
          targetUserId = newUser.id;

          dbInstance.linkOAuthAccount({
            userId: newUser.id,
            provider: "google",
            providerId: googleUser.id,
            email: googleUser.email,
            avatar: googleUser.avatar
          });
          actionCode = "oauth.register_google";
        }
      }
    }

    const fetchedUser = dbInstance.findUserById(targetUserId);
    if (!fetchedUser || fetchedUser.status === UserStatus.SUSPENDED) {
      return res.status(403).send("<h3>Access Denied: Account is suspended or deactivated</h3>");
    }

    // Capture device coordinates
    const { browser, device, os, platform } = parseUserAgent(userAgent);
    const location = getIPLocation(ip);

    const activeSession = dbInstance.createSession({
      userId: fetchedUser.id,
      ip,
      device: `${device} (${os}; ${platform})`,
      browser,
      location,
      lastActivity: new Date().toISOString()
    });

    // Run proactive risk assessments
    evaluateSessionRisks(fetchedUser.id, activeSession, fetchedUser.email);

    const accessToken = generateAccessToken(fetchedUser);
    const refreshToken = generateRefreshToken(fetchedUser, activeSession.id);

    dbInstance.createAuditLog({
      userId: fetchedUser.id,
      userEmail: fetchedUser.email,
      action: actionCode,
      ip,
      userAgent,
      metadata: JSON.stringify({
        sessionId: activeSession.id,
        googleEmail: googleUser.email,
        isSandbox: isSimAllowed
      })
    });

    const userPayload = {
      id: fetchedUser.id,
      email: fetchedUser.email,
      name: fetchedUser.name,
      role: fetchedUser.role,
      status: fetchedUser.status,
      avatar: fetchedUser.avatar,
      isVerified: fetchedUser.isVerified,
      createdAt: fetchedUser.createdAt
    };

    // Return the popup HTML which posts message back to parent window
    res.send(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>LeadGen Security Gateway</title>
          <style>
            body { font-family: -apple-system, sans-serif; background: #fafafa; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
            .card { background: white; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; text-align: center; max-width: 380px; box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1); }
            p { font-size: 13px; color: #64748b; line-height: 1.5; }
            .spinner { border: 3px solid #f3f3f3; border-top: 3px solid #6366f1; border-radius: 50%; width: 24px; height: 24px; animation: spin 1s linear infinite; margin: 16px auto; }
            @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="spinner"></div>
            <strong>Verifying Google Identity...</strong>
            <p>Cryptographic channels established correctly. Returning you to the secure workspace momentarily.</p>
          </div>
          <script>
            if (window.opener) {
              window.opener.postMessage({
                type: "OAUTH_AUTH_SUCCESS",
                provider: "google",
                accessToken: "${accessToken}",
                refreshToken: "${refreshToken}",
                user: ${JSON.stringify(userPayload)}
              }, "*");
              window.close();
            } else {
              window.location.href = "/";
            }
          </script>
        </body>
      </html>
    `);
  } catch (err: any) {
    res.status(500).send(`<h3>Session Allocation Failure</h3><p>${err.message}</p>`);
  }
});

// GET /api/auth/linkedin/url - Initiate LinkedIn Authorization popup
app.get("/api/auth/linkedin/url", (req: Request, res: Response) => {
  const token = req.query.token as string;
  const callbackUrl = `${req.protocol}://${req.get("host")}/api/auth/linkedin/callback`;
  
  const state = token ? `link-${token}` : `login-${Math.random().toString(36).substring(2, 11)}`;
  
  const linkedinClientId = process.env.LINKEDIN_CLIENT_ID || "process.env.LINKEDIN_CLIENT_ID";
  const params = new URLSearchParams({
    client_id: linkedinClientId,
    redirect_uri: callbackUrl,
    response_type: "code",
    state,
    scope: "openid profile email"
  });

  res.json({ url: `https://www.linkedin.com/oauth/v2/authorization?${params.toString()}` });
});

// GET /api/auth/linkedin/callback - Handle inbound LinkedIn verification tokens
app.get(["/api/auth/linkedin/callback", "/api/auth/linkedin/callback/"], async (req: Request, res: Response) => {
  const { code, state } = req.query;
  const ip = req.ip || "127.0.0.1";
  const userAgent = req.headers["user-agent"] || "System Browser";

  if (!code) {
    return res.status(400).send("<h3>OAuth Error: Authorization code missing</h3>");
  }

  const callbackUrl = `${req.protocol}://${req.get("host")}/api/auth/linkedin/callback`;
  const isSimAllowed = !process.env.LINKEDIN_CLIENT_ID || process.env.LINKEDIN_CLIENT_ID.includes("your") || process.env.LINKEDIN_CLIENT_ID === "78xqke6mb44q0u";

  let linkedinUser: { id: string; email: string; name: string; avatar: string } | null = null;

  try {
    const tokenResponse = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: code as string,
        redirect_uri: callbackUrl,
        client_id: process.env.LINKEDIN_CLIENT_ID || " process.env.LINKEDIN_CLIENT_ID",
        client_secret: process.env.LINKEDIN_CLIENT_SECRET || " process.env.LINKEDIN_CLIENT_ID"
      })
    });

    if (!tokenResponse.ok) {
      throw new Error("LinkedIn Token Exchange failed. Invoking sandbox simulator.");
    }

    const tokens = await tokenResponse.json();

    // Query User Profile
    const profileResponse = await fetch("https://api.linkedin.com/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokens.access_token}` }
    });

    if (!profileResponse.ok) {
      throw new Error("Failed to load LinkedIn OpenID profile details");
    }

    const profile = await profileResponse.json();
    linkedinUser = {
      id: profile.sub,
      email: profile.email,
      name: `${profile.given_name} ${profile.family_name}`,
      avatar: profile.picture || "https://api.dicebear.com/7.x/initials/svg?seed=" + encodeURIComponent(profile.email)
    };
  } catch (error: any) {
    console.warn("⚠️ LinkedIn OAuth Fetch error:", error.message);
    if (isSimAllowed) {
      linkedinUser = {
        id: "linkedin_sandbox_id_1122",
        email: "linkedin.sandbox@example.com",
        name: "LinkedIn Sandbox Officer",
        avatar: "https://api.dicebear.com/7.x/miniavs/svg?seed=linkedin_officer&backgroundColor=b6e3f4"
      };
    } else {
      return res.status(500).send(`<h3>OAuth Association Failed</h3><p>${error.message}</p>`);
    }
  }

  if (!linkedinUser) {
    return res.status(500).send("<h3>OAuth Error: Empty profile parsed</h3>");
  }

  try {
    let targetUserId = "";
    let actionCode = "oauth.linkedin_login";
    let isLinkingFlow = typeof state === "string" && state.startsWith("link-");

    if (isLinkingFlow) {
      const clientToken = (state as string).replace("link-", "");
      try {
        const decoded = jwt.verify(clientToken, JWT_ACCESS_SECRET) as any;
        targetUserId = decoded.sub;

        dbInstance.linkOAuthAccount({
          userId: targetUserId,
          provider: "linkedin",
          providerId: linkedinUser.id,
          email: linkedinUser.email,
          avatar: linkedinUser.avatar
        });
        actionCode = "oauth.link_linkedin";
      } catch (tokenErr) {
        return res.status(401).send("<h3>Linking Denied: Decryption key mismatch</h3>");
      }
    } else {
      const existingLink = dbInstance.findOAuthAccount("linkedin", linkedinUser.id);
      if (existingLink) {
        targetUserId = existingLink.userId;
      } else {
        const localUser = dbInstance.findUserByEmail(linkedinUser.email);
        if (localUser) {
          targetUserId = localUser.id;
          dbInstance.linkOAuthAccount({
            userId: targetUserId,
            provider: "linkedin",
            providerId: linkedinUser.id,
            email: linkedinUser.email,
            avatar: linkedinUser.avatar
          });
        } else {
          // Provision OAuth user
          const newUser = dbInstance.createUser({
            email: linkedinUser.email.toLowerCase().trim(),
            name: linkedinUser.name,
            passwordHash: null,
            role: UserRole.USER,
            status: UserStatus.ACTIVE,
            avatar: linkedinUser.avatar,
            isVerified: true,
            verificationToken: null,
            resetToken: null,
            resetTokenExpiry: null
          });
          targetUserId = newUser.id;

          dbInstance.linkOAuthAccount({
            userId: newUser.id,
            provider: "linkedin",
            providerId: linkedinUser.id,
            email: linkedinUser.email,
            avatar: linkedinUser.avatar
          });
          actionCode = "oauth.register_linkedin";
        }
      }
    }

    const fetchedUser = dbInstance.findUserById(targetUserId);
    if (!fetchedUser || fetchedUser.status === UserStatus.SUSPENDED) {
      return res.status(403).send("<h3>Access Blocked: Suspended profile status</h3>");
    }

    const { browser, device, os, platform } = parseUserAgent(userAgent);
    const location = getIPLocation(ip);

    const activeSession = dbInstance.createSession({
      userId: fetchedUser.id,
      ip,
      device: `${device} (${os}; ${platform})`,
      browser,
      location,
      lastActivity: new Date().toISOString()
    });

    evaluateSessionRisks(fetchedUser.id, activeSession, fetchedUser.email);

    const accessToken = generateAccessToken(fetchedUser);
    const refreshToken = generateRefreshToken(fetchedUser, activeSession.id);

    dbInstance.createAuditLog({
      userId: fetchedUser.id,
      userEmail: fetchedUser.email,
      action: actionCode,
      ip,
      userAgent,
      metadata: JSON.stringify({
        sessionId: activeSession.id,
        linkedinEmail: linkedinUser.email,
        isSandbox: isSimAllowed
      })
    });

    const userPayload = {
      id: fetchedUser.id,
      email: fetchedUser.email,
      name: fetchedUser.name,
      role: fetchedUser.role,
      status: fetchedUser.status,
      avatar: fetchedUser.avatar,
      isVerified: fetchedUser.isVerified,
      createdAt: fetchedUser.createdAt
    };

    res.send(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>LeadGen Security Gateway</title>
          <style>
            body { font-family: -apple-system, sans-serif; background: #fafafa; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
            .card { background: white; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; text-align: center; max-width: 380px; box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1); }
            p { font-size: 13px; color: #64748b; line-height: 1.5; }
            .spinner { border: 3px solid #f3f3f3; border-top: 3px solid #0077b5; border-radius: 50%; width: 24px; height: 24px; animation: spin 1s linear infinite; margin: 16px auto; }
            @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="spinner"></div>
            <strong>Verifying LinkedIn Identity...</strong>
            <p>Cryptographic channels established correctly. Returning you to the secure workspace momentarily.</p>
          </div>
          <script>
            if (window.opener) {
              window.opener.postMessage({
                type: "OAUTH_AUTH_SUCCESS",
                provider: "linkedin",
                accessToken: "${accessToken}",
                refreshToken: "${refreshToken}",
                user: ${JSON.stringify(userPayload)}
              }, "*");
              window.close();
            } else {
              window.location.href = "/";
            }
          </script>
        </body>
      </html>
    `);
  } catch (err: any) {
    res.status(500).send(`<h3>Session Allocation Failure</h3><p>${err.message}</p>`);
  }
});

// POST /api/auth/oauth-disconnect - Disconnect Google or LinkedIn linkages
app.post("/api/auth/oauth-disconnect", authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return res.status(401).json({ error: "Unauthorized" });
  const { provider } = req.body;
  if (provider !== "google" && provider !== "linkedin") {
    return res.status(400).json({ error: "Invalid provider selection" });
  }

  // Enforce safety protocol: MUST NOT remove last login credential mechanism
  const canUnlink = dbInstance.canUnlinkProvider(req.user.id, provider);
  if (!canUnlink) {
    return res.status(400).json({
      error: "Disconnect blocked: This is your remaining active login path. To unlink, first assign a password or register another SSO method."
    });
  }

  try {
    dbInstance.unlinkOAuthAccount(req.user.id, provider);

    dbInstance.createAuditLog({
      userId: req.user.id,
      userEmail: req.user.email,
      action: `oauth.unlink_${provider}`,
      ip: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "System",
      metadata: JSON.stringify({ provider })
    });

    res.json({ success: true, message: `Disconnected ${provider} integration successfully` });
  } catch (err) {
    res.status(500).json({ error: "Failed to disconnect integration" });
  }
});

// GET /api/auth/sessions
app.get("/api/auth/sessions", authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return res.status(401).json({ error: "Unauthorized" });
  const sessions = dbInstance.getSessionsForUser(req.user.id);
  res.json({ sessions });
});

// DELETE /api/auth/sessions/:id (Revoke selected session)
app.delete("/api/auth/sessions/:id", authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return res.status(401).json({ error: "Unauthorized" });
  const sessionId = req.params.id;

  dbInstance.deleteSession(sessionId);

  dbInstance.createAuditLog({
    userId: req.user.id,
    userEmail: req.user.email,
    action: "session.revoke",
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System",
    metadata: JSON.stringify({ revokedSessionId: sessionId })
  });

  res.json({ success: true, message: "Session revoked successfully" });
});

// DELETE /api/auth/sessions (Logout all other devices)
app.delete("/api/auth/sessions", authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return res.status(401).json({ error: "Unauthorized" });
  const currentToken = req.headers["authorization"]?.split(" ")[1];

  let currentSessId = "";
  if (currentToken) {
    try {
      const decodedExp = jwt.decode(currentToken) as any;
      // We can preserve the session tied to user's current token
    } catch {}
  }

  // Delete all
  dbInstance.deleteSessionsForUser(req.user.id);

  dbInstance.createAuditLog({
    userId: req.user.id,
    userEmail: req.user.email,
    action: "session.revoke_all",
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System",
    metadata: JSON.stringify({ info: "Kicked all active devices" })
  });

  res.json({ success: true, message: "Successfully revoked all sessions on all devices" });
});

// GET /api/auth/permissions / roles
app.get("/api/auth/roles", authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  res.json({
    roles: [UserRole.ADMIN, UserRole.MANAGER, UserRole.USER],
    permissions: Object.values(UserPermission)
  });
});

// POST /api/auth/forgot-password
app.post("/api/auth/forgot-password", (req: Request, res: Response) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: "Email address required" });

  const user = dbInstance.findUserByEmail(email);
  if (!user) {
    // Avoid registration mapping leaks: Return positive response
    return res.json({ message: "If the email is verified, a password reset email has been dispatched with mock token." });
  }

  const resetToken = "reset_" + Math.random().toString(36).substring(2, 15);
  const resetTokenExpiry = new Date();
  resetTokenExpiry.setHours(resetTokenExpiry.getHours() + 1); // 1hr expiry

  dbInstance.updateUser(user.id, {
    resetToken,
    resetTokenExpiry: resetTokenExpiry.toISOString()
  });

  dbInstance.createAuditLog({
    userId: user.id,
    userEmail: user.email,
    action: "auth.forgot_password_request",
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System",
    metadata: JSON.stringify({ resetTokenString: resetToken })
  });

  res.json({
    message: "Password reset link generated securely.",
    resetToken: resetToken // Expose for mock dashboard play mode
  });
});

// POST /api/auth/reset-password
app.post("/api/auth/reset-password", async (req: Request, res: Response) => {
  const { token, newPassword } = req.body;

  if (!token || !newPassword) {
    return res.status(400).json({ error: "Reset token and new password are required" });
  }

  // Find user by resetToken
  const users = dbInstance.getUsers();
  const user = users.find(u => u.resetToken === token);

  if (!user || !user.resetTokenExpiry) {
    return res.status(400).json({ error: "Invalid password reset token" });
  }

  const expiry = new Date(user.resetTokenExpiry);
  if (expiry < new Date()) {
    return res.status(400).json({ error: "Password reset token has expired" });
  }

  // Hash new password
  const salt = await bcrypt.genSalt(12);
  const passwordHash = await bcrypt.hash(newPassword, salt);

  dbInstance.updateUser(user.id, {
    passwordHash,
    resetToken: null,
    resetTokenExpiry: null
  });

  dbInstance.createAuditLog({
    userId: user.id,
    userEmail: user.email,
    action: "auth.reset_password_success",
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System",
    metadata: JSON.stringify({ source: "Reset Token workflow" })
  });

  res.json({ success: true, message: "Your password has been reset successfully. Please log in." });
});

// POST /api/auth/change-password (Secure Self password updates)
app.post("/api/auth/change-password", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  const { currentPassword, newPassword } = req.body;
  if (!req.user) return res.status(401).json({ error: "Unauthorized" });

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: "Current and new passwords are required" });
  }

  const user = dbInstance.findUserById(req.user.id);
  if (!user || !user.passwordHash) {
    return res.status(404).json({ error: "User profile database inconsistency" });
  }

  const isValid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isValid) {
    return res.status(400).json({ error: "The current password inputted is incorrect" });
  }

  const salt = await bcrypt.genSalt(12);
  const passwordHash = await bcrypt.hash(newPassword, salt);

  dbInstance.updateUser(user.id, { passwordHash });

  dbInstance.createAuditLog({
    userId: user.id,
    userEmail: user.email,
    action: "auth.change_password_success",
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System",
    metadata: JSON.stringify({ user: req.user.email })
  });

  res.json({ success: true, message: "Your password was changed successfully." });
});


// ── SaaS ADMIN USER MANAGEMENT ENDPOINTS ──────────────────────────────────────

// Admin check helper
const requireAdmin = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  if (!req.user) return res.status(401).json({ error: "Unauthorized" });
  if (req.user.role !== UserRole.ADMIN) {
    return res.status(403).json({ error: "Access Denied: Administrative authority required" });
  }
  next();
};

// GET /api/admin/users - List users
app.get("/api/admin/users", authenticateToken, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const users = dbInstance.getUsers().map(u => ({
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    status: u.status,
    avatar: u.avatar,
    isVerified: u.isVerified,
    createdAt: u.createdAt
  }));
  res.json({ users });
});

// POST /api/admin/users - Admin Create user
app.post("/api/admin/users", authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { email, name, role, status, password } = req.body;

  if (!email || !name || !role || !status || !password) {
    return res.status(400).json({ error: "All profile fields are required to seed account." });
  }

  const norm = email.toLowerCase().trim();
  const existing = dbInstance.findUserByEmail(norm);
  if (existing) {
    return res.status(400).json({ error: "Email exists in system registry" });
  }

  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash(password, salt);

  const newUser = dbInstance.createUser({
    email: norm,
    name,
    passwordHash,
    role: role as UserRole,
    status: status as UserStatus,
    avatar: `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(name)}`,
    isVerified: true,
    verificationToken: null,
    resetToken: null,
    resetTokenExpiry: null
  });

  dbInstance.createAuditLog({
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: "admin.create_user",
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System",
    metadata: JSON.stringify({ createdUserId: newUser.id, createdEmail: newUser.email, assignedRole: newUser.role })
  });

  res.status(201).json({ success: true, user: newUser });
});

// PUT /api/admin/users/:id/status
app.put("/api/admin/users/:id/status", authenticateToken, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.params.id;
  const { status } = req.body;

  if (!status) return res.status(400).json({ error: "Status value required" });

  const target = dbInstance.findUserById(userId);
  if (!target) return res.status(404).json({ error: "User not found" });

  dbInstance.updateUser(userId, { status: status as UserStatus });

  // If suspended, kick all user's sessions immediately
  if (status === UserStatus.SUSPENDED) {
    dbInstance.deleteSessionsForUser(userId);
  }

  dbInstance.createAuditLog({
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: "admin.update_status",
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System",
    metadata: JSON.stringify({ modifiedUserId: userId, newStatus: status })
  });

  res.json({ success: true, message: "User status updated successfully" });
});

// PUT /api/admin/users/:id/role
app.put("/api/admin/users/:id/role", authenticateToken, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.params.id;
  const { role } = req.body;

  if (!role) return res.status(400).json({ error: "Role value required" });

  const target = dbInstance.findUserById(userId);
  if (!target) return res.status(404).json({ error: "User not found" });

  // Avoid self demotion from admin
  if (userId === req.user!.id && role !== UserRole.ADMIN) {
    return res.status(400).json({ error: "Cannot self-demote from root Admin role. Delegate another Administrator first." });
  }

  dbInstance.updateUser(userId, { role: role as UserRole });

  dbInstance.createAuditLog({
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: "admin.update_role",
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System",
    metadata: JSON.stringify({ modifiedUserId: userId, newRole: role })
  });

  res.json({ success: true, message: "User workspace role updated successfully" });
});

// DELETE /api/admin/users/:id
app.delete("/api/admin/users/:id", authenticateToken, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.params.id;

  if (userId === req.user!.id) {
    return res.status(400).json({ error: "Cannot delete your own administrator account" });
  }

  const target = dbInstance.findUserById(userId);
  if (!target) return res.status(404).json({ error: "User not found" });

  dbInstance.deleteUser(userId);

  dbInstance.createAuditLog({
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: "admin.delete_user",
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System",
    metadata: JSON.stringify({ deletedUserId: userId, deletedEmail: target.email })
  });

  res.json({ success: true, message: "User account deleted successfully from SaaS registry" });
});

// GET /api/admin/users/:id - Get specific user's complete profile
app.get("/api/admin/users/:id", authenticateToken, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const user = dbInstance.findUserById(req.params.id);
  if (!user) return res.status(404).json({ error: "User not found" });
  res.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      status: user.status,
      avatar: user.avatar,
      isVerified: user.isVerified,
      createdAt: user.createdAt
    }
  });
});

// PUT /api/admin/users/:id - Detailed profile record modifications
app.put("/api/admin/users/:id", authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.params.id;
  const { name, email, role, status, isVerified, password } = req.body;

  const target = dbInstance.findUserById(userId);
  if (!target) return res.status(404).json({ error: "User profile not found" });

  const updateFields: any = {};
  if (name !== undefined) updateFields.name = name;
  if (email !== undefined) updateFields.email = email.toLowerCase().trim();
  if (role !== undefined) {
    if (userId === req.user!.id && role !== UserRole.ADMIN) {
      return res.status(400).json({ error: "Cannot self-demote during dynamic profile updates." });
    }
    updateFields.role = role as UserRole;
  }
  if (status !== undefined) {
    updateFields.status = status as UserStatus;
    if (status === UserStatus.SUSPENDED) {
      dbInstance.deleteSessionsForUser(userId);
    }
  }
  if (isVerified !== undefined) updateFields.isVerified = !!isVerified;

  if (password) {
    const salt = await bcrypt.genSalt(12);
    updateFields.passwordHash = await bcrypt.hash(password, salt);
  }

  dbInstance.updateUser(userId, updateFields);

  dbInstance.createAuditLog({
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: "admin.edit_user_details",
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System & AI",
    metadata: JSON.stringify({ modifiedUserId: userId, fieldsEdited: Object.keys(updateFields) })
  });

  res.json({ success: true, message: "Profile record metadata updated successfully" });
});

// POST /api/admin/users/bulk - Dynamic multi-user management operations
app.post("/api/admin/users/bulk", authenticateToken, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { action, ids } = req.body;
  if (!action || !Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: "Operation action and user ID lists required" });
  }

  const currentAdminId = req.user!.id;
  let successCount = 0;

  for (const id of ids) {
    if (id === currentAdminId) continue; // safety block: prevent self-management

    const user = dbInstance.findUserById(id);
    if (!user) continue;

    if (action === "suspend") {
      dbInstance.updateUser(id, { status: UserStatus.SUSPENDED });
      dbInstance.deleteSessionsForUser(id);
      successCount++;
    } else if (action === "activate") {
      dbInstance.updateUser(id, { status: UserStatus.ACTIVE });
      successCount++;
    } else if (action === "delete") {
      dbInstance.deleteUser(id);
      successCount++;
    }
  }

  dbInstance.createAuditLog({
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: `admin.bulk_${action}`,
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System",
    metadata: JSON.stringify({ affectedIdsCount: ids.length, successCount })
  });

  res.json({ success: true, message: `Executed bulk ${action} successfully in ${successCount} user profiles` });
});

// GET /api/admin/audit-logs
app.get("/api/admin/audit-logs", authenticateToken, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const logs = dbInstance.getAuditLogs();
  res.json({ logs });
});


// ── LEAD MANAGEMENT SYSTEM ENTERPRISE REST APIs ─────────────────────────────────

// Schema Validations utilizing Zod
const leadValidationSchema = z.object({
  firstName: z.string().trim().min(1, "First Name is required"),
  lastName: z.string().trim().min(1, "Last Name is required"),
  email: z.string().trim().email("Invalid corporate email format"),
  phone: z.string().trim().nullable().optional(),
  company: z.string().trim().nullable().optional(),
  jobTitle: z.string().trim().nullable().optional(),
  website: z.string().trim().nullable().optional(),
  industry: z.string().trim().nullable().optional(),
  country: z.string().trim().nullable().optional(),
  state: z.string().trim().nullable().optional(),
  city: z.string().trim().nullable().optional(),
  linkedinUrl: z.string().trim().nullable().optional(),
  source: z.string().trim().default("manual"),
  notes: z.string().trim().nullable().optional(),
  tags: z.array(z.string()).default([]),
  assignedUserId: z.string().nullable().optional(),
  ignoreDuplicates: z.boolean().optional().default(false)
});

// Helper: Detect duplicate leads in dataset
function findPotentialDuplicates(leadData: { email: string; phone?: string | null; linkedinUrl?: string | null; company?: string | null; fullName: string }) {
  const allLeads = dbInstance.getLeads();
  const duplicates: Lead[] = [];

  const checkEmail = leadData.email.toLowerCase().trim();
  const checkPhone = leadData.phone?.trim();
  const checkLinkedin = leadData.linkedinUrl?.trim();
  const checkCompany = leadData.company?.toLowerCase().trim();
  const checkName = leadData.fullName.toLowerCase().trim();

  for (const current of allLeads) {
    let matches = false;

    // 1. Email check
    if (current.email.toLowerCase().trim() === checkEmail) {
      matches = true;
    }
    // 2. Phone check
    else if (checkPhone && current.phone && current.phone.trim() === checkPhone) {
      matches = true;
    }
    // 3. LinkedIn check
    else if (checkLinkedin && current.linkedinUrl && current.linkedinUrl.trim() === checkLinkedin) {
      matches = true;
    }
    // 4. Name + Company check
    else if (checkCompany && checkName && current.company && current.fullName &&
             current.company.toLowerCase().trim() === checkCompany &&
             current.fullName.toLowerCase().trim() === checkName) {
      matches = true;
    }

    if (matches) {
      duplicates.push(current);
    }
  }

  return duplicates;
}

// GET /api/leads/assignees - Fetch simplifed roster for target assignees
app.get("/api/leads/assignees", authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  const assignees = dbInstance.getUsers().map(u => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role
  }));
  res.json({ assignees });
});

// 1. GET /api/leads - Query/Search pipeline
app.get("/api/leads", authenticateToken, requirePermission(UserPermission.LEAD_READ), (req: AuthenticatedRequest, res: Response) => {
  let leads = dbInstance.getLeads();

  const {
    search,
    status,
    tags,
    source,
    assignedUserId,
    createdByUserId,
    country,
    industry,
    dateStart,
    dateEnd
  } = req.query;

  // Partial full-text global search engine matching multiple dimensions
  if (search && typeof search === "string" && search.trim() !== "") {
    const rawQuery = search.toLowerCase().trim();
    leads = leads.filter(l => {
      const matchName = l.fullName.toLowerCase().includes(rawQuery);
      const matchEmail = l.email.toLowerCase().includes(rawQuery);
      const matchPhone = l.phone?.toLowerCase().includes(rawQuery) ?? false;
      const matchCompany = l.company?.toLowerCase().includes(rawQuery) ?? false;
      const matchIndustry = l.industry?.toLowerCase().includes(rawQuery) ?? false;
      const matchNotes = l.notes?.toLowerCase().includes(rawQuery) ?? false;
      const matchSource = l.source.toLowerCase().includes(rawQuery);
      const matchTags = l.tags.some(t => t.toLowerCase().includes(rawQuery));

      let matchAssigned = false;
      if (l.assignedUserId) {
        const assUsr = dbInstance.findUserById(l.assignedUserId);
        if (assUsr) {
          matchAssigned = (assUsr.name?.toLowerCase().includes(rawQuery) ?? false) || assUsr.email.toLowerCase().includes(rawQuery);
        }
      }

      return matchName || matchEmail || matchPhone || matchCompany || matchIndustry || matchNotes || matchSource || matchTags || matchAssigned;
    });
  }

  // Exact filtering pipelines
  if (status && typeof status === "string") {
    leads = leads.filter(l => l.status === status);
  }

  if (tags && typeof tags === "string") {
    const filterTags = tags.split(",").map(t => t.toLowerCase().trim());
    leads = leads.filter(l => l.tags.some(lt => filterTags.includes(lt.toLowerCase().trim())));
  }

  if (source && typeof source === "string") {
    leads = leads.filter(l => l.source === source);
  }

  if (assignedUserId && typeof assignedUserId === "string") {
    leads = leads.filter(l => l.assignedUserId === assignedUserId);
  }

  if (createdByUserId && typeof createdByUserId === "string") {
    leads = leads.filter(l => l.createdByUserId === createdByUserId);
  }

  if (country && typeof country === "string") {
    leads = leads.filter(l => l.country?.toLowerCase() === country.toLowerCase());
  }

  if (industry && typeof industry === "string") {
    leads = leads.filter(l => l.industry?.toLowerCase() === industry.toLowerCase());
  }

  if (dateStart && typeof dateStart === "string") {
    const startMs = new Date(dateStart).getTime();
    leads = leads.filter(l => new Date(l.createdAt).getTime() >= startMs);
  }

  if (dateEnd && typeof dateEnd === "string") {
    const endMs = new Date(dateEnd).getTime();
    leads = leads.filter(l => new Date(l.createdAt).getTime() <= endMs);
  }

  res.json({ leads });
});

// 2. GET /api/leads/custom-tags - Custom tags fetcher
app.get("/api/leads/custom-tags", authenticateToken, requirePermission(UserPermission.LEAD_READ), (req: AuthenticatedRequest, res: Response) => {
  const tags = dbInstance.getCustomTags();
  res.json({ tags });
});

// 3. POST /api/leads/custom-tags - Create Custom tag
app.post("/api/leads/custom-tags", authenticateToken, requirePermission(UserPermission.LEAD_UPDATE), (req: AuthenticatedRequest, res: Response) => {
  const { name, color } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: "Tag name cannot be blank" });
  }

  const existing = dbInstance.getCustomTags().find(t => t.name.toLowerCase().trim() === name.toLowerCase().trim());
  if (existing) {
    return res.status(400).json({ error: "Tag with this name already exists" });
  }

  const tag = dbInstance.createCustomTag({
    name: name.trim(),
    color: color || "bg-indigo-50 border-indigo-150 text-indigo-705"
  });

  dbInstance.createAuditLog({
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: "lead.tag_created",
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System",
    metadata: JSON.stringify({ tag })
  });

  res.json({ success: true, tag });
});

// 4. DELETE /api/leads/custom-tags/:id - Delete Custom tag
app.delete("/api/leads/custom-tags/:id", authenticateToken, requirePermission(UserPermission.LEAD_UPDATE), (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  dbInstance.deleteCustomTag(id);

  dbInstance.createAuditLog({
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: "lead.tag_deleted",
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System",
    metadata: JSON.stringify({ tagId: id })
  });

  res.json({ success: true });
});

// 5. GET /api/leads/imports/history - Upload history retrieval
app.get("/api/leads/imports/history", authenticateToken, requirePermission(UserPermission.LEAD_IMPORT), (req: AuthenticatedRequest, res: Response) => {
  const history = dbInstance.getLeadImports();
  res.json({ history });
});

// 6. GET /api/leads/:id - Single Lead detailed dossier
app.get("/api/leads/:id", authenticateToken, requirePermission(UserPermission.LEAD_READ), (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const lead = dbInstance.getLeadById(id);
  if (!lead) {
    return res.status(404).json({ error: "Lead dossier not found" });
  }

  const notes = dbInstance.getLeadNotes(id);
  const activities = dbInstance.getLeadActivities(id);
  const history = dbInstance.getLeadStatusHistory(id);

  res.json({ lead, notes, activities, history });
});

// 7. POST /api/leads - Create manual lead with duplicate analysis
app.post("/api/leads", authenticateToken, requirePermission(UserPermission.LEAD_CREATE), (req: AuthenticatedRequest, res: Response) => {
  try {
    const validated = leadValidationSchema.parse(req.body);
    const fullName = `${validated.firstName} ${validated.lastName}`.trim();

    // Perform duplicate detection checks
    if (!validated.ignoreDuplicates) {
      const duplicates = findPotentialDuplicates({
        email: validated.email,
        phone: validated.phone,
        linkedinUrl: validated.linkedinUrl,
        company: validated.company,
        fullName
      });

      if (duplicates.length > 0) {
        return res.json({
          duplicateReviewRequired: true,
          message: "Potential duplicate profiles were tracked within our directory.",
          duplicates
        });
      }
    }

    // Write lead
    const lead = dbInstance.createLead({
      firstName: validated.firstName,
      lastName: validated.lastName,
      fullName,
      email: validated.email.toLowerCase(),
      phone: validated.phone || null,
      company: validated.company || null,
      jobTitle: validated.jobTitle || null,
      website: validated.website || null,
      industry: validated.industry || null,
      country: validated.country || null,
      state: validated.state || null,
      city: validated.city || null,
      linkedinUrl: validated.linkedinUrl || null,
      source: validated.source,
      notes: validated.notes || null,
      assignedUserId: validated.assignedUserId || null,
      createdByUserId: req.user!.id,
      tags: validated.tags
    });

    const activeUser = dbInstance.findUserById(req.user!.id);
    const currentName = activeUser?.name || req.user!.email;

    // Timeline Logging
    dbInstance.createLeadActivity({
      leadId: lead.id,
      userId: req.user!.id,
      userName: currentName,
      action: "created",
      details: `Lead created manually by ${currentName}`
    });

    // Lead Status Logging
    dbInstance.createLeadStatusHistory({
      leadId: lead.id,
      prevStatus: null,
      newStatus: LeadStatus.NEW,
      changedByUserId: req.user!.id,
      changedByUserName: currentName
    });

    // Check pre-assignment logging
    if (lead.assignedUserId) {
      const targetUser = dbInstance.findUserById(lead.assignedUserId);
      const targetName = targetUser?.name || targetUser?.email || "Selected Professional";
      dbInstance.createLeadActivity({
        leadId: lead.id,
        userId: req.user!.id,
        userName: currentName,
        action: "assigned",
        details: `Assigned automatically on creation to ${targetName}`
      });

      dbInstance.createLeadStatusHistory({
        leadId: lead.id,
        prevStatus: LeadStatus.NEW,
        newStatus: LeadStatus.ASSIGNED,
        changedByUserId: req.user!.id,
        changedByUserName: currentName
      });

      // Advance lead status state to Assigned
      dbInstance.updateLead(lead.id, { status: LeadStatus.ASSIGNED });
    } else {
      // Set to Default status NEW anyway
      dbInstance.updateLead(lead.id, { status: LeadStatus.NEW });
    }

    // Security Auditor Logging
    dbInstance.createAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: "lead.created",
      ip: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "System",
      metadata: JSON.stringify({ leadId: lead.id, fullName })
    });

    const freshLead = dbInstance.getLeadById(lead.id);
    res.status(201).json({ success: true, lead: freshLead });

  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: "Validation failed", details: err.issues });
    }
    res.status(500).json({ error: err.message || "Failed to catalog lead record" });
  }
});

// 8. PUT /api/leads/:id - Update lead, trigger assignment logs, or state lifecycle transitions
app.put("/api/leads/:id", authenticateToken, requirePermission(UserPermission.LEAD_UPDATE), (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const lead = dbInstance.getLeadById(id);
  if (!lead) {
    return res.status(404).json({ error: "Lead not found" });
  }

  try {
    const activeUser = dbInstance.findUserById(req.user!.id);
    const actorName = activeUser?.name || req.user!.email;

    const {
      firstName, lastName, email, phone, company, jobTitle, website,
      industry, country, state, city, linkedinUrl, source, notes, tags,
      status, assignedUserId
    } = req.body;

    const updates: Partial<Lead> = {};
    if (firstName !== undefined) updates.firstName = firstName.trim();
    if (lastName !== undefined) updates.lastName = lastName.trim();
    if (firstName !== undefined || lastName !== undefined) {
      const fName = firstName !== undefined ? firstName.trim() : lead.firstName;
      const lName = lastName !== undefined ? lastName.trim() : lead.lastName;
      updates.fullName = `${fName} ${lName}`.trim();
    }
    if (email !== undefined) updates.email = email.toLowerCase().trim();
    if (phone !== undefined) updates.phone = phone || null;
    if (company !== undefined) updates.company = company || null;
    if (jobTitle !== undefined) updates.jobTitle = jobTitle || null;
    if (website !== undefined) updates.website = website || null;
    if (industry !== undefined) updates.industry = industry || null;
    if (country !== undefined) updates.country = country || null;
    if (state !== undefined) updates.state = state || null;
    if (city !== undefined) updates.city = city || null;
    if (linkedinUrl !== undefined) updates.linkedinUrl = linkedinUrl || null;
    if (source !== undefined) updates.source = source;
    if (notes !== undefined) updates.notes = notes || null;

    // Handle Tags update logs
    if (tags !== undefined && Array.isArray(tags)) {
      updates.tags = tags;
      // Tag additions/removals log
      const added = tags.filter(t => !lead.tags.includes(t));
      const removed = lead.tags.filter(t => !tags.includes(t));

      added.forEach(t => {
        dbInstance.createLeadActivity({
          leadId: id,
          userId: req.user!.id,
          userName: actorName,
          action: "tag_added",
          details: `Tag [${t}] added to dossier`
        });
      });

      removed.forEach(t => {
        dbInstance.createLeadActivity({
          leadId: id,
          userId: req.user!.id,
          userName: actorName,
          action: "tag_removed",
          details: `Tag [${t}] removed from dossier`
        });
      });
    }

    // Handle Status Transition history
    if (status !== undefined && status !== lead.status) {
      updates.status = status;
      dbInstance.createLeadStatusHistory({
        leadId: id,
        prevStatus: lead.status as LeadStatus,
        newStatus: status as LeadStatus,
        changedByUserId: req.user!.id,
        changedByUserName: actorName
      });

      dbInstance.createLeadActivity({
        leadId: id,
        userId: req.user!.id,
        userName: actorName,
        action: "status_changed",
        details: `Lifecycle changed from ${lead.status.toUpperCase()} to ${status.toUpperCase()}`
      });
    }

    // Handle Assignment logs
    if (assignedUserId !== undefined && assignedUserId !== lead.assignedUserId) {
      updates.assignedUserId = assignedUserId;
      let targetName = "";
      if (assignedUserId) {
        const matchingAssignee = dbInstance.findUserById(assignedUserId);
        targetName = matchingAssignee?.name || matchingAssignee?.email || "Custom Assignee";
      } else {
        targetName = "Unassigned status";
      }

      dbInstance.createLeadActivity({
        leadId: id,
        userId: req.user!.id,
        userName: actorName,
        action: "assigned",
        details: `Reassigned record owner to ${targetName}`
      });

      // Automatically bump status to Assigned if previous status was NEW
      if (assignedUserId && lead.status === LeadStatus.NEW && !status) {
        updates.status = LeadStatus.ASSIGNED;
        dbInstance.createLeadStatusHistory({
          leadId: id,
          prevStatus: LeadStatus.NEW,
          newStatus: LeadStatus.ASSIGNED,
          changedByUserId: req.user!.id,
          changedByUserName: actorName
        });
      }
    }

    // Process Update
    const updatedLead = dbInstance.updateLead(id, updates);

    // Create simple updated metadata log if text fields changed
    const hasDataChanges = (firstName || lastName || email || phone || company || website || notes);
    if (hasDataChanges) {
      dbInstance.createLeadActivity({
        leadId: id,
        userId: req.user!.id,
        userName: actorName,
        action: "updated",
        details: `Profile particulars updated by ${actorName}`
      });
    }

    // Audit logs entry
    dbInstance.createAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: "lead.updated",
      ip: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "System",
      metadata: JSON.stringify({ leadId: id, modifiedFields: Object.keys(updates) })
    });

    res.json({ success: true, lead: updatedLead });

  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to update lead dossier" });
  }
});

// 9. DELETE /api/leads/:id - Destroy lead dossier
app.delete("/api/leads/:id", authenticateToken, requirePermission(UserPermission.LEAD_DELETE), (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const lead = dbInstance.getLeadById(id);
  if (!lead) {
    return res.status(404).json({ error: "Lead dossier unavailable" });
  }

  dbInstance.deleteLead(id);

  dbInstance.createAuditLog({
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: "lead.deleted",
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System",
    metadata: JSON.stringify({ leadId: id, name: lead.fullName, email: lead.email })
  });

  res.json({ success: true, message: `Purged lead profile ${lead.fullName} successfully` });
});

// 10. POST /api/leads/bulk-update - Mass modification of pipeline records
app.post("/api/leads/bulk-update", authenticateToken, requirePermission(UserPermission.LEAD_BULK_UPDATE), (req: AuthenticatedRequest, res: Response) => {
  const { ids, updates } = req.body;
  if (!ids || !Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: "Lead IDs must be provided in an array" });
  }

  try {
    const activeUser = dbInstance.findUserById(req.user!.id);
    const actorName = activeUser?.name || req.user!.email;

    let successCount = 0;
    for (const uid of ids) {
      const current = dbInstance.getLeadById(uid);
      if (!current) continue;

      const bulkUpdates: Partial<Lead> = {};

      if (updates.status && updates.status !== current.status) {
        bulkUpdates.status = updates.status;
        dbInstance.createLeadStatusHistory({
          leadId: uid,
          prevStatus: current.status as LeadStatus,
          newStatus: updates.status as LeadStatus,
          changedByUserId: req.user!.id,
          changedByUserName: actorName
        });
        dbInstance.createLeadActivity({
          leadId: uid,
          userId: req.user!.id,
          userName: actorName,
          action: "status_changed",
          details: `Status bulk updated to ${updates.status.toUpperCase()}`
        });
      }

      if (updates.assignedUserId !== undefined && updates.assignedUserId !== current.assignedUserId) {
        bulkUpdates.assignedUserId = updates.assignedUserId;
        let assigneeName = "Unassigned status";
        if (updates.assignedUserId) {
          const matched = dbInstance.findUserById(updates.assignedUserId);
          assigneeName = matched?.name || matched?.email || "Assigned Officer";
        }
        dbInstance.createLeadActivity({
          leadId: uid,
          userId: req.user!.id,
          userName: actorName,
          action: "assigned",
          details: `Reassigned bulk owner to ${assigneeName}`
        });
      }

      if (updates.tags && Array.isArray(updates.tags)) {
        bulkUpdates.tags = updates.tags;
        dbInstance.createLeadActivity({
          leadId: uid,
          userId: req.user!.id,
          userName: actorName,
          action: "updated",
          details: `Tags bulk updated to [${updates.tags.join(", ")}]`
        });
      }

      dbInstance.updateLead(uid, bulkUpdates);
      successCount++;
    }

    dbInstance.createAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: "lead.bulk_updated",
      ip: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "System",
      metadata: JSON.stringify({ affectedCount: successCount, fields: Object.keys(updates) })
    });

    res.json({ success: true, count: successCount, message: `Completed updates for ${successCount} leads` });

  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to execute bulk updates" });
  }
});

// 11. POST /api/leads/bulk-delete - Mass purging of records
app.post("/api/leads/bulk-delete", authenticateToken, requirePermission(UserPermission.LEAD_BULK_DELETE), (req: AuthenticatedRequest, res: Response) => {
  const { ids } = req.body;
  if (!ids || !Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: "Lead IDs must be provided in an array" });
  }

  let successCount = 0;
  for (const uid of ids) {
    const current = dbInstance.getLeadById(uid);
    if (!current) continue;
    dbInstance.deleteLead(uid);
    successCount++;
  }

  dbInstance.createAuditLog({
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: "lead.bulk_deleted",
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System",
    metadata: JSON.stringify({ attemptedCount: ids.length, successCount })
  });

  res.json({ success: true, count: successCount, message: `Successfully deleted ${successCount} leads` });
});

// 12. POST /api/leads/:id/notes - Post comment or dynamic note
app.post("/api/leads/:id/notes", authenticateToken, requirePermission(UserPermission.LEAD_UPDATE), (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { content } = req.body;

  if (!content || !content.trim()) {
    return res.status(400).json({ error: "Note content cannot be blank" });
  }

  const lead = dbInstance.getLeadById(id);
  if (!lead) {
    return res.status(404).json({ error: "Lead not found" });
  }

  const activeUser = dbInstance.findUserById(req.user!.id);
  const authorName = activeUser?.name || req.user!.email;

  const note = dbInstance.createLeadNote({
    leadId: id,
    authorUserId: req.user!.id,
    authorName,
    content: content.trim()
  });

  dbInstance.createLeadActivity({
    leadId: id,
    userId: req.user!.id,
    userName: authorName,
    action: "note_added",
    details: `Added new note comment: "${content.trim().substring(0, 45)}${content.trim().length > 45 ? "..." : ""}"`
  });

  res.status(201).json({ success: true, note });
});

// 13. PUT /api/leads/:id/notes/:noteId - Modify comment note
app.put("/api/leads/:id/notes/:noteId", authenticateToken, requirePermission(UserPermission.LEAD_UPDATE), (req: AuthenticatedRequest, res: Response) => {
  const { noteId } = req.params;
  const { content } = req.body;

  if (!content || !content.trim()) {
    return res.status(400).json({ error: "Note content cannot be empty" });
  }

  try {
    const updated = dbInstance.updateLeadNote(noteId, content.trim());
    res.json({ success: true, note: updated });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

// 14. DELETE /api/leads/:id/notes/:noteId - Delete comment note
app.delete("/api/leads/:id/notes/:noteId", authenticateToken, requirePermission(UserPermission.LEAD_UPDATE), (req: AuthenticatedRequest, res: Response) => {
  const { noteId } = req.params;
  dbInstance.deleteLeadNote(noteId);
  res.json({ success: true });
});

// 15. POST /api/leads/imports/csv - Perform CSV mapping and ingestion
app.post("/api/leads/imports/csv", authenticateToken, requirePermission(UserPermission.LEAD_IMPORT), (req: AuthenticatedRequest, res: Response) => {
  const { filename, rows } = req.body;
  if (!rows || !Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ error: "Import list array cannot be missing or empty" });
  }

  const activeUser = dbInstance.findUserById(req.user!.id);
  const currentName = activeUser?.name || req.user!.email;

  let successCount = 0;
  let failedCount = 0;
  const errorLogs: string[] = [];

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx];
    const rowNum = idx + 1;

    try {
      // Manual field cleaning & normalization
      const firstName = String(row.firstName || row.First_Name || row.first_name || row["First Name"] || "").trim();
      const lastName = String(row.lastName || row.Last_Name || row.last_name || row["Last Name"] || "").trim();
      const email = String(row.email || row.Email || "").toLowerCase().trim();

      if (!firstName) {
        throw new Error(`Row ${rowNum}: First Name particular is absent`);
      }
      if (!lastName) {
        throw new Error(`Row ${rowNum}: Last Name particular is absent`);
      }
      if (!email || !email.includes("@")) {
        throw new Error(`Row ${rowNum}: Missing or invalid corporate email syntax`);
      }

      const phone = String(row.phone || row.Phone || row["Phone Number"] || "").trim() || null;
      const company = String(row.company || row.Company || "").trim() || null;
      const jobTitle = String(row.jobTitle || row["Job Title"] || row.job_title || "").trim() || null;
      const website = String(row.website || row.Website || "").trim() || null;
      const industry = String(row.industry || row.Industry || "").trim() || null;
      const country = String(row.country || row.Country || "").trim() || null;
      const state = String(row.state || row.State || "").trim() || null;
      const city = String(row.city || row.City || "").trim() || null;
      const linkedinUrl = String(row.linkedinUrl || row.LinkedIn || row["LinkedIn URL"] || "").trim() || null;
      const notes = String(row.notes || row.Notes || "").trim() || null;
      const source = String(row.source || row.Source || "import").trim();

      // Read custom strings/tags
      let tags: string[] = [];
      if (row.tags) {
        if (Array.isArray(row.tags)) {
          tags = row.tags.map((t: any) => String(t).trim());
        } else {
          tags = String(row.tags).split(",").map(t => t.trim()).filter(Boolean);
        }
      }

      const fullName = `${firstName} ${lastName}`.trim();

      // Enforce duplicate protection checks or overlap
      const duplicates = findPotentialDuplicates({ email, phone, linkedinUrl, company, fullName });
      if (duplicates.length > 0) {
        throw new Error(`Row ${rowNum}: Skipped due to overlap - duplicate record matches ${fullName} (${email})`);
      }

      // Write lead
      const lead = dbInstance.createLead({
        firstName,
        lastName,
        fullName,
        email,
        phone,
        company,
        jobTitle,
        website,
        industry,
        country,
        state,
        city,
        linkedinUrl,
        source,
        notes,
        assignedUserId: null,
        createdByUserId: req.user!.id,
        tags
      });

      // Status initialized
      dbInstance.createLeadStatusHistory({
        leadId: lead.id,
        prevStatus: null,
        newStatus: LeadStatus.NEW,
        changedByUserId: req.user!.id,
        changedByUserName: currentName
      });

      dbInstance.createLeadActivity({
        leadId: lead.id,
        userId: req.user!.id,
        userName: currentName,
        action: "created",
        details: `Imported via roster ${filename || "roster spreadsheet"}`
      });

      successCount++;
    } catch (err: any) {
      failedCount++;
      errorLogs.push(err.message || `Row ${rowNum} collapsed due to internal errors`);
    }
  }

  // File record cataloging
  const report = dbInstance.createLeadImport({
    filename: filename || "Batch_Roster_Sheet.csv",
    importedByUserId: req.user!.id,
    successCount,
    failedCount,
    errorLog: errorLogs
  });

  dbInstance.createAuditLog({
    userId: req.user!.id,
    userEmail: req.user!.email,
    action: "lead.imported_sheet",
    ip: req.ip || "127.0.0.1",
    userAgent: req.headers["user-agent"] || "System",
    metadata: JSON.stringify({ filename, successCount, failedCount })
  });

  res.json({ success: true, record: report });
});

// 16. POST /api/leads/duplicates/merge - Consolidate duplicate profiles
app.post("/api/leads/duplicates/merge", authenticateToken, requirePermission(UserPermission.LEAD_UPDATE), (req: AuthenticatedRequest, res: Response) => {
  const { targetLeadId, duplicateLeadIds, mergedFields } = req.body;
  if (!targetLeadId || !duplicateLeadIds || !Array.isArray(duplicateLeadIds) || duplicateLeadIds.length === 0) {
    return res.status(400).json({ error: "Missing Target Lead ID or duplicates list to merge" });
  }

  const target = dbInstance.getLeadById(targetLeadId);
  if (!target) {
    return res.status(404).json({ error: "Target lead record not found" });
  }

  try {
    const activeUser = dbInstance.findUserById(req.user!.id);
    const actorName = activeUser?.name || req.user!.email;

    // Consolidate logs, notes, tags
    let allMergedTags = [...target.tags];
    const duplicateNames: string[] = [];

    for (const dupId of duplicateLeadIds) {
      const dup = dbInstance.getLeadById(dupId);
      if (!dup) continue;

      duplicateNames.push(dup.fullName);

      // 1. Move over notes
      const dupNotes = dbInstance.getLeadNotes(dupId);
      for (const note of dupNotes) {
        dbInstance.createLeadNote({
          leadId: targetLeadId,
          authorUserId: note.authorUserId,
          authorName: note.authorName,
          content: `[Merged from ${dup.fullName}] ${note.content}`
        });
      }

      // 2. Aggregate tags
      for (const tg of dup.tags) {
        if (!allMergedTags.includes(tg)) {
          allMergedTags.push(tg);
        }
      }

      // 3. Move status histories & activities
      const dupActivities = dbInstance.getLeadActivities(dupId);
      for (const act of dupActivities) {
        dbInstance.createLeadActivity({
          leadId: targetLeadId,
          userId: act.userId,
          userName: act.userName,
          action: "merged",
          details: `[Merged Activity: ${act.action}] ${act.details}`
        });
      }

      // Purge duplicate lead now
      dbInstance.deleteLead(dupId);
    }

    // Apply merged overrides
    const updates: Partial<Lead> = {
      ...mergedFields,
      tags: allMergedTags
    };

    const updated = dbInstance.updateLead(targetLeadId, updates);

    // Timeline merge activity
    dbInstance.createLeadActivity({
      leadId: targetLeadId,
      userId: req.user!.id,
      userName: actorName,
      action: "merged",
      details: `Merged duplicate profiles (${duplicateNames.join(", ")}) into single master record`
    });

    dbInstance.createAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: "lead.merged_duplicate",
      ip: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "System",
      metadata: JSON.stringify({ targetLeadId, mergedCount: duplicateLeadIds.length })
    });

    res.json({ success: true, lead: updated });

  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to consolidate duplicate profiles" });
  }
});


// ── 🤖 MODULE 3: AI PERSONALIZATION ENGINE APIs ──────────────────────────────────

// Enforce daily cost controls and token ceilings for cost control & abuse prevention
function checkUsageQuota(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const userId = req.user!.id;
  const today = new Date().toISOString().split("T")[0];
  const usageHistory = dbInstance.getAIUsage();
  
  // Daily ceiling definitions
  const DAILY_COST_LIMIT_USD = 5.00; // Limit daily budget per user to $5
  const DAILY_TOTAL_TOKENS_LIMIT = 500000; // Limit daily tokens to 500k
  
  const userTodayUsage = usageHistory.filter(u => u.userId === userId && u.date === today);
  const totalCost = userTodayUsage.reduce((acc, curr) => acc + curr.costEstimate, 0);
  const totalTokens = userTodayUsage.reduce((acc, curr) => acc + curr.tokensTotal, 0);
  
  if (totalCost >= DAILY_COST_LIMIT_USD) {
    return res.status(429).json({ 
      error: "UsageQuotaExceeded", 
      message: `Your account has reached its daily AI budget quota of $${DAILY_COST_LIMIT_USD.toFixed(2)}. Please try again tomorrow.` 
    });
  }

  if (totalTokens >= DAILY_TOTAL_TOKENS_LIMIT) {
    return res.status(429).json({ 
      error: "UsageQuotaExceeded", 
      message: `Your account has exceeded the daily limit of ${DAILY_TOTAL_TOKENS_LIMIT.toLocaleString()} tokens.` 
    });
  }
  
  next();
}

// Automatic lead context builder utility
function getLeadContext(leadId: string | undefined): any {
  if (!leadId) {
    return {
      fullName: "Target Prospect",
      company: "Provisional Company",
      notes: "",
      tags: [],
      pastActivities: []
    };
  }

  const lead = dbInstance.getLeadById(leadId);
  if (!lead) return null;

  // Fetch timeline notes comments and format them
  const notes = dbInstance.getLeadNotes(leadId);
  const noteSnippets = notes.map(n => `[Note by ${n.authorName}]: ${n.content}`).join(" | ");
  
  // Format timeline activities
  const activities = dbInstance.getLeadActivities(leadId).slice(0, 5);
  const activityLogs = activities.map(a => `${a.action}: ${a.details}`);

  // Resolve assigned user/sales rep
  let assignedSalesRep = "Enterprise Representative";
  if (lead.assignedUserId) {
    const rep = dbInstance.findUserById(lead.assignedUserId);
    if (rep) {
      assignedSalesRep = rep.name || rep.email;
    }
  }

  return {
    firstName: lead.firstName,
    lastName: lead.lastName,
    fullName: lead.fullName,
    company: lead.company,
    industry: lead.industry,
    jobTitle: lead.jobTitle,
    location: lead.city && lead.country ? `${lead.city}, ${lead.country}` : lead.country,
    source: lead.source,
    status: lead.status,
    tags: lead.tags,
    notes: `${lead.notes || ""} ${noteSnippets}`.trim(),
    pastActivities: activityLogs,
    campaignContext: lead.tags.join(", ") || "Re-engagement Pool",
    assignedSalesRep
  };
}

// 1. POST /api/ai/generate-message - Connection message (Professional, friendly, executive)
app.post("/api/ai/generate-message", authenticateToken, requirePermission(UserPermission.AI_GENERATE), checkUsageQuota, async (req: AuthenticatedRequest, res: Response) => {
  const { leadId, tone = "Professional", length = "Medium", objective = "Book Meeting", customInstructions } = req.body;
  
  try {
    const context = getLeadContext(leadId);
    if (leadId && !context) return res.status(404).json({ error: "Lead dossier profile not found" });

    // Build template content or utilize system defaults
    const isStartupCompany = context.company?.toLowerCase().includes("tech") || context.industry?.toLowerCase().includes("software");
    const chosenTemplate = isStartupCompany
      ? "Write a creative growth-oriented introductory sequence."
      : "Write an elegant, tailored professional introduction message.";

    const params: any = {
      type: "connection",
      tone,
      length,
      objective,
      templatePrompt: customInstructions ? `${chosenTemplate} Additional user instructions: ${customInstructions}` : chosenTemplate,
      context
    };

    const result = await generatePersonalizedContent(req.user!.id, params);

    // Save history
    const saved = dbInstance.createAIGeneration({
      leadId: leadId || null,
      userId: req.user!.id,
      userEmail: req.user!.email,
      prompt: customInstructions || chosenTemplate,
      generatedText: result.text,
      model: result.model,
      type: "connection",
      tone,
      length,
      objective,
      tokensPrompt: result.promptTokens,
      tokensCompletion: result.completionTokens,
      tokensTotal: result.totalTokens,
      costEstimate: result.cost
    });

    // Track usage costs and analytics daily/monthly quotas
    dbInstance.recordAIUsage(
      req.user!.id,
      req.user!.email,
      result.promptTokens,
      result.completionTokens,
      result.cost
    );

    res.json({ success: true, ...saved });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to generate outreach sequence" });
  }
});

// 2. POST /api/ai/generate-followup - Create contextual follow-ups
app.post("/api/ai/generate-followup", authenticateToken, requirePermission(UserPermission.AI_GENERATE), checkUsageQuota, async (req: AuthenticatedRequest, res: Response) => {
  const { leadId, tone = "Professional", length = "Medium", objective = "Check In", customInstructions, previousOutcome } = req.body;
  
  try {
    const context = getLeadContext(leadId);
    if (leadId && !context) return res.status(404).json({ error: "Lead dossier profile not found" });

    const corePrompt = `Compose a prompt-based follow-up touchpoint. Relevant past status outcomes: ${previousOutcome || "no past interactions"}. Ensure you do not sound desperate; focus purely on addressing any bottlenecks.`;

    const params: any = {
      type: "followup",
      tone,
      length,
      objective,
      templatePrompt: customInstructions ? `${corePrompt} Additional guideline: ${customInstructions}` : corePrompt,
      context
    };

    const result = await generatePersonalizedContent(req.user!.id, params);

    const saved = dbInstance.createAIGeneration({
      leadId: leadId || null,
      userId: req.user!.id,
      userEmail: req.user!.email,
      prompt: customInstructions || corePrompt,
      generatedText: result.text,
      model: result.model,
      type: "followup",
      tone,
      length,
      objective,
      tokensPrompt: result.promptTokens,
      tokensCompletion: result.completionTokens,
      tokensTotal: result.totalTokens,
      costEstimate: result.cost
    });

    dbInstance.recordAIUsage(req.user!.id, req.user!.email, result.promptTokens, result.completionTokens, result.cost);

    res.json({ success: true, ...saved });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to create follow-up reminder" });
  }
});

// 3. POST /api/ai/generate-pitch - Enterprise, startup, Problem-focused sales pitches
app.post("/api/ai/generate-pitch", authenticateToken, requirePermission(UserPermission.AI_GENERATE), checkUsageQuota, async (req: AuthenticatedRequest, res: Response) => {
  const { leadId, tone = "Executive", length = "Medium", objective = "Demo Request", customInstructions, pitchStyle = "Problem Solution" } = req.body;
  
  try {
    const context = getLeadContext(leadId);
    if (leadId && !context) return res.status(404).json({ error: "Lead dossier profile not found" });

    const corePrompt = `Build an elaborate sales pitch focusing on style: [${pitchStyle}]. Address target problem points directly and match features to high-level commercial outcomes and ROI metrics.`;

    const params: any = {
      type: "pitch",
      tone,
      length,
      objective,
      templatePrompt: customInstructions ? `${corePrompt} Custom instructions: ${customInstructions}` : corePrompt,
      context
    };

    const result = await generatePersonalizedContent(req.user!.id, params);

    const saved = dbInstance.createAIGeneration({
      leadId: leadId || null,
      userId: req.user!.id,
      userEmail: req.user!.email,
      prompt: customInstructions || corePrompt,
      generatedText: result.text,
      model: result.model,
      type: "pitch",
      tone,
      length,
      objective,
      tokensPrompt: result.promptTokens,
      tokensCompletion: result.completionTokens,
      tokensTotal: result.totalTokens,
      costEstimate: result.cost
    });

    dbInstance.recordAIUsage(req.user!.id, req.user!.email, result.promptTokens, result.completionTokens, result.cost);

    res.json({ success: true, ...saved });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to compile sales presentation pitch" });
  }
});

// 4. POST /api/ai/generate-email - Multi-tier sales email body, subject, CTA, and signature
app.post("/api/ai/generate-email", authenticateToken, requirePermission(UserPermission.AI_GENERATE), checkUsageQuota, async (req: AuthenticatedRequest, res: Response) => {
  const { leadId, tone = "Professional", length = "Medium", objective = "Generate Interest", customInstructions, subjectKeyword } = req.body;
  
  try {
    const context = getLeadContext(leadId);
    if (leadId && !context) return res.status(404).json({ error: "Lead dossier profile not found" });

    const corePrompt = `Format output as a comprehensive sales email. Output must contain EXACTLY:
- SUBJECT LINE: (A punchy subject line using theme: "${subjectKeyword || "Industry updates"}")
- EMAIL BODY: (The email core)
- CALL TO ACTION (CTA): (An unambiguous next-action commitment)
- SIGNATURE: (A simple representation matching Sales Rep ${context.assignedSalesRep})`;

    const params: any = {
      type: "email",
      tone,
      length,
      objective,
      templatePrompt: customInstructions ? `${corePrompt} Custom direction: ${customInstructions}` : corePrompt,
      context
    };

    const result = await generatePersonalizedContent(req.user!.id, params);

    const saved = dbInstance.createAIGeneration({
      leadId: leadId || null,
      userId: req.user!.id,
      userEmail: req.user!.email,
      prompt: customInstructions || corePrompt,
      generatedText: result.text,
      model: result.model,
      type: "email",
      tone,
      length,
      objective,
      tokensPrompt: result.promptTokens,
      tokensCompletion: result.completionTokens,
      tokensTotal: result.totalTokens,
      costEstimate: result.cost
    });

    dbInstance.recordAIUsage(req.user!.id, req.user!.email, result.promptTokens, result.completionTokens, result.cost);

    res.json({ success: true, ...saved });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to craft promotional email copy" });
  }
});

// 5. POST /api/ai/generate-linkedin - Initial LinkedIn, checkups, or engagement commentary
app.post("/api/ai/generate-linkedin", authenticateToken, requirePermission(UserPermission.AI_GENERATE), checkUsageQuota, async (req: AuthenticatedRequest, res: Response) => {
  const { leadId, tone = "Friendly", length = "Short", objective = "Start Conversation", customInstructions } = req.body;
  
  try {
    const context = getLeadContext(leadId);
    if (leadId && !context) return res.status(404).json({ error: "Lead dossier profile not found" });

    const corePrompt = `Draft an optimization message customized for a LinkedIn social environment. No cheesy jargon; focus on industry networks or mutual connections.`;

    const params: any = {
      type: "linkedin",
      tone,
      length,
      objective,
      templatePrompt: customInstructions ? `${corePrompt} Guided instructions: ${customInstructions}` : corePrompt,
      context
    };

    const result = await generatePersonalizedContent(req.user!.id, params);

    const saved = dbInstance.createAIGeneration({
      leadId: leadId || null,
      userId: req.user!.id,
      userEmail: req.user!.email,
      prompt: customInstructions || corePrompt,
      generatedText: result.text,
      model: result.model,
      type: "linkedin",
      tone,
      length,
      objective,
      tokensPrompt: result.promptTokens,
      tokensCompletion: result.completionTokens,
      tokensTotal: result.totalTokens,
      costEstimate: result.cost
    });

    dbInstance.recordAIUsage(req.user!.id, req.user!.email, result.promptTokens, result.completionTokens, result.cost);

    res.json({ success: true, ...saved });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "LinkedIn composition failure details" });
  }
});

// 6. POST /api/ai/generate-summary - Compile quick profile summary dossier
app.post("/api/ai/generate-summary", authenticateToken, requirePermission(UserPermission.AI_GENERATE), checkUsageQuota, async (req: AuthenticatedRequest, res: Response) => {
  const { leadId, customInstructions } = req.body;
  
  try {
    const context = getLeadContext(leadId);
    if (!context) return res.status(404).json({ error: "Lead dossier profile not found" });

    const corePrompt = `Review the complete lead dossier profile. Provide a concise three bullet executive summary indicating:
1. Who they are & Company overview
2. Why they matter/High-value indicators
3. Strategic suggested outreach recommendations`;

    const params: any = {
      type: "summary",
      tone: "Executive",
      length: "Medium",
      objective: "Executive Overview",
      templatePrompt: customInstructions ? `${corePrompt} Custom parameter: ${customInstructions}` : corePrompt,
      context
    };

    const result = await generatePersonalizedContent(req.user!.id, params);

    const saved = dbInstance.createAIGeneration({
      leadId,
      userId: req.user!.id,
      userEmail: req.user!.email,
      prompt: customInstructions || corePrompt,
      generatedText: result.text,
      model: result.model,
      type: "summary",
      tone: "Executive",
      length: "Medium",
      objective: "Executive Overview",
      tokensPrompt: result.promptTokens,
      tokensCompletion: result.completionTokens,
      tokensTotal: result.totalTokens,
      costEstimate: result.cost
    });

    dbInstance.recordAIUsage(req.user!.id, req.user!.email, result.promptTokens, result.completionTokens, result.cost);

    res.json({ success: true, ...saved });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Summary execution error" });
  }
});

// 7. POST /api/ai/recommend-outreach - Strategic suggestion engine
app.post("/api/ai/recommend-outreach", authenticateToken, requirePermission(UserPermission.AI_GENERATE), checkUsageQuota, async (req: AuthenticatedRequest, res: Response) => {
  const { leadId } = req.body;
  
  try {
    const context = getLeadContext(leadId);
    if (!context) return res.status(404).json({ error: "Lead dossier profile not found" });

    const corePrompt = `Recommend a sales methodology layout. Analyze their source: ${context.source || "organic"}, industry: ${context.industry || "general"}, tags: ${context.tags.join(", ")}, notes: ${context.notes}.
Output:
- BEST APPROACH: (e.g. Email Warm Introduction, Multi-channel linkedin, and soft check)
- TONE SUGGESTION: (e.g. Consultative, Creative and Executive)
- CTR BOOST WORDINGS: (Specific subject lines, hooks, or angles with high conversion rate)`;

    const params: any = {
      type: "recommendation",
      tone: "Executive",
      length: "Medium",
      objective: "Outreach Strategy",
      templatePrompt: corePrompt,
      context
    };

    const result = await generatePersonalizedContent(req.user!.id, params);

    const saved = dbInstance.createAIGeneration({
      leadId,
      userId: req.user!.id,
      userEmail: req.user!.email,
      prompt: corePrompt,
      generatedText: result.text,
      model: result.model,
      type: "recommendation",
      tone: "Executive",
      length: "Medium",
      objective: "Strategic Recommendations",
      tokensPrompt: result.promptTokens,
      tokensCompletion: result.completionTokens,
      tokensTotal: result.totalTokens,
      costEstimate: result.cost
    });

    dbInstance.recordAIUsage(req.user!.id, req.user!.email, result.promptTokens, result.completionTokens, result.cost);

    res.json({ success: true, ...saved });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed strategic suggestions" });
  }
});

// 8. GET /api/ai/templates - Retrieve central prompt templates
app.get("/api/ai/templates", authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  res.json({ success: true, templates: dbInstance.getAITemplates() });
});

// 9. POST /api/ai/templates - Create centralized custom prompts (requires AI_TEMPLATE_CREATE)
app.post("/api/ai/templates", authenticateToken, requirePermission(UserPermission.AI_TEMPLATE_CREATE), (req: AuthenticatedRequest, res: Response) => {
  const { name, category, type, promptText } = req.body;
  if (!name || !category || !type || !promptText) {
    return res.status(400).json({ error: "Values name, category, type, and promptText are mandatory." });
  }

  try {
    const created = dbInstance.createAITemplate({
      name: sanitizeInput(name),
      category,
      type: sanitizeInput(type),
      promptText,
      createdByUserEmail: req.user!.email
    });

    dbInstance.createAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: "ai.template_create",
      ip: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "System",
      metadata: JSON.stringify({ templateId: created.id, name: created.name })
    });

    res.status(201).json({ success: true, template: created });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Could not instantiate custom prompt template" });
  }
});

// 10. PUT /api/ai/templates/:id - Modify prompt template (requires AI_TEMPLATE_EDIT)
app.put("/api/ai/templates/:id", authenticateToken, requirePermission(UserPermission.AI_TEMPLATE_EDIT), (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { name, category, type, promptText } = req.body;

  try {
    const updated = dbInstance.updateAITemplate(id, {
      name: name ? sanitizeInput(name) : undefined,
      category,
      type: type ? sanitizeInput(type) : undefined,
      promptText
    });

    dbInstance.createAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: "ai.template_update",
      ip: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "System",
      metadata: JSON.stringify({ templateId: id })
    });

    res.json({ success: true, template: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Could not edit target prompt template" });
  }
});

// 11. DELETE /api/ai/templates/:id - Remove template (requires AI_TEMPLATE_DELETE)
app.delete("/api/ai/templates/:id", authenticateToken, requirePermission(UserPermission.AI_TEMPLATE_DELETE), (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;

  try {
    dbInstance.deleteAITemplate(id);

    dbInstance.createAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      action: "ai.template_delete",
      ip: req.ip || "127.0.0.1",
      userAgent: req.headers["user-agent"] || "System",
      metadata: JSON.stringify({ templateId: id })
    });

    res.json({ success: true, message: "Template removed from library successfully" });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to remove prompt template" });
  }
});

// 12. GET /api/ai/history - List historic outreach generations (requires AI_VIEW_HISTORY)
app.get("/api/ai/history", authenticateToken, requirePermission(UserPermission.AI_VIEW_HISTORY), (req: AuthenticatedRequest, res: Response) => {
  const history = dbInstance.getAIGenerations();
  
  // Scoped views support: Standard Users see only their own, Managers & Admins view workspace-wide
  if (req.user!.role === UserRole.USER) {
    const filtered = history.filter(h => h.userId === req.user!.id);
    return res.json({ success: true, history: filtered });
  }

  res.json({ success: true, history });
});

// 13. POST /api/ai/history/:id/favorite - Toggle favorite stars
app.post("/api/ai/history/:id/favorite", authenticateToken, requirePermission(UserPermission.AI_VIEW_HISTORY), (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  try {
    const updated = dbInstance.toggleAIFavorite(id);
    res.json({ success: true, generation: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to star AI resource record" });
  }
});

// 14. POST /api/ai/history/:id/library - Toggle saved outreach message in library (requires AI_MANAGE_LIBRARY)
app.post("/api/ai/history/:id/library", authenticateToken, requirePermission(UserPermission.AI_MANAGE_LIBRARY), (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  try {
    const updated = dbInstance.toggleAILibrarySave(id);
    res.json({ success: true, generation: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to add outreach message to the CRM library" });
  }
});

// 15. GET /api/ai/usage - Cost, volume analytics, and quota trackers
app.get("/api/ai/usage", authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  try {
    const logs = dbInstance.getAIUsage();
    
    // Scoped filters
    let filteredLogs = logs;
    if (req.user!.role === UserRole.USER) {
      filteredLogs = logs.filter(u => u.userId === req.user!.id);
    }

    // Build aggregates
    const dailyAccumulator: Record<string, { prompt: number, completion: number, cost: number }> = {};
    for (const log of filteredLogs) {
      if (!dailyAccumulator[log.date]) {
        dailyAccumulator[log.date] = { prompt: 0, completion: 0, cost: 0 };
      }
      dailyAccumulator[log.date].prompt += log.tokensPrompt;
      dailyAccumulator[log.date].completion += log.tokensCompletion;
      dailyAccumulator[log.date].cost += log.costEstimate;
    }

    const analytics = Object.entries(dailyAccumulator).map(([date, vals]) => ({
      date,
      promptTokens: vals.prompt,
      completionTokens: vals.completion,
      totalTokens: vals.prompt + vals.completion,
      costEstimate: vals.cost
    })).sort((a, b) => a.date.localeCompare(b.date));

    res.json({
      success: true,
      usageLogs: filteredLogs,
      analytics
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to assemble AI usage statistics" });
  }
});


// ── VITE DEV / PRODUCTION CLIENT MIDDLEWARE SETUP ──────────────────────────────

async function setupServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    // SPA fallback handling
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`🚀 [SERVED] SaaS Auth & User Management Engine on http://localhost:${PORT}`);
  });
}

setupServer().catch(err => {
  console.error("🔴 Fatal error during full-stack applet bootup:", err);
});
