/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Enterprise User Roles
export enum UserRole {
  ADMIN = "admin",
  MANAGER = "manager",
  USER = "user"
}

// Enterprise Status States
export enum UserStatus {
  ACTIVE = "active",
  INACTIVE = "inactive",
  SUSPENDED = "suspended",
  PENDING = "pending",
  VERIFIED = "verified"
}

// Granular SaaS Permissions
export enum UserPermission {
  CREATE = "create",
  READ = "read",
  UPDATE = "update",
  DELETE = "delete",
  MANAGE_USERS = "manage_users",
  MANAGE_LEADS = "manage_leads",
  MANAGE_CAMPAIGNS = "manage_campaigns",
  MANAGE_ANALYTICS = "manage_analytics",
  MANAGE_INTEGRATIONS = "manage_integrations",
  MANAGE_BILLING = "manage_billing",
  MANAGE_SETTINGS = "manage_settings",

  // Lead Workspace Permissions
  LEAD_CREATE = "lead_create",
  LEAD_READ = "lead_read",
  LEAD_UPDATE = "lead_update",
  LEAD_DELETE = "lead_delete",
  LEAD_ASSIGN = "lead_assign",
  LEAD_IMPORT = "lead_import",
  LEAD_EXPORT = "lead_export",
  LEAD_BULK_UPDATE = "lead_bulk_update",
  LEAD_BULK_DELETE = "lead_bulk_delete",

  // AI Engine Permissions
  AI_GENERATE = "ai_generate",
  AI_TEMPLATE_CREATE = "ai_template_create",
  AI_TEMPLATE_EDIT = "ai_template_edit",
  AI_TEMPLATE_DELETE = "ai_template_delete",
  AI_VIEW_HISTORY = "ai_view_history",
  AI_MANAGE_LIBRARY = "ai_manage_library"
}

// User Profile Information
export interface UserProfile {
  id: string;
  email: string;
  name: string | null;
  role: UserRole;
  status: UserStatus;
  avatar: string | null;
  isVerified: boolean;
  createdAt: string;
}

// Active Sessions Tracker
export interface UserSession {
  id: string;
  userId: string;
  device: string;
  browser: string;
  ip: string;
  location: string;
  lastActivity: string;
  createdAt: string;
}

// Audit Security Logs
export interface AuditLog {
  id: string;
  userId: string | null;
  userEmail: string | null;
  action: string;
  ip: string;
  userAgent: string;
  metadata: string; // JSON String
  createdAt: string;
}

// Linked Third Party accounts
export interface OAuthAccount {
  id: string;
  userId: string;
  provider: "google" | "linkedin";
  providerId: string;
  email: string;
  avatar: string;
  connectedAt: string;
}

// CRM Lead Status lifecycle states
export enum LeadStatus {
  NEW = "new",
  ASSIGNED = "assigned",
  CONTACTED = "contacted",
  QUALIFIED = "qualified",
  PROPOSAL_SENT = "proposal_sent",
  NEGOTIATION = "negotiation",
  CONVERTED = "converted",
  LOST = "lost",
  ARCHIVED = "archived"
}

// Complete CRM Lead schema
export interface Lead {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  phone: string | null;
  company: string | null;
  jobTitle: string | null;
  website: string | null;
  industry: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  linkedinUrl: string | null;
  source: string; // manual, import, website, linkedin, google, referral, api, campaign
  notes: string | null;
  status: string;
  
  // System Fields
  createdAt: string;
  updatedAt: string;
  assignedUserId: string | null; // User or Manager assigned
  createdByUserId: string;
  lastActivityAt: string;
  
  // Denormalized strings/tags array for fast queries
  tags: string[];
}

// Status Transitions tracker
export interface LeadStatusHistory {
  id: string;
  leadId: string;
  prevStatus: LeadStatus | null;
  newStatus: LeadStatus;
  changedByUserId: string;
  changedByUserName: string;
  changedAt: string;
}

// Activity logging for Lead timeline
export interface LeadActivity {
  id: string;
  leadId: string;
  userId: string;
  userName: string;
  action: string; // created, updated, status_changed, assigned, tag_added, tag_removed, note_added, merged
  details: string; // details text
  createdAt: string;
}

// Lead Note comments
export interface LeadNote {
  id: string;
  leadId: string;
  authorUserId: string;
  authorName: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

// Lead Import Registry
export interface LeadImportRecord {
  id: string;
  filename: string;
  importedByUserId: string;
  successCount: number;
  failedCount: number;
  errorLog: string[]; // List of errors per row
  createdAt: string;
}

// Custom Tag definition
export interface CustomTag {
  id: string;
  name: string;
  color: string;
}

// Complete Auth State returned to Client
export interface AuthResponse {
  user: UserProfile;
  accessToken: string;
}

// AI Message Personalization & Generation Interface
export interface AIGeneration {
  id: string;
  leadId: string | null;
  userId: string;
  userEmail: string;
  prompt: string;
  generatedText: string;
  model: string;
  type: "connection" | "followup" | "pitch" | "email" | "linkedin" | "summary" | "recommendation";
  tone: string;
  length: string;
  objective: string | null;
  tokensPrompt: number;
  tokensCompletion: number;
  tokensTotal: number;
  costEstimate: number;
  isSaved: boolean; // Message Library Saved Indicator
  isFavorite: boolean; // Favorites Indicator
  createdAt: string;
}

// Prompt Template Interface for centralised curation
export interface AITemplate {
  id: string;
  name: string;
  category: "connection" | "followup" | "pitch" | "email" | "linkedin";
  type: string; // e.g. Executive, Professional, Soft, etc.
  promptText: string;
  createdByUserEmail?: string;
  isSystem: boolean;
  createdAt: string;
}

// Simple Usage tracking schema for token and cost analytics and quotas
export interface AIUsage {
  id: string;
  userId: string;
  userEmail: string;
  date: string; // YYYY-MM-DD
  tokensPrompt: number;
  tokensCompletion: number;
  tokensTotal: number;
  costEstimate: number;
}

