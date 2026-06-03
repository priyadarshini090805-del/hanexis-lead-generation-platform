/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from "fs";
import path from "path";
import bcrypt from "bcryptjs";
import { 
  UserRole, UserStatus, UserProfile, UserSession, AuditLog, OAuthAccount,
  Lead, LeadStatus, LeadStatusHistory, LeadActivity, LeadNote, LeadImportRecord, CustomTag,
  AIGeneration, AITemplate, AIUsage
} from "./types.js";

// Database File Path
const DB_FILE = path.join(process.cwd(), "db.json");

// Direct interface models for persistence
export interface DbUserSchema {
  id: string;
  email: string;
  name: string | null;
  passwordHash: string | null;
  role: UserRole;
  status: UserStatus;
  avatar: string | null;
  isVerified: boolean;
  verificationToken: string | null;
  resetToken: string | null;
  resetTokenExpiry: string | null;
  createdAt: string;
}

export interface DbFailedLoginAttempt {
  id: string;
  email: string;
  ip: string;
  count: number;
  lockedUntil: string | null;
  lastAttempt: string;
}

export interface DbSchema {
  users: DbUserSchema[];
  sessions: UserSession[];
  auditLogs: AuditLog[];
  oauthAccounts: OAuthAccount[];
  failedLogins: DbFailedLoginAttempt[];
  blacklistedTokens: { token: string; expiresAt: string }[];
  leads: Lead[];
  leadStatusHistory: LeadStatusHistory[];
  leadActivities: LeadActivity[];
  leadNotes: LeadNote[];
  leadImports: LeadImportRecord[];
  customTags: CustomTag[];
  aiGenerations: AIGeneration[];
  aiTemplates: AITemplate[];
  aiUsage: AIUsage[];
}

// Initial state bootstrap
const INITIAL_DB: DbSchema = {
  users: [],
  sessions: [],
  auditLogs: [],
  oauthAccounts: [],
  failedLogins: [],
  blacklistedTokens: [],
  leads: [],
  leadStatusHistory: [],
  leadActivities: [],
  leadNotes: [],
  leadImports: [],
  customTags: [],
  aiGenerations: [],
  aiTemplates: [],
  aiUsage: []
};

// Seed initial users helper
async function seedDefaultUsers(db: DbSchema) {
  if (db.users.length === 0) {
    const saltAdmin = await bcrypt.genSalt(10);
    const adminHash = await bcrypt.hash("AdminPass123!", saltAdmin);

    const saltManager = await bcrypt.genSalt(10);
    const managerHash = await bcrypt.hash("ManagerPass123!", saltManager);

    const saltUser = await bcrypt.genSalt(10);
    const userHash = await bcrypt.hash("UserPass123!", saltUser);

    db.users.push({
      id: "usr_admin",
      email: "admin@company.com",
      name: "Enterprise Admin",
      passwordHash: adminHash,
      role: UserRole.ADMIN,
      status: UserStatus.ACTIVE,
      avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&h=100&fit=crop&crop=faces",
      isVerified: true,
      verificationToken: null,
      resetToken: null,
      resetTokenExpiry: null,
      createdAt: new Date().toISOString()
    });

    db.users.push({
      id: "usr_manager",
      email: "manager@company.com",
      name: "SaaS Manager",
      passwordHash: managerHash,
      role: UserRole.MANAGER,
      status: UserStatus.ACTIVE,
      avatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&h=100&fit=crop&crop=faces",
      isVerified: true,
      verificationToken: null,
      resetToken: null,
      resetTokenExpiry: null,
      createdAt: new Date().toISOString()
    });

    db.users.push({
      id: "usr_user",
      email: "user@company.com",
      name: "Sarah Jenkins (Auditor)",
      passwordHash: userHash,
      role: UserRole.USER,
      status: UserStatus.ACTIVE,
      avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&h=100&fit=crop&crop=faces",
      isVerified: true,
      verificationToken: null,
      resetToken: null,
      resetTokenExpiry: null,
      createdAt: new Date().toISOString()
    });

    // Write-back seed
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), "utf8");
  }
}

class Database {
  private cache: DbSchema;

  constructor() {
    this.cache = this.load();
  }

  // Load database from file
  private load(): DbSchema {
    try {
      if (fs.existsSync(DB_FILE)) {
        const data = fs.readFileSync(DB_FILE, "utf8");
        const db = JSON.parse(data) as DbSchema;
        // Seed if needed
        if (db.users.length === 0) {
          seedDefaultUsers(db);
        }
        // Ensure collections exist for dynamic database schema expansion
        if (!db.leads) db.leads = [];
        if (!db.leadStatusHistory) db.leadStatusHistory = [];
        if (!db.leadActivities) db.leadActivities = [];
        if (!db.leadNotes) db.leadNotes = [];
        if (!db.leadImports) db.leadImports = [];
        if (!db.customTags) db.customTags = [];
        if (!db.aiGenerations) db.aiGenerations = [];
        if (!db.aiTemplates) db.aiTemplates = [];
        if (!db.aiUsage) db.aiUsage = [];
        
        // Seed default template library
        this.seedDefaultTemplates(db);
        return db;
      }
    } catch (e) {
      console.error("Failed to read database file, restoring defaults:", e);
    }

    // Default seed
    const db = { ...INITIAL_DB };
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), "utf8");
      seedDefaultUsers(db);
    } catch (e) {
      console.error("Failed to write initial db:", e);
    }
    return db;
  }

  // Save database to file
  private save(): void {
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(this.cache, null, 2), "utf8");
    } catch (e) {
      console.error("Failed to persist database changes:", e);
    }
  }

  // Users Operations
  public getUsers(): DbUserSchema[] {
    return this.cache.users;
  }

  public findUserById(id: string): DbUserSchema | undefined {
    return this.cache.users.find(u => u.id === id);
  }

  public findUserByEmail(email: string): DbUserSchema | undefined {
    const norm = email.toLowerCase().trim();
    return this.cache.users.find(u => u.email.toLowerCase().trim() === norm);
  }

  public createUser(user: Omit<DbUserSchema, "id" | "createdAt">): DbUserSchema {
    const newUser: DbUserSchema = {
      ...user,
      id: "usr_" + Math.random().toString(36).substring(2, 11),
      createdAt: new Date().toISOString()
    };
    this.cache.users.push(newUser);
    this.save();
    return newUser;
  }

  public updateUser(id: string, updates: Partial<DbUserSchema>): DbUserSchema {
    const idx = this.cache.users.findIndex(u => u.id === id);
    if (idx === -1) throw new Error("User not found");
    this.cache.users[idx] = { ...this.cache.users[idx], ...updates };
    this.save();
    return this.cache.users[idx];
  }

  public deleteUser(id: string): void {
    this.cache.users = this.cache.users.filter(u => u.id !== id);
    // Cleanup sessions, tokens, oauth linked accounts
    this.cache.sessions = this.cache.sessions.filter(s => s.userId !== id);
    this.cache.oauthAccounts = this.cache.oauthAccounts.filter(oa => oa.userId !== id);
    this.save();
  }

  // Sessions Operations
  public getSessions(): UserSession[] {
    return this.cache.sessions;
  }

  public getSessionsForUser(userId: string): UserSession[] {
    return this.cache.sessions.filter(s => s.userId === userId);
  }

  public findSessionById(id: string): UserSession | undefined {
    return this.cache.sessions.find(s => s.id === id);
  }

  public createSession(session: Omit<UserSession, "id" | "createdAt">): UserSession {
    const newSession: UserSession = {
      ...session,
      id: "sess_" + Math.random().toString(36).substring(2, 11),
      createdAt: new Date().toISOString()
    };
    this.cache.sessions.push(newSession);
    this.save();
    return newSession;
  }

  public deleteSession(id: string): void {
    this.cache.sessions = this.cache.sessions.filter(s => s.id !== id);
    this.save();
  }

  public deleteSessionsForUser(userId: string): void {
    this.cache.sessions = this.cache.sessions.filter(s => s.userId !== userId);
    this.save();
  }

  public deleteOtherSessions(userId: string, currentSessionId: string): void {
    this.cache.sessions = this.cache.sessions.filter(s => s.userId !== userId || s.id === currentSessionId);
    this.save();
  }

  // OAuth Account Linking Operations
  public getOAuthAccounts(): OAuthAccount[] {
    return this.cache.oauthAccounts;
  }

  public findOAuthAccount(provider: "google" | "linkedin", providerId: string): OAuthAccount | undefined {
    return this.cache.oauthAccounts.find(oa => oa.provider === provider && oa.providerId === providerId);
  }

  public linkOAuthAccount(account: Omit<OAuthAccount, "id" | "connectedAt">): OAuthAccount {
    const existing = this.cache.oauthAccounts.find(
      oa => oa.provider === account.provider && oa.userId === account.userId
    );
    if (existing) {
      existing.providerId = account.providerId;
      existing.email = account.email;
      existing.avatar = account.avatar;
      this.save();
      return existing;
    }

    const newOAuth: OAuthAccount = {
      ...account,
      id: "oauth_" + Math.random().toString(36).substring(2, 11),
      connectedAt: new Date().toISOString()
    };
    this.cache.oauthAccounts.push(newOAuth);
    this.save();
    return newOAuth;
  }

  public getOAuthAccountsForUser(userId: string): OAuthAccount[] {
    return this.cache.oauthAccounts.filter(oa => oa.userId === userId);
  }

  public unlinkOAuthAccount(userId: string, provider: "google" | "linkedin"): void {
    this.cache.oauthAccounts = this.cache.oauthAccounts.filter(
      oa => !(oa.userId === userId && oa.provider === provider)
    );
    this.save();
  }

  public canUnlinkProvider(userId: string, provider: "google" | "linkedin"): boolean {
    const user = this.findUserById(userId);
    if (!user) return false;
    const hasPassword = !!user.passwordHash;
    const linked = this.getOAuthAccountsForUser(userId);
    const hasOtherProvider = linked.some(oa => oa.provider !== provider);
    return hasPassword || hasOtherProvider;
  }

  // Audit Logs Operations
  public getAuditLogs(): AuditLog[] {
    return this.cache.auditLogs;
  }

  public createAuditLog(log: Omit<AuditLog, "id" | "createdAt">): AuditLog {
    const newLog: AuditLog = {
      ...log,
      id: "log_" + Math.random().toString(36).substring(2, 11),
      createdAt: new Date().toISOString()
    };
    this.cache.auditLogs.unshift(newLog); // Put new logs first
    this.save();
    return newLog;
  }

  // Brute Force & Rate Limit Protection per User Email / IP
  public findFailedLogin(email: string, ip: string): DbFailedLoginAttempt | undefined {
    const norm = email.toLowerCase().trim();
    return this.cache.failedLogins.find(fl => fl.email.toLowerCase().trim() === norm && fl.ip === ip);
  }

  public recordFailedLogin(email: string, ip: string): DbFailedLoginAttempt {
    const norm = email.toLowerCase().trim();
    const existing = this.findFailedLogin(norm, ip);
    const now = new Date().toISOString();

    if (existing) {
      existing.count += 1;
      existing.lastAttempt = now;
      if (existing.count >= 5) {
        // Lock for 15 minutes
        const lockTime = new Date();
        lockTime.setMinutes(lockTime.getMinutes() + 15);
        existing.lockedUntil = lockTime.toISOString();
      }
      this.save();
      return existing;
    }

    const newFailed: DbFailedLoginAttempt = {
      id: "failed_" + Math.random().toString(36).substring(2, 11),
      email: norm,
      ip,
      count: 1,
      lockedUntil: null,
      lastAttempt: now
    };
    this.cache.failedLogins.push(newFailed);
    this.save();
    return newFailed;
  }

  public resetFailedLogins(email: string, ip: string): void {
    const norm = email.toLowerCase().trim();
    this.cache.failedLogins = this.cache.failedLogins.filter(
      fl => !(fl.email.toLowerCase().trim() === norm && fl.ip === ip)
    );
    this.save();
  }

  // Token Blacklisting
  public blacklistToken(token: string, expiresAt: string): void {
    this.cache.blacklistedTokens.push({ token, expiresAt });
    this.save();
  }

  public isTokenBlacklisted(token: string): boolean {
    // Clear out expired black listed tokens periodically helper
    const now = new Date().getTime();
    this.cache.blacklistedTokens = this.cache.blacklistedTokens.filter(
      t => new Date(t.expiresAt).getTime() > now
    );

    return this.cache.blacklistedTokens.some(t => t.token === token);
  }

  // ==========================================
  // CRM LEADS COGNITIVE STORAGE ENGINE
  // ==========================================
  public getLeads(): Lead[] {
    return this.cache.leads;
  }

  public getLeadById(id: string): Lead | undefined {
    return this.cache.leads.find(l => l.id === id);
  }

  public createLead(lead: Omit<Lead, "id" | "createdAt" | "updatedAt" | "lastActivityAt" | "status"> & { status?: string }): Lead {
    const now = new Date().toISOString();
    const newLead: Lead = {
      status: LeadStatus.NEW,
      ...lead,
      id: "lead_" + Math.random().toString(36).substring(2, 11),
      createdAt: now,
      updatedAt: now,
      lastActivityAt: now
    };
    this.cache.leads.push(newLead);
    this.save();
    return newLead;
  }

  public updateLead(id: string, updates: Partial<Lead>): Lead {
    const idx = this.cache.leads.findIndex(l => l.id === id);
    if (idx === -1) throw new Error("Lead resource not found");
    const now = new Date().toISOString();
    this.cache.leads[idx] = {
      ...this.cache.leads[idx],
      ...updates,
      updatedAt: now,
      lastActivityAt: now
    };
    this.save();
    return this.cache.leads[idx];
  }

  public deleteLead(id: string): void {
    // Delete the lead
    this.cache.leads = this.cache.leads.filter(l => l.id !== id);
    // Cascade deletes
    this.cache.leadStatusHistory = this.cache.leadStatusHistory.filter(h => h.leadId !== id);
    this.cache.leadActivities = this.cache.leadActivities.filter(a => a.leadId !== id);
    this.cache.leadNotes = this.cache.leadNotes.filter(n => n.leadId !== id);
    this.save();
  }

  // LEAD STATUS TRANSITION TRACKING
  public getLeadStatusHistory(leadId: string): LeadStatusHistory[] {
    return this.cache.leadStatusHistory.filter(h => h.leadId === leadId)
      .sort((a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime());
  }

  public createLeadStatusHistory(history: Omit<LeadStatusHistory, "id" | "changedAt">): LeadStatusHistory {
    const newHistory: LeadStatusHistory = {
      ...history,
      id: "hist_" + Math.random().toString(36).substring(2, 11),
      changedAt: new Date().toISOString()
    };
    this.cache.leadStatusHistory.unshift(newHistory);
    this.save();
    return newHistory;
  }

  // LEAD TIMELINE ACTIVITIES
  public getLeadActivities(leadId: string): LeadActivity[] {
    return this.cache.leadActivities.filter(a => a.leadId === leadId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public createLeadActivity(activity: Omit<LeadActivity, "id" | "createdAt">): LeadActivity {
    const newActivity: LeadActivity = {
      ...activity,
      id: "act_" + Math.random().toString(36).substring(2, 11),
      createdAt: new Date().toISOString()
    };
    this.cache.leadActivities.unshift(newActivity);
    // Update parent lead's lastActivityAt
    const leadIdx = this.cache.leads.findIndex(l => l.id === activity.leadId);
    if (leadIdx !== -1) {
      this.cache.leads[leadIdx].lastActivityAt = newActivity.createdAt;
    }
    this.save();
    return newActivity;
  }

  // LEAD NOTES
  public getLeadNotes(leadId: string): LeadNote[] {
    return this.cache.leadNotes.filter(n => n.leadId === leadId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public createLeadNote(note: Omit<LeadNote, "id" | "createdAt" | "updatedAt">): LeadNote {
    const now = new Date().toISOString();
    const newNote: LeadNote = {
      ...note,
      id: "note_" + Math.random().toString(36).substring(2, 11),
      createdAt: now,
      updatedAt: now
    };
    this.cache.leadNotes.unshift(newNote);
    this.save();
    return newNote;
  }

  public updateLeadNote(id: string, content: string): LeadNote {
    const idx = this.cache.leadNotes.findIndex(n => n.id === id);
    if (idx === -1) throw new Error("Comment note not found");
    const now = new Date().toISOString();
    this.cache.leadNotes[idx].content = content;
    this.cache.leadNotes[idx].updatedAt = now;
    this.save();
    return this.cache.leadNotes[idx];
  }

  public deleteLeadNote(id: string): void {
    this.cache.leadNotes = this.cache.leadNotes.filter(n => n.id !== id);
    this.save();
  }

  // LEAD IMPORT TRACKER
  public getLeadImports(): LeadImportRecord[] {
    return this.cache.leadImports.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public createLeadImport(rec: Omit<LeadImportRecord, "id" | "createdAt">): LeadImportRecord {
    const newRec: LeadImportRecord = {
      ...rec,
      id: "imp_" + Math.random().toString(36).substring(2, 11),
      createdAt: new Date().toISOString()
    };
    this.cache.leadImports.unshift(newRec);
    this.save();
    return newRec;
  }

  // CUSTOM REGISTRY TAGS
  public getCustomTags(): CustomTag[] {
    if (this.cache.customTags.length === 0) {
      // Seed several clean tags
      const seedTags = [
        { id: "tag_hot", name: "Hot", color: "bg-red-100 hover:bg-red-200 text-red-850 border-red-200" },
        { id: "tag_warm", name: "Warm", color: "bg-amber-100 hover:bg-amber-200 text-amber-850 border-amber-200" },
        { id: "tag_cold", name: "Cold", color: "bg-blue-100 hover:bg-blue-200 text-blue-805 border-blue-200" },
        { id: "tag_enterprise", name: "Enterprise", color: "bg-indigo-100 hover:bg-indigo-200 text-indigo-850 border-indigo-200" },
        { id: "tag_smb", name: "SMB", color: "bg-purple-100 hover:bg-purple-200 text-purple-850 border-purple-200" },
        { id: "tag_startup", name: "Startup", color: "bg-emerald-100 hover:bg-emerald-200 text-emerald-850 border-emerald-200" },
        { id: "tag_follow_up", name: "Follow-Up", color: "bg-rose-100 hover:bg-rose-200 text-rose-850 border-rose-200" },
        { id: "tag_high_value", name: "High Value", color: "bg-teal-100 hover:bg-teal-200 text-teal-850 border-teal-200" }
      ];
      this.cache.customTags = seedTags;
      this.save();
    }
    return this.cache.customTags;
  }

  public createCustomTag(tag: Omit<CustomTag, "id">): CustomTag {
    const newTag: CustomTag = {
      ...tag,
      id: "tag_" + Math.random().toString(36).substring(2, 11)
    };
    this.cache.customTags.push(newTag);
    this.save();
    return newTag;
  }

  public deleteCustomTag(id: string): void {
    const targetTag = this.cache.customTags.find(t => t.id === id);
    if (!targetTag) return;
    this.cache.customTags = this.cache.customTags.filter(t => t.id !== id);
    // Remove from leads
    for (const lead of this.cache.leads) {
      lead.tags = lead.tags.filter(t => t !== targetTag.name);
    }
    this.save();
  }

  // --- AI PERSONALIZATION ENGINE METHODS ---
  private seedDefaultTemplates(db: DbSchema): void {
    if (db.aiTemplates && db.aiTemplates.length > 0) return;
    
    // Setup system prompt library
    const systemTemplates: AITemplate[] = [
      // Connection templates
      {
        id: "tpl_conn_prof",
        name: "Professional Connection",
        category: "connection",
        type: "Professional",
        promptText: "Write a polished, professional LinkedIn connection request. Keep it high relevance and direct context around their company, job title, and common business synergies.",
        isSystem: true,
        createdAt: new Date().toISOString()
      },
      {
        id: "tpl_conn_fnd",
        name: "Friendly Connection",
        category: "connection",
        type: "Friendly",
        promptText: "Write a warm, highly welcoming and friendly introduction message. Avoid hard sells; express genuine interest in connecting and learning about their career or business path.",
        isSystem: true,
        createdAt: new Date().toISOString()
      },
      {
        id: "tpl_conn_exec",
        name: "Executive Connection",
        category: "connection",
        type: "Executive",
        promptText: "Write a direct, concise executive connection request. Value-focused, zero fluff, emphasizing high-level ROI, industry developments, or peer-to-peer discussions.",
        isSystem: true,
        createdAt: new Date().toISOString()
      },
      {
        id: "tpl_conn_start",
        name: "Startup Connection",
        category: "connection",
        type: "Startup",
        promptText: "Write an energetic, agile startup-style introduction focusing on rapid growth, collaboration, common tech trends, or market disruptions.",
        isSystem: true,
        createdAt: new Date().toISOString()
      },
      {
        id: "tpl_conn_ent",
        name: "Enterprise Connection",
        category: "connection",
        type: "Enterprise",
        promptText: "Write a comprehensive enterprise-level warming introduction. Focuses on scalability, governance, long-term efficiency standard, and organizational alignment.",
        isSystem: true,
        createdAt: new Date().toISOString()
      },

      // Follow-Up templates
      {
        id: "tpl_foll_soft",
        name: "Soft Follow-Up",
        category: "followup",
        type: "Soft",
        promptText: "Create a low-pressure, gentle follow-up checking in to see if they've had any time to review previous notes or if their immediate workflow priorities shifted.",
        isSystem: true,
        createdAt: new Date().toISOString()
      },
      {
        id: "tpl_foll_dir",
        name: "Direct Follow-Up",
        category: "followup",
        type: "Direct",
        promptText: "Create a highly aligned direct touch point. Reiterate our purpose, address immediate action items, and propose 2 specific meeting windows.",
        isSystem: true,
        createdAt: new Date().toISOString()
      },
      {
        id: "tpl_foll_val",
        name: "Value Reminder",
        category: "followup",
        type: "Value",
        promptText: "Provide a helpful, insight-driven follow-up. Reference a major industry challenge matching their profile, bringing a key talking point or stat to the table.",
        isSystem: true,
        createdAt: new Date().toISOString()
      },
      {
        id: "tpl_foll_cs",
        name: "Case Study Follow-Up",
        category: "followup",
        type: "Case Study",
        promptText: "Leverage success stories. Mention how we helped a similar firm solve their challenges, and share high impact results to drive CTA conversions.",
        isSystem: true,
        createdAt: new Date().toISOString()
      },

      // Sales Pitch templates
      {
        id: "tpl_pit_prob",
        name: "Problem-Solution Pitch",
        category: "pitch",
        type: "Problem-Solution",
        promptText: "Identify a specific operational bottle-neck typical of their role/industry and pitch our product as the immediate, elegant resolution.",
        isSystem: true,
        createdAt: new Date().toISOString()
      },
      {
        id: "tpl_pit_roi",
        name: "ROI Focused Pitch",
        category: "pitch",
        type: "ROI-Focused",
        promptText: "An outcomes-driven sales pitch showing clear cost reduction, revenue expansion, or efficiency gains. Uses hard metrics and ROI calculations.",
        isSystem: true,
        createdAt: new Date().toISOString()
      },
      {
        id: "tpl_pit_grow",
        name: "Growth Focused Pitch",
        category: "pitch",
        type: "Growth-Focused",
        promptText: "Focus on business scaling, market expansion, rapid pipeline conversion, and unlocking next-level performance.",
        isSystem: true,
        createdAt: new Date().toISOString()
      },
      {
        id: "tpl_pit_tech",
        name: "Technical Pitch",
        category: "pitch",
        type: "Technical",
        promptText: "Deep technical proposal emphasizing architectural integration, API stability, security standard compliance, and developer enablement.",
        isSystem: true,
        createdAt: new Date().toISOString()
      }
    ];

    db.aiTemplates = systemTemplates;
    this.save();
  }

  // Retrieve AI generations
  public getAIGenerations(): AIGeneration[] {
    return this.cache.aiGenerations || [];
  }

  // Add AI generation
  public createAIGeneration(gen: Omit<AIGeneration, "id" | "createdAt" | "isSaved" | "isFavorite">): AIGeneration {
    const newGen: AIGeneration = {
      ...gen,
      id: "ai_" + Math.random().toString(36).substring(2, 11),
      isSaved: false,
      isFavorite: false,
      createdAt: new Date().toISOString()
    };
    if (!this.cache.aiGenerations) this.cache.aiGenerations = [];
    this.cache.aiGenerations.unshift(newGen);
    this.save();
    return newGen;
  }

  // Toggle Favorite
  public toggleAIFavorite(id: string): AIGeneration {
    const idx = this.cache.aiGenerations.findIndex(g => g.id === id);
    if (idx === -1) throw new Error("Generation record not found");
    this.cache.aiGenerations[idx].isFavorite = !this.cache.aiGenerations[idx].isFavorite;
    this.save();
    return this.cache.aiGenerations[idx];
  }

  // Toggle Message Library (Save/Unsave)
  public toggleAILibrarySave(id: string): AIGeneration {
    const idx = this.cache.aiGenerations.findIndex(g => g.id === id);
    if (idx === -1) throw new Error("Generation record not found");
    this.cache.aiGenerations[idx].isSaved = !this.cache.aiGenerations[idx].isSaved;
    this.save();
    return this.cache.aiGenerations[idx];
  }

  // Templates Management
  public getAITemplates(): AITemplate[] {
    return this.cache.aiTemplates || [];
  }

  public createAITemplate(tpl: Omit<AITemplate, "id" | "createdAt" | "isSystem">): AITemplate {
    const newTpl: AITemplate = {
      ...tpl,
      id: "tpl_" + Math.random().toString(36).substring(2, 11),
      isSystem: false,
      createdAt: new Date().toISOString()
    };
    if (!this.cache.aiTemplates) this.cache.aiTemplates = [];
    this.cache.aiTemplates.push(newTpl);
    this.save();
    return newTpl;
  }

  public updateAITemplate(id: string, updates: Partial<AITemplate>): AITemplate {
    const idx = this.cache.aiTemplates.findIndex(t => t.id === id);
    if (idx === -1) throw new Error("Template not found");
    if (this.cache.aiTemplates[idx].isSystem) throw new Error("Cannot edit system templates");
    this.cache.aiTemplates[idx] = {
      ...this.cache.aiTemplates[idx],
      ...updates
    };
    this.save();
    return this.cache.aiTemplates[idx];
  }

  public deleteAITemplate(id: string): void {
    const idx = this.cache.aiTemplates.findIndex(t => t.id === id);
    if (idx === -1) throw new Error("Template not found");
    if (this.cache.aiTemplates[idx].isSystem) throw new Error("Cannot delete system templates");
    this.cache.aiTemplates = this.cache.aiTemplates.filter(t => t.id !== id);
    this.save();
  }

  // AI Cost Tracking & Usage controls
  public getAIUsage(): AIUsage[] {
    return this.cache.aiUsage || [];
  }

  public recordAIUsage(userId: string, userEmail: string, tokensPrompt: number, tokensCompletion: number, costEstimate: number): void {
    const today = new Date().toISOString().split("T")[0]; // YYYY-MM-DD
    if (!this.cache.aiUsage) this.cache.aiUsage = [];
    
    const idx = this.cache.aiUsage.findIndex(u => u.userId === userId && u.date === today);
    if (idx !== -1) {
      this.cache.aiUsage[idx].tokensPrompt += tokensPrompt;
      this.cache.aiUsage[idx].tokensCompletion += tokensCompletion;
      this.cache.aiUsage[idx].tokensTotal += (tokensPrompt + tokensCompletion);
      this.cache.aiUsage[idx].costEstimate += costEstimate;
    } else {
      const newUsage: AIUsage = {
        id: "usage_" + Math.random().toString(36).substring(2, 11),
        userId,
        userEmail,
        date: today,
        tokensPrompt,
        tokensCompletion,
        tokensTotal: tokensPrompt + tokensCompletion,
        costEstimate
      };
      this.cache.aiUsage.push(newUsage);
    }
    this.save();
  }
}

export const dbInstance = new Database();
