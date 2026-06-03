/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from "react";
import { 
  Shield, 
  KeyRound, 
  Users, 
  Tv, 
  Activity, 
  Laptop, 
  Smartphone, 
  Globe, 
  Eye, 
  EyeOff, 
  AlertTriangle, 
  CheckCircle2, 
  LogOut, 
  Plus, 
  Trash2, 
  UserX, 
  UserCheck, 
  Lock, 
  RefreshCw, 
  Mail, 
  User, 
  Terminal, 
  Search, 
  Sliders
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { UserRole, UserStatus, UserPermission, UserProfile, UserSession, AuditLog, OAuthAccount } from "./types.js";
import { LeadsWorkspace } from "./components/LeadsWorkspace.js";

// Custom helper: parse Password Strength score (0 to 4)
function getPasswordStrength(pwd: string) {
  let score = 0;
  if (!pwd) return score;
  if (pwd.length >= 8) score++;
  if (/[A-Z]/.test(pwd)) score++;
  if (/[0-9]/.test(pwd)) score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;
  return score;
}

export default function App() {
  // Navigation / Auth States
  const [accessToken, setAccessToken] = useState<string | null>(localStorage.getItem("access_token"));
  const [refreshToken, setRefreshToken] = useState<string | null>(localStorage.getItem("refresh_token"));
  const [currUser, setCurrUser] = useState<UserProfile | null>(null);
  const [authView, setAuthView] = useState<"login" | "register" | "forgot" | "reset">("login");
  
  // Dashboard view tab
  const [activeTab, setActiveTab] = useState<"security" | "rbac" | "users" | "audit" | "lab" | "leads">("security");

  // Form Fields
  const [emailForm, setEmailForm] = useState("");
  const [passwordForm, setPasswordForm] = useState("");
  const [nameForm, setNameForm] = useState("");
  const [forgotEmail, setForgotEmail] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  
  // Change Password Form
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  // Admin User Creation Form
  const [adminCreateEmail, setAdminCreateEmail] = useState("");
  const [adminCreateName, setAdminCreateName] = useState("");
  const [adminCreateRole, setAdminCreateRole] = useState<UserRole>(UserRole.USER);
  const [adminCreatePassword, setAdminCreatePassword] = useState("");

  // Feedback Notifications
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" | "info" } | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Loaded DB data states
  const [activeSessions, setActiveSessions] = useState<UserSession[]>([]);
  const [systemUsers, setSystemUsers] = useState<UserProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [linkedAccounts, setLinkedAccounts] = useState<string[]>([]); // "google", "linkedin"

  // SaaS Bulk User Operations & Selection States
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);

  // Saas User Editing Profile States
  const [editUserName, setEditUserName] = useState("");
  const [editUserEmail, setEditUserEmail] = useState("");
  const [editUserRole, setEditUserRole] = useState<UserRole>(UserRole.USER);
  const [editUserStatus, setEditUserStatus] = useState<UserStatus>(UserStatus.PENDING);
  const [editUserIsVerified, setEditUserIsVerified] = useState(false);
  const [editUserPassword, setEditUserPassword] = useState("");

  // Laboratory states
  const [labIpOverride, setLabIpOverride] = useState("184.22.109.5");
  const [failedAttemptsCount, setFailedAttemptsCount] = useState(0);
  const [rateLimitTestsCount, setRateLimitTestsCount] = useState(0);

  // Search filter
  const [auditSearch, setAuditSearch] = useState("");
  const [auditCategory, setAuditCategory] = useState("all");

  // Trigger Toast Notification helper
  const showToast = (message: string, type: "success" | "error" | "info" = "info") => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 4500);
  };

  // Base API fetch wrapper with automated JWT Refresh Token rotation
  const apiFetch = async (endpoint: string, options: RequestInit = {}): Promise<any> => {
    const headers = new Headers(options.headers || {});
    if (accessToken) {
      headers.set("Authorization", `Bearer ${accessToken}`);
    }
    headers.set("Content-Type", "application/json");

    let response = await fetch(endpoint, { ...options, headers });
    let data;
    try {
      data = await response.json();
    } catch {
      data = {};
    }

    // Intercept short-lived accessToken expirations
    if (response.status === 401 && data.error === "AccessTokenExpired" && refreshToken) {
      // Perform rotate
      const refreshResp = await fetch("/api/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken })
      });

      if (refreshResp.ok) {
        const refreshData = await refreshResp.json();
        const nextAccess = refreshData.accessToken;
        const nextRefresh = refreshData.refreshToken;

        setAccessToken(nextAccess);
        setRefreshToken(nextRefresh);
        localStorage.setItem("access_token", nextAccess);
        localStorage.setItem("refresh_token", nextRefresh);

        // Retry actual request with fresh credentials
        const retryHeaders = new Headers(options.headers || {});
        retryHeaders.set("Authorization", `Bearer ${nextAccess}`);
        retryHeaders.set("Content-Type", "application/json");

        response = await fetch(endpoint, { ...options, headers: retryHeaders });
        try {
          data = await response.json();
        } catch {
          data = {};
        }
      } else {
        // Refresh token expired too - force logout cleanup
        handleLogout();
        showToast("Session expired. Please log in again.", "error");
        return null;
      }
    }

    if (!response.ok) {
      throw new Error(data.error || "Request failed");
    }

    return data;
  };

  // Check login state and load profile on mount
  useEffect(() => {
    if (accessToken) {
      apiFetch("/api/auth/me")
        .then(data => {
          setCurrUser(data.user);
          loadDashboardData();
        })
        .catch(() => {
          handleLogout();
        });
    }
  }, [accessToken]);

  // Handle data reloading across panels
  const loadDashboardData = () => {
    // Regular user details
    apiFetch("/api/auth/sessions")
      .then(data => setActiveSessions(data.sessions))
      .catch(() => {});

    // Sync oauth linkages list
    apiFetch("/api/auth/oauth-accounts")
      .then(data => {
        if (data && data.links) {
          const providers = data.links.map((lnk: any) => lnk.provider);
          setLinkedAccounts(providers);
        }
      })
      .catch(() => {});

    // Admin exclusive features
    apiFetch("/api/admin/users")
      .then(data => setSystemUsers(data.users))
      .catch(() => {});

    apiFetch("/api/admin/audit-logs")
      .then(data => setAuditLogs(data.logs))
      .catch(() => {});
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailForm || !passwordForm) {
      showToast("Please enter email and password.", "error");
      return;
    }

    try {
      const data = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: emailForm, password: passwordForm })
      });

      setAccessToken(data.accessToken);
      setRefreshToken(data.refreshToken);
      setCurrUser(data.user);
      localStorage.setItem("access_token", data.accessToken);
      localStorage.setItem("refresh_token", data.refreshToken);

      showToast(`Welcome back, ${data.user.name || "User"}!`, "success");
      // Clear forms
      setPasswordForm("");
    } catch (err: any) {
      showToast(err.message || "Login failed.", "error");
      setFailedAttemptsCount(prev => prev + 1);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailForm || !passwordForm || !nameForm) {
      showToast("Fll all fields to sign up.", "error");
      return;
    }

    if (getPasswordStrength(passwordForm) < 3) {
      showToast("Password fails strength requirements.", "error");
      return;
    }

    try {
      const data = await apiFetch("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ 
          email: emailForm, 
          password: passwordForm, 
          name: nameForm 
        })
      });

      showToast(data.message, "success");
      setAuthView("login");
      setPasswordForm("");
    } catch (err: any) {
      showToast(err.message || "Registration failed.", "error");
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail) {
      showToast("Please input email address.", "error");
      return;
    }

    try {
      const data = await apiFetch("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: forgotEmail })
      });

      showToast("Password reset link generated securely.", "success");
      if (data.resetToken) {
        setResetToken(data.resetToken);
        showToast(`Developer Test: Token of reset is [${data.resetToken}]. Copy it to continue!`, "info");
      }
      setAuthView("reset");
    } catch (err: any) {
      showToast(err.message || "Recovery failed.", "error");
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetToken || !resetPassword) {
      showToast("Token and new password are required.", "error");
      return;
    }

    try {
      await apiFetch("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ token: resetToken, newPassword: resetPassword })
      });

      showToast("Password reset successful. You can log in now.", "success");
      setAuthView("login");
      setResetPassword("");
    } catch (err: any) {
      showToast(err.message || "Failed to reset password.", "error");
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword) {
      showToast("All fields are required.", "error");
      return;
    }

    try {
      await apiFetch("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword })
      });

      showToast("Password updated successfully.", "success");
      setCurrentPassword("");
      setNewPassword("");
    } catch (err: any) {
      showToast(err.message || "Change password failed.", "error");
    }
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken })
      });
    } catch {}

    setAccessToken(null);
    setRefreshToken(null);
    setCurrUser(null);
    setActiveSessions([]);
    setSystemUsers([]);
    setAuditLogs([]);
    setLinkedAccounts([]);
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    showToast("Session destroyed safely.", "success");
  };

  // Revoke specific session (Single sign-out)
  const handleRevokeSession = async (id: string) => {
    try {
      await apiFetch(`/api/auth/sessions/${id}`, { method: "DELETE" });
      showToast("Active device kicked out successfully.", "success");
      loadDashboardData();
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  // Revoke all sessions (Global sign-out)
  const handleRevokeAllSessions = async () => {
    try {
      await apiFetch("/api/auth/sessions", { method: "DELETE" });
      showToast("Kicked out all sessions securely.", "success");
      loadDashboardData();
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  // Real OAuth Google/LinkedIn popup authorization and account linkage
  const handleLinkSocial = async (provider: "google" | "linkedin") => {
    try {
      const isLinking = !!accessToken;
      const urlEndpoint = isLinking 
        ? `/api/auth/${provider}/url?token=${encodeURIComponent(accessToken || "")}` 
        : `/api/auth/${provider}/url`;

      const data = await apiFetch(urlEndpoint);
      if (!data || !data.url) {
        throw new Error("Could not fetch authorize URL from server");
      }

      // Configure beautiful Centered Popup dimension
      const width = 500;
      const height = 650;
      const left = window.screen.width / 2 - width / 2;
      const top = window.screen.height / 2 - height / 2;

      const popup = window.open(
        data.url,
        `SaaSSecureOAuth_${provider}`,
        `width=${width},height=${height},top=${top},left=${left},scrollbars=yes,resizable=yes`
      );

      if (!popup) {
        showToast("Popup blocked! Please allow popups for this domain to integrate social logins.", "error");
        return;
      }

      // 🔍 Listen for popup callback security message
      const handlePopupMessage = (event: MessageEvent) => {
        if (event.data && event.data.type === "OAUTH_AUTH_SUCCESS" && event.data.provider === provider) {
          window.removeEventListener("message", handlePopupMessage);
          
          if (isLinking) {
            showToast(`Successfully connected your ${provider} credentials!`, "success");
            loadDashboardData();
          } else {
            // It's SSO Login! Save credentials!
            setAccessToken(event.data.accessToken);
            setRefreshToken(event.data.refreshToken);
            setCurrUser(event.data.user);
            localStorage.setItem("access_token", event.data.accessToken);
            localStorage.setItem("refresh_token", event.data.refreshToken);
            showToast(`Sign-in authorized using ${provider}! Welcome back.`, "success");
          }
        }
      };

      window.addEventListener("message", handlePopupMessage);

    } catch (err: any) {
      showToast(err.message || "OAuth initiation collapsed", "error");
    }
  };

  // Disconnect active social provider linkages
  const handleDisconnectSocial = async (provider: "google" | "linkedin") => {
    if (!window.confirm(`Are you sure you want to disconnect your ${provider} account?`)) return;
    try {
      const data = await apiFetch("/api/auth/oauth-disconnect", {
        method: "POST",
        body: JSON.stringify({ provider })
      });
      showToast(data.message || `Disconnected ${provider} successfully`, "success");
      loadDashboardData();
    } catch (err: any) {
      showToast(err.message || "Failed to disconnect integration", "error");
    }
  };

  // Admin control: change user status
  const handleAdminStatusChange = async (userId: string, targetStatus: UserStatus) => {
    try {
      await apiFetch(`/api/admin/users/${userId}/status`, {
        method: "PUT",
        body: JSON.stringify({ status: targetStatus })
      });
      showToast("User status updated successfully.", "success");
      loadDashboardData();
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  // Admin control: change user role
  const handleAdminRoleChange = async (userId: string, targetRole: UserRole) => {
    try {
      await apiFetch(`/api/admin/users/${userId}/role`, {
        method: "PUT",
        body: JSON.stringify({ role: targetRole })
      });
      showToast("User role adjusted.", "success");
      loadDashboardData();
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  // Admin control: delete user
  const handleAdminDeleteUser = async (userId: string) => {
    if (!window.confirm("Are you sure you want to permanently delete this user account?")) return;
    try {
      await apiFetch(`/api/admin/users/${userId}`, { method: "DELETE" });
      showToast("User dropped inside system records.", "success");
      loadDashboardData();
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  // Admin control: create user seeds
  const handleAdminCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminCreateEmail || !adminCreateName || !adminCreatePassword) {
      showToast("Fll all fields.", "error");
      return;
    }

    try {
      await apiFetch("/api/admin/users", {
        method: "POST",
        body: JSON.stringify({
          email: adminCreateEmail,
          name: adminCreateName,
          role: adminCreateRole,
          status: UserStatus.ACTIVE,
          password: adminCreatePassword
        })
      });

      showToast("SaaS user bootstrapped successfully", "success");
      // reset form
      setAdminCreateEmail("");
      setAdminCreateName("");
      setAdminCreatePassword("");
      loadDashboardData();
    } catch (err: any) {
      showToast(err.message, "error");
    }
  };

  // Select Checkbox Helper for bulk administration
  const handleSelectUser = (id: string, checked: boolean) => {
    if (checked) {
      setSelectedUserIds(prev => [...prev, id]);
    } else {
      setSelectedUserIds(prev => prev.filter(uid => uid !== id));
    }
  };

  const handleSelectAllUsers = (checked: boolean) => {
    if (checked) {
      // Avoid selecting oneself!
      const otherUserIds = systemUsers
        .filter(u => u.id !== currUser?.id)
        .map(u => u.id);
      setSelectedUserIds(otherUserIds);
    } else {
      setSelectedUserIds([]);
    }
  };

  // Execute mass multi-user bulk endpoints
  const handleBulkAction = async (action: "suspend" | "activate" | "delete") => {
    if (selectedUserIds.length === 0) return;
    const confirmMessage = `Are you sure you want to perform mass ${action} on ${selectedUserIds.length} users?`;
    if (!window.confirm(confirmMessage)) return;

    try {
      const data = await apiFetch("/api/admin/users/bulk", {
        method: "POST",
        body: JSON.stringify({ action, ids: selectedUserIds })
      });
      showToast(data.message || `Bulk ${action} executed successfully`, "success");
      setSelectedUserIds([]);
      loadDashboardData();
    } catch (err: any) {
      showToast(err.message || "Failed to execute bulk operation", "error");
    }
  };

  // Launch edit profile flow
  const startEditingUser = (user: UserProfile) => {
    setEditingUser(user);
    setEditUserName(user.name);
    setEditUserEmail(user.email);
    setEditUserRole(user.role);
    setEditUserStatus(user.status);
    setEditUserIsVerified(user.isVerified || false);
    setEditUserPassword(""); // leave empty unless resetting
  };

  // Save modified user profile details
  const saveUserEdits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;

    try {
      const data = await apiFetch(`/api/admin/users/${editingUser.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: editUserName,
          email: editUserEmail,
          role: editUserRole,
          status: editUserStatus,
          isVerified: editUserIsVerified,
          password: editUserPassword || undefined
        })
      });

      showToast(data.message || "Profile updated successfully!", "success");
      setEditingUser(null);
      loadDashboardData();
    } catch (err: any) {
      showToast(err.message || "Failed to save profile modifications", "error");
    }
  };

  // Lab triggering helpers
  const triggerLabBruteForceLimit = async () => {
    showToast("Dispatching 5 rapid invalid credentials logins to trigger brute force protections", "info");
    for (let i = 0; i < 5; i++) {
      try {
        await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: "target@demo.com", password: "wrong-password-payload" })
        });
      } catch {}
    }
    showToast("Sent block thresholds! Next login tries for [target@demo.com] from your IP will prompt a lockscreen.", "success");
  };

  const triggerRateLimitTesting = async () => {
    showToast("Pinging rate limiter 105 times rapidly to test burst request denial triggers.", "info");
    let triggersCount = 0;
    for (let i = 0; i < 110; i++) {
      try {
        const r = await fetch("/api/auth/roles", {
          headers: accessToken ? { "Authorization": `Bearer ${accessToken}` } : {}
        });
        if (r.status === 429) {
          triggersCount++;
        }
      } catch {}
    }
    setRateLimitTestsCount(triggersCount);
    if (triggersCount > 0) {
      showToast(`Success! Rate limiter returned [${triggersCount}] HTTP 429 Too Many Requests responses.`, "error");
    } else {
      showToast("Completed! Increase bursts or reduce delay to hit hard throttle thresholds.", "info");
    }
  };


  // Filtering logs
  const filteredLogs = auditLogs.filter(log => {
    const textMatch = 
      log.action.toLowerCase().includes(auditSearch.toLowerCase()) ||
      (log.userEmail && log.userEmail.toLowerCase().includes(auditSearch.toLowerCase())) ||
      log.ip.includes(auditSearch);
    
    if (auditCategory === "all") return textMatch;
    if (auditCategory === "auth") return textMatch && log.action.startsWith("auth.");
    if (auditCategory === "admin") return textMatch && log.action.startsWith("admin.");
    if (auditCategory === "security") return textMatch && log.action.includes("security.");
    return textMatch;
  });

  return (
    <div id="enterprise_security_suite" className="min-h-screen bg-gray-50 text-gray-900 font-sans flex flex-col antialiased">
      
      {/* Dynamic Toast feedback */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -24, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="fixed top-6 right-6 z-50 max-w-sm flex items-start gap-3 p-4 rounded-xl border border-gray-200 bg-white/95 shadow-xl backdrop-blur-md"
            id="global_action_toast"
          >
            {toast.type === "success" && <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />}
            {toast.type === "error" && <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />}
            {toast.type === "info" && <Shield className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />}
            <div>
              <p className="text-[10px] font-mono text-gray-400 uppercase tracking-wider">{toast.type} Notice</p>
              <p className="text-sm font-medium text-gray-800 mt-0.5">{toast.message}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
  
      {/* Main Container */}
      {!accessToken || !currUser ? (
        // ── OUT-OF-DASHBOARD ANONYMOUS AUTH PORTAL ────────────────────────────────
        <div className="flex-grow flex flex-col justify-center items-center px-4 py-16 bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(79,70,229,0.06),rgba(255,255,255,0))]">
          
          <div className="flex items-center gap-3 mb-8">
            <div className="p-2.5 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-600 shadow-sm">
              <Shield className="w-6 h-6" />
            </div>
            <div>
              <span className="font-mono text-indigo-600 text-xs font-semibold uppercase tracking-widest leading-none">Security Suite</span>
              <h1 className="text-xl font-bold font-sans tracking-tight text-gray-900 leading-tight">Lead Gen Enterprise</h1>
            </div>
          </div>
  
          <motion.div 
            initial={{ opacity: 0, y: 12 }} 
            animate={{ opacity: 1, y: 0 }}
            className="w-full max-w-md rounded-xl border border-gray-200 bg-white shadow-xl overflow-hidden p-8"
            id="auth_panel_form"
          >
            {/* Login Frame */}
            {authView === "login" && (
              <form onSubmit={handleLogin} className="space-y-5">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900 tracking-tight">Access Control Central</h2>
                  <p className="text-gray-500 text-xs mt-1">Authenticate through secure credentials to gain access.</p>
                </div>
  
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-mono text-gray-500 font-medium">Gateway Email ID</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                      <input 
                        type="email"
                        value={emailForm}
                        onChange={(e) => setEmailForm(e.target.value)}
                        placeholder="yourname@domain.com"
                        className="w-full pl-10 pr-4 py-2.5 rounded-md border border-gray-200 bg-white text-gray-905 text-sm focus:outline-none focus:border-indigo-500 transition-colors placeholder:text-gray-400"
                        id="login_email_input"
                      />
                    </div>
                  </div>
  
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <label className="text-xs font-mono text-gray-500 font-medium">Cryptographic Password</label>
                      <button 
                        type="button" 
                        onClick={() => setAuthView("forgot")} 
                        className="text-xs font-mono text-indigo-600 hover:text-indigo-850 transition-colors cursor-pointer"
                      >
                        Reset Code?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                      <input 
                        type={showPassword ? "text" : "password"}
                        value={passwordForm}
                        onChange={(e) => setPasswordForm(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-10 pr-10 py-2.5 rounded-md border border-gray-200 bg-white text-gray-905 text-sm focus:outline-none focus:border-indigo-500 transition-colors placeholder:text-gray-400"
                        id="login_password_input"
                      />
                      <button 
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-3.5 text-gray-400 hover:text-gray-600 transition-colors cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
  
                <button 
                  type="submit"
                  className="w-full py-2.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-sm font-semibold transition-colors text-white shadow-sm cursor-pointer"
                  id="submit_login_button"
                >
                  Verify Access Clearance
                </button>
  
                <div className="border-t border-gray-150 pt-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-gray-500">Need personal access credentials?</span>
                    <button 
                      type="button"
                      onClick={() => setAuthView("register")}
                      className="text-xs font-mono text-indigo-600 hover:text-indigo-805 font-semibold cursor-pointer"
                    >
                      Provision Account
                    </button>
                  </div>
                  
                  <div className="flex border-t border-gray-150 pt-3 justify-center gap-1.5 flex-wrap">
                    <p className="text-[10px] font-mono text-center text-gray-400 w-full mb-1">Preset Security Roles Seeds:</p>
                    <button 
                      type="button" 
                      onClick={() => { setEmailForm("admin@company.com"); setPasswordForm("AdminPass123!"); }}
                      className="px-2 py-1 rounded bg-gray-50 border border-gray-200 text-[10px] font-mono text-gray-500 hover:text-gray-700 hover:bg-gray-100 transition-all cursor-pointer"
                    >
                      Admin Account
                    </button>
                    <button 
                      type="button" 
                      onClick={() => { setEmailForm("manager@company.com"); setPasswordForm("ManagerPass123!"); }}
                      className="px-2 py-1 rounded bg-gray-50 border border-gray-200 text-[10px] font-mono text-gray-500 hover:text-gray-700 hover:bg-gray-100 transition-all cursor-pointer"
                    >
                      Manager Account
                    </button>
                    <button 
                      type="button" 
                      onClick={() => { setEmailForm("user@company.com"); setPasswordForm("UserPass123!"); }}
                      className="px-2 py-1 rounded bg-gray-50 border border-gray-200 text-[10px] font-mono text-gray-500 hover:text-gray-700 hover:bg-gray-100 transition-all cursor-pointer"
                    >
                      Standard Account
                    </button>
                  </div>
                </div>
              </form>
            )}
  
            {/* Register Frame */}
            {authView === "register" && (
              <form onSubmit={handleRegister} className="space-y-5">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900 tracking-tight">Provision Enterprise Employee Account</h2>
                  <p className="text-gray-500 text-xs mt-1">Register new credentials. Verified using 12 Rounds Salt constraints.</p>
                </div>
  
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-mono text-gray-500">Full Operational Name</label>
                    <div className="relative">
                      <User className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                      <input 
                        type="text"
                        value={nameForm}
                        onChange={(e) => setNameForm(e.target.value)}
                        placeholder="e.g. Sarah Connor"
                        className="w-full pl-10 pr-4 py-2 rounded-md border border-gray-200 bg-white text-gray-905 text-sm focus:outline-none focus:border-indigo-500 transition-colors placeholder:text-gray-400"
                        id="register_name_input"
                      />
                    </div>
                  </div>
  
                  <div className="space-y-1.5">
                    <label className="text-xs font-mono text-gray-500">Operational Email ID</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                      <input 
                        type="email"
                        value={emailForm}
                        onChange={(e) => setEmailForm(e.target.value)}
                        placeholder="name@company.com"
                        className="w-full pl-10 pr-4 py-2 rounded-md border border-gray-200 bg-white text-gray-905 text-sm focus:outline-none focus:border-indigo-500 transition-colors placeholder:text-gray-400"
                        id="register_email_input"
                      />
                    </div>
                  </div>
  
                  <div className="space-y-1.5">
                    <label className="text-xs font-mono text-gray-500">Secure Cryptographic Password</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                      <input 
                        type={showPassword ? "text" : "password"}
                        value={passwordForm}
                        onChange={(e) => setPasswordForm(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-10 pr-4 py-2 rounded-md border border-gray-200 bg-white text-gray-905 text-sm focus:outline-none focus:border-indigo-500 transition-colors placeholder:text-gray-400"
                        id="register_password_input"
                      />
                    </div>
  
                    {/* Entropy password meter */}
                    {passwordForm && (
                      <div className="mt-2 space-y-1.5">
                        <div className="flex gap-1">
                          {[1, 2, 3, 4].map((step) => (
                            <div 
                              key={step}
                              className={`h-1 flex-1 rounded ${
                                getPasswordStrength(passwordForm) >= step 
                                  ? getPasswordStrength(passwordForm) <= 2 
                                    ? "bg-rose-500" 
                                    : getPasswordStrength(passwordForm) === 3 
                                      ? "bg-amber-400" 
                                      : "bg-emerald-500"
                                  : "bg-gray-100"
                              }`}
                            />
                          ))}
                        </div>
                        <p className="text-[10px] font-mono text-gray-400 leading-none">
                          Password Strength Status: {" "}
                          <span className="font-bold">
                            {getPasswordStrength(passwordForm) === 1 && "Extremely Weak"}
                            {getPasswordStrength(passwordForm) === 2 && "Vulnerable"}
                            {getPasswordStrength(passwordForm) === 3 && "Secure (Acceptable)"}
                            {getPasswordStrength(passwordForm) === 4 && "Enterprise Hardened (Strong)"}
                          </span>
                        </p>
                      </div>
                    )}
                  </div>
                </div>
  
                <button 
                  type="submit"
                  className="w-full py-2.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-sm font-semibold transition-colors text-white shadow-sm cursor-pointer"
                  id="submit_register_button"
                >
                  Generate Private Keys
                </button>
  
                <div className="flex items-center justify-between border-t border-gray-100 pt-4">
                  <span className="text-xs text-gray-500">Already registered in the directory?</span>
                  <button 
                    type="button"
                    onClick={() => { setAuthView("login"); }}
                    className="text-xs font-mono text-indigo-600 hover:text-indigo-805 font-semibold cursor-pointer"
                  >
                    Gain Access Instead
                  </button>
                </div>
              </form>
            )}
  
            {/* Forgot frame */}
            {authView === "forgot" && (
              <form onSubmit={handleForgotPassword} className="space-y-5">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900 tracking-tight">Vulnerability Recovery Engine</h2>
                  <p className="text-gray-500 text-xs mt-1">Submit email to issue password reset token.</p>
                </div>
  
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-mono text-gray-500">Recovery Email ID</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                      <input 
                        type="email"
                        value={forgotEmail}
                        onChange={(e) => setForgotEmail(e.target.value)}
                        placeholder="yourname@domain.com"
                        className="w-full pl-10 pr-4 py-2 rounded-md border border-gray-200 bg-white text-gray-905 text-sm focus:outline-none focus:border-indigo-500 transition-colors"
                        id="forgot_email_input"
                      />
                    </div>
                  </div>
                </div>
  
                <button 
                  type="submit"
                  className="w-full py-2.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-sm font-semibold transition-colors text-white cursor-pointer"
                >
                  Disburse Reset Tokens
                </button>
  
                <button 
                  type="button"
                  onClick={() => setAuthView("login")}
                  className="w-full py-2 rounded-md border border-gray-200 bg-white hover:bg-gray-50 text-xs font-mono transition-colors text-gray-500 cursor-pointer mt-2"
                >
                  Cancel Recovery
                </button>
              </form>
            )}
  
            {/* Reset password frame */}
            {authView === "reset" && (
              <form onSubmit={handleResetPassword} className="space-y-5">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900 tracking-tight">Override Cryptography Credentials</h2>
                  <p className="text-gray-500 text-xs mt-1">Specify reset token code in order to assert new password.</p>
                </div>
  
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-mono text-gray-500">Audit Reset Token Code</label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                      <input 
                        type="text"
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                        placeholder="reset_xxxxxxxxxxxxxx"
                        className="w-full pl-10 pr-4 py-2 rounded-md border border-gray-200 bg-white text-gray-905 text-sm focus:outline-none focus:border-indigo-500 transition-colors font-mono"
                        id="reset_token_input"
                      />
                    </div>
                  </div>
  
                  <div className="space-y-1.5">
                    <label className="text-xs font-mono text-gray-500">Assert New Cryptographic Password</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                      <input 
                        type="password"
                        value={resetPassword}
                        onChange={(e) => setResetPassword(e.target.value)}
                        placeholder="Enter secure new password"
                        className="w-full pl-10 pr-4 py-2 rounded-md border border-gray-200 bg-white text-gray-955 text-sm focus:outline-none focus:border-indigo-500 transition-colors"
                        id="reset_password_field"
                      />
                    </div>
                  </div>
                </div>
  
                <button 
                  type="submit"
                  className="w-full py-2.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-sm font-semibold transition-colors text-white cursor-pointer"
                >
                  Save New Cryptographic Keys
                </button>
              </form>
            )}
  
          </motion.div>
        </div>
      ) : (
        // ── IN-DASHBOARD SaaS CONTROL CENTER ──────────────────────────────────────
        <div className="flex-grow flex flex-col">
          
          {/* Header Navigation Bar */}
          <nav className="border-b border-gray-200 bg-white px-6 py-4 flex flex-wrap gap-4 items-center justify-between sticky top-0 z-30 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-indigo-50 border border-indigo-100 text-indigo-600 rounded-lg">
                <Shield className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-sm font-bold font-sans tracking-tight text-gray-900">LeadGen Secure Enterprise Workspace</h1>
                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-100 text-[9px] font-mono uppercase text-indigo-600 font-bold">Prod Mode</span>
                </div>
                <p className="text-[10px] text-gray-400 font-mono">AUTHORIZED GATEWAY ID: {currUser.id}</p>
              </div>
            </div>

            {/* Profile context bar */}
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-gray-50 border border-gray-200">
                <img 
                  src={currUser.avatar || "https://api.dicebear.com/7.x/initials/svg?seed=" + currUser.email} 
                  alt="Avatar" 
                  className="w-6 h-6 rounded-full border border-gray-200" 
                  referrerPolicy="no-referrer"
                />
                <div className="leading-tight text-left">
                  <p className="text-xs font-semibold text-gray-800">{currUser.name || currUser.email}</p>
                  <p className="text-[9px] text-gray-500 leading-none mt-0.5 font-mono">
                    Role: <span className="text-indigo-600 font-bold capitalize">{currUser.role}</span> | Status: <span className="text-emerald-600 font-semibold uppercase">{currUser.status}</span>
                  </p>
                </div>
              </div>

              <button 
                onClick={handleLogout}
                className="p-2 rounded-lg bg-white hover:bg-rose-50 border border-gray-200 hover:border-rose-300 text-gray-400 hover:text-rose-600 transition-all cursor-pointer shadow-sm"
                title="Disconnect JWT session"
                id="header_logout_trigger"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </nav>

          {/* Main Workspace Frame */}
          <div className="flex-grow grid grid-cols-1 lg:grid-cols-12 gap-6 p-6 max-w-7xl w-full mx-auto">
            
            {/* Sidebar with Navigation Tabs info */}
            <div className="lg:col-span-3 flex flex-col gap-2">
              <p className="text-[10px] font-mono text-gray-400 uppercase px-3 mb-1 font-bold">Identity & Protection Tabs</p>
              
              <button 
                onClick={() => setActiveTab("security")}
                className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm text-left transition-all font-medium cursor-pointer border ${
                  activeTab === "security" 
                    ? "bg-indigo-50 border-indigo-200/50 text-indigo-700 shadow-sm" 
                    : "border-transparent text-gray-600 hover:text-gray-900 hover:bg-gray-100"
                }`}
              >
                <KeyRound className="w-4 h-4" />
                <span>Sessions & Accounts</span>
              </button>

              <button 
                onClick={() => setActiveTab("rbac")}
                className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm text-left transition-all font-medium cursor-pointer border ${
                  activeTab === "rbac" 
                    ? "bg-indigo-50 border-indigo-200/50 text-indigo-700 shadow-sm" 
                    : "border-transparent text-gray-600 hover:text-gray-900 hover:bg-gray-100"
                }`}
              >
                <Shield className="w-4 h-4" />
                <span>RBAC Controls Matrix</span>
              </button>

              <button 
                onClick={() => setActiveTab("users")}
                className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm text-left transition-all font-medium cursor-pointer border ${
                  activeTab === "users" 
                    ? "bg-indigo-50 border-indigo-200/50 text-indigo-700 shadow-sm" 
                    : "border-transparent text-gray-600 hover:text-gray-900 hover:bg-gray-100"
                }`}
              >
                <Users className="w-4 h-4" />
                <span className="flex-grow">SaaS User Directory</span>
                {currUser.role !== UserRole.ADMIN && (
                   <Lock className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                )}
              </button>

              <button 
                onClick={() => setActiveTab("audit")}
                className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm text-left transition-all font-medium cursor-pointer border ${
                  activeTab === "audit" 
                    ? "bg-indigo-50 border-indigo-200/50 text-indigo-700 shadow-sm" 
                    : "border-transparent text-gray-600 hover:text-gray-900 hover:bg-gray-100"
                }`}
              >
                <Activity className="w-4 h-4" />
                <span className="flex-grow">Security Audit Logs</span>
                {currUser.role !== UserRole.ADMIN && (
                   <Lock className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                )}
              </button>

              <div className="border-t border-gray-200 my-4 pt-4">
                <p className="text-[10px] font-mono text-gray-400 uppercase px-3 mb-2 font-bold">Pentest Lab Suite</p>
                <button 
                  onClick={() => setActiveTab("lab")}
                  className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm text-left transition-all font-medium cursor-pointer border ${
                    activeTab === "lab" 
                      ? "bg-amber-50 border-amber-250 text-amber-700 shadow-sm" 
                      : "border-transparent text-gray-600 hover:text-gray-900 hover:bg-gray-100"
                  }`}
                >
                  <Terminal className="w-4 h-4" />
                  <span>Interactive Pentest Lab</span>
                </button>
              </div>

              <div className="border-t border-gray-200 my-4 pt-4">
                <p className="text-[10px] font-mono text-gray-400 uppercase px-3 mb-2 font-bold">Lead Generation CRM</p>
                <button 
                  onClick={() => setActiveTab("leads")}
                  className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm text-left transition-all font-medium cursor-pointer border ${
                    activeTab === "leads" 
                      ? "bg-indigo-50 border-indigo-200/50 text-indigo-700 shadow-sm font-bold" 
                      : "border-transparent text-gray-600 hover:text-gray-900 hover:bg-gray-100"
                  }`}
                  id="crm_leads_tab_button"
                >
                  <Sliders className="w-4 h-4 hover:rotate-12 transition-transform" />
                  <span>Leads Workspace</span>
                </button>
              </div>
            </div>

            {/* Display Body View */}
            <div className="lg:col-span-9">
              <AnimatePresence mode="wait">
                
                {/* 1. SESSIONS & SECURITY PROFILE TAB */}
                {activeTab === "security" && (
                  <motion.div 
                    initial={{ opacity: 0, y: 8 }} 
                    animate={{ opacity: 1, y: 0 }} 
                    exit={{ opacity: 0 }}
                    className="space-y-6"
                  >
                    
                    {/* Active Sessions List */}
                    <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm text-left">
                      <div className="flex flex-wrap gap-4 items-center justify-between border-b border-gray-100 pb-4 mb-5">
                        <div>
                          <h2 className="text-base font-semibold text-gray-900">Active Devices & Sessions Tracker</h2>
                          <p className="text-xs text-gray-400 mt-1">Authorized instances currently holding cryptographic sessions signed to your account.</p>
                        </div>
                        <button 
                          onClick={handleRevokeAllSessions}
                          className="px-3.5 py-1.5 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 hover:text-rose-800 text-xs font-semibold font-mono transition-colors cursor-pointer"
                        >
                          Revoke All Other Sessions
                        </button>
                      </div>

                      {/* Sessions Render */}
                      <div className="space-y-3.5">
                        {activeSessions.map((sess) => (
                          <div 
                            key={sess.id} 
                            className="flex items-center justify-between p-3.5 rounded-lg bg-gray-50 border border-gray-200"
                          >
                            <div className="flex items-center gap-3.5">
                              <div className="p-2.5 rounded bg-white border border-gray-200 text-gray-650">
                                {sess.device.includes("Mobile") ? (
                                  <Smartphone className="w-5 h-5 text-indigo-500" />
                                ) : (
                                  <Laptop className="w-5 h-5 text-indigo-500" />
                                )}
                              </div>
                              <div className="leading-normal">
                                <div className="flex items-center gap-2">
                                  <p className="text-xs font-mono font-bold text-gray-800">{sess.browser} on {sess.device}</p>
                                  {sess.ip === "127.0.0.1" || sess.ip === "::1" ? (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-100 text-[9px] text-emerald-600 font-mono font-semibold">Your Session</span>
                                  ) : null}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 mt-1 text-[10px] text-gray-400 font-mono">
                                  <span className="flex items-center gap-1"><Globe className="w-3 h-3" /> {sess.ip} ({sess.location})</span>
                                  <span className="text-gray-300">•</span>
                                  <span>Last Activity: {new Date(sess.lastActivity).toLocaleTimeString()}</span>
                                </div>
                              </div>
                            </div>
                            <button
                              onClick={() => handleRevokeSession(sess.id)}
                              className="px-2.5 py-1.5 rounded bg-white hover:bg-rose-50 text-gray-555 hover:text-rose-650 border border-gray-200 hover:border-rose-205 text-xs font-mono font-medium transition-colors cursor-pointer"
                            >
                              Terminate
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Social OAuth Linking accounts cards */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-left">
                      
                      {/* Social linker */}
                      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm flex flex-col justify-between text-left">
                        <div>
                          <div className="p-2 rounded bg-indigo-50 border border-indigo-100 text-indigo-600 w-fit mb-4">
                            <KeyRound className="w-5 h-5" />
                          </div>
                          <h2 className="text-sm font-semibold text-gray-900">Enterprise SSO Integration</h2>
                          <p className="text-xs text-gray-400 mt-1">Secure oauth accounts linking with custom verification matching profiles directly.</p>
                        </div>

                        <div className="flex flex-col gap-2.5 mt-6">
                          <div className="flex items-center justify-between px-4 py-2.5 rounded-lg bg-gray-50 border border-gray-200 text-xs font-mono">
                            <span className="font-bold flex items-center gap-2 text-gray-850">
                              <span className="text-rose-500 font-sans font-bold">G</span> Google Integration
                            </span>
                            {linkedAccounts.includes("google") ? (
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 border border-emerald-100 px-1.5 py-0.5 rounded">
                                  ACTIVE SYNC
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleDisconnectSocial("google")}
                                  className="text-[10px] text-rose-600 hover:text-rose-850 underline font-bold cursor-pointer bg-transparent border-none p-0"
                                >
                                  Unlink
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleLinkSocial("google")}
                                className="text-[10px] text-indigo-600 hover:text-indigo-800 hover:bg-indigo-100 transition-colors font-bold bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded cursor-pointer"
                              >
                                Connect Google
                              </button>
                            )}
                          </div>

                          <div className="flex items-center justify-between px-4 py-2.5 rounded-lg bg-gray-50 border border-gray-200 text-xs font-mono">
                            <span className="font-bold flex items-center gap-2 text-gray-850">
                              <span className="text-blue-500 font-sans font-bold">in</span> LinkedIn Integration
                            </span>
                            {linkedAccounts.includes("linkedin") ? (
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 border border-emerald-100 px-1.5 py-0.5 rounded">
                                  ACTIVE SYNC
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleDisconnectSocial("linkedin")}
                                  className="text-[10px] text-rose-600 hover:text-rose-850 underline font-bold cursor-pointer bg-transparent border-none p-0"
                                >
                                  Unlink
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleLinkSocial("linkedin")}
                                className="text-[10px] text-indigo-600 hover:text-indigo-800 hover:bg-indigo-100 transition-colors font-bold bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded cursor-pointer"
                              >
                                Connect LinkedIn
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Password Change Form */}
                      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm text-left">
                        <h2 className="text-sm font-semibold text-gray-900">Cryptographic Key Rotation</h2>
                        <p className="text-xs text-gray-400 mt-1">Regularly updating password hashes prevents brute force matching on database leak exposures.</p>
                        
                        <form onSubmit={handleChangePassword} className="space-y-3.5 mt-4">
                          <div className="space-y-1">
                            <span className="text-[10px] font-mono text-gray-400 font-medium leading-none">Assert Current Password</span>
                            <input 
                              type="password" 
                              value={currentPassword}
                              onChange={(e) => setCurrentPassword(e.target.value)}
                              placeholder="••••••••"
                              className="w-full px-3 py-1.5 rounded border border-gray-200 bg-white text-gray-900 text-xs focus:outline-none focus:border-indigo-500 transition-colors placeholder:text-gray-400"
                            />
                          </div>

                          <div className="space-y-1">
                            <span className="text-[10px] font-mono text-gray-400 font-medium leading-none">New Hardened Password</span>
                            <input 
                              type="password" 
                              value={newPassword}
                              onChange={(e) => setNewPassword(e.target.value)}
                              placeholder="Minimum 8 chars with symbols"
                              className="w-full px-3 py-1.5 rounded border border-gray-200 bg-white text-gray-900 text-xs focus:outline-none focus:border-indigo-500 transition-colors placeholder:text-gray-400"
                            />
                          </div>

                          <button 
                            type="submit" 
                            className="w-full py-1.5 rounded bg-indigo-600 hover:bg-indigo-700 text-xs text-white font-semibold font-mono transition-colors cursor-pointer shadow-sm"
                          >
                            Perform Password Hash Rotation
                          </button>
                        </form>
                      </div>

                    </div>

                  </motion.div>
                )}


                {/* 2. RBAC LAWS MATRIX SHEET */}
                {activeTab === "rbac" && (
                  <motion.div 
                    initial={{ opacity: 0, y: 8 }} 
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm text-left space-y-6"
                  >
                    <div>
                      <h2 className="text-base font-semibold text-gray-900">Role-Based Access Control (RBAC) Entitlements Sheet</h2>
                      <p className="text-xs text-gray-400 mt-1">Granular SaaS scope mappings defined securely on server middleware layers to prevent privilege escalations.</p>
                    </div>

                    {/* Matrix Graph Grid */}
                    <div className="overflow-x-auto border border-gray-200 rounded-lg bg-white">
                      <table className="w-full text-xs font-mono text-left">
                        <thead>
                          <tr className="border-b border-gray-200 bg-gray-50 text-gray-750">
                            <th className="p-4 text-gray-700 font-bold border-r border-gray-200">Operational Scopes</th>
                            <th className="p-4 text-rose-700 text-center border-r border-gray-200">Admin Clearance</th>
                            <th className="p-4 text-amber-700 text-center border-r border-gray-200">Manager Access</th>
                            <th className="p-4 text-indigo-700 text-center">Standard Employee</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-150">
                          {[
                            { scope: "Basic Reads", p: UserPermission.READ, description: "Allows view campaigns/leads dashboard" },
                            { scope: "Lead Form Mutations", p: UserPermission.CREATE, description: "Submit/manipulate leads inputs" },
                            { scope: "Data Deletions", p: UserPermission.DELETE, description: "Drop Leads/Campaigns databases" },
                            { scope: "Modify Permissions / RBAC", p: UserPermission.MANAGE_USERS, description: "Alter roles & activate accounts" },
                            { scope: "Integration Control", p: UserPermission.MANAGE_INTEGRATIONS, description: "Link LinkedIn & Gmail APIs" },
                            { scope: "Corporate Billing Suite", p: UserPermission.MANAGE_BILLING, description: "Update credit card statements" },
                            { scope: "General settings adjustments", p: UserPermission.MANAGE_SETTINGS, description: "Configure system limits" },
                          ].map((row, idx) => (
                            <tr key={idx} className="hover:bg-gray-50/50">
                              <td className="p-4 border-r border-gray-200 font-medium text-left">
                                <p className="text-gray-900 font-semibold">{row.scope}</p>
                                <p className="text-[10px] text-gray-400 mt-0.5">{row.description}</p>
                              </td>
                              <td className="p-4 text-center border-r border-gray-200">
                                <span className="inline-block px-1.5 py-0.5 rounded bg-rose-50 border border-rose-100 text-rose-700 font-bold text-[10px]">CLEARANCE</span>
                              </td>
                              <td className="p-4 text-center border-r border-gray-200">
                                {["Basic Reads", "Lead Form Mutations", "Integration Control", "General settings adjustments"].includes(row.scope) ? (
                                  <span className="inline-block px-1.5 py-0.5 rounded bg-amber-50 border border-amber-100 text-amber-700 font-bold text-[10px]">ALLOWED</span>
                                ) : (
                                  <span className="text-gray-300 font-bold">-</span>
                                )}
                              </td>
                              <td className="p-4 text-center">
                                {["Basic Reads"].includes(row.scope) ? (
                                  <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-100 text-indigo-700 font-bold text-[10px]">ALLOWED</span>
                                ) : (
                                  <span className="text-gray-300 font-bold">-</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="p-4 rounded-lg bg-indigo-50 border border-indigo-100 flex items-start gap-3 text-left">
                      <Shield className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5 animate-pulse" />
                      <div>
                        <p className="text-xs font-bold text-indigo-800">Your Cleared Level: <span className="font-mono uppercase text-indigo-600">{currUser.role}</span></p>
                        <p className="text-[11px] text-gray-500 mt-1 leading-normal">Your assigned profile automatically filters available API pathways. Trying to run disallowed pathways will invoke an access blocked security logger.</p>
                      </div>
                    </div>
                  </motion.div>
                )}


                {/* 3. SAAS USER DIRECTORY PANEL */}
                {activeTab === "users" && (
                  <motion.div 
                    initial={{ opacity: 0, y: 8 }} 
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="space-y-6"
                  >
                    {currUser.role !== UserRole.ADMIN ? (
                      // Unauthorized blocked template
                      <div className="rounded-xl border border-gray-200 bg-white p-12 text-center flex flex-col items-center max-w-lg mx-auto mt-12 shadow-sm">
                        <Lock className="w-12 h-12 text-rose-600 bg-rose-50 p-2.5 rounded-full border border-rose-100 mb-4" />
                        <h3 className="text-base font-semibold text-gray-900">Administrative clearance required</h3>
                        <p className="text-xs text-gray-400 mt-2 leading-relaxed">
                          The User Management Directory is strictly restricted to personnel holding an <span className="font-mono text-rose-600 font-bold">ADMIN</span> security role. Manager and Standard tags have been restricted.
                        </p>
                      </div>
                    ) : (
                      // Complete admin CRUD system
                      <div className="space-y-6">
                        
                        {/* Interactive Seeder Account builder form */}
                        <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm text-left">
                          <h2 className="text-sm font-semibold text-gray-900">Provision Operational User</h2>
                          <p className="text-xs text-gray-400 mt-1 text-left">Quickly seed authentic user registry entries manually matching standard crypt hashes.</p>
                          
                          <form onSubmit={handleAdminCreate} className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-4">
                            <input 
                              type="text" 
                              value={adminCreateName}
                              onChange={(e) => setAdminCreateName(e.target.value)}
                              placeholder="Operational Name"
                              className="px-3 py-1.5 rounded border border-gray-200 bg-white text-gray-900 placeholder:text-gray-400 text-xs focus:outline-none focus:border-indigo-500 transition-colors"
                            />
                            <input 
                              type="email" 
                              value={adminCreateEmail}
                              onChange={(e) => setAdminCreateEmail(e.target.value)}
                              placeholder="Account Email ID"
                              className="px-3 py-1.5 rounded border border-gray-200 bg-white text-gray-900 placeholder:text-gray-400 text-xs focus:outline-none focus:border-indigo-500 transition-colors"
                            />
                            <input 
                              type="password" 
                              value={adminCreatePassword}
                              onChange={(e) => setAdminCreatePassword(e.target.value)}
                              placeholder="Private Password"
                              className="px-3 py-1.5 rounded border border-gray-200 bg-white text-gray-900 placeholder:text-gray-400 text-xs focus:outline-none focus:border-indigo-500 transition-colors"
                            />
                            <div className="flex gap-2">
                              <select 
                                value={adminCreateRole}
                                onChange={(e) => setAdminCreateRole(e.target.value as UserRole)}
                                className="flex-grow px-3 py-1.5 rounded border border-gray-200 bg-white text-xs focus:outline-none focus:border-indigo-500 text-gray-700 transition-colors font-sans"
                              >
                                <option value={UserRole.USER}>Standard User</option>
                                <option value={UserRole.MANAGER}>Manager</option>
                                <option value={UserRole.ADMIN}>Admin</option>
                              </select>
                              <button 
                                type="submit" 
                                className="px-4 bg-indigo-600 hover:bg-indigo-700 rounded text-xs text-white font-mono font-semibold h-full block cursor-pointer shrink-0 transition-colors shadow-sm"
                              >
                                Bootstrap User
                              </button>
                            </div>
                          </form>
                        </div>

                        {/* Profile details editor pane */}
                        {editingUser && (
                          <div className="border border-indigo-200 bg-indigo-50/20 p-5 rounded-xl mb-6 text-xs text-left">
                            <div className="flex items-center justify-between mb-4 border-b border-gray-200 pb-2">
                              <div>
                                <h3 className="text-sm font-semibold text-gray-905">Modify Employee Profile Record</h3>
                                <p className="text-[11px] text-gray-400 mt-0.5">Editing: <span className="font-mono text-indigo-700 font-bold">{editingUser.email}</span></p>
                              </div>
                              <button
                                type="button"
                                onClick={() => setEditingUser(null)}
                                className="text-gray-450 hover:text-gray-700 font-bold text-xs cursor-pointer bg-none border-none"
                              >
                                Close
                              </button>
                            </div>

                            <form onSubmit={saveUserEdits} className="grid grid-cols-1 md:grid-cols-3 gap-4">
                              <div className="space-y-1">
                                <label className="font-mono text-gray-500">Employee Full Name</label>
                                <input
                                  type="text"
                                  value={editUserName}
                                  onChange={(e) => setEditUserName(e.target.value)}
                                  className="w-full px-3 py-1.5 rounded border border-gray-200 bg-white text-gray-900 text-xs focus:outline-none focus:border-indigo-500 transition-colors"
                                />
                              </div>

                              <div className="space-y-1">
                                <label className="font-mono text-gray-500">Employee Registry Email</label>
                                <input
                                  type="email"
                                  value={editUserEmail}
                                  onChange={(e) => setEditUserEmail(e.target.value)}
                                  className="w-full px-3 py-1.5 rounded border border-gray-200 bg-white text-gray-900 text-xs focus:outline-none focus:border-indigo-500 transition-colors"
                                />
                              </div>

                              <div className="space-y-1">
                                <label className="font-mono text-gray-500">Change/Reset Private Password</label>
                                <input
                                  type="password"
                                  value={editUserPassword}
                                  onChange={(e) => setEditUserPassword(e.target.value)}
                                  placeholder="Leave blank to preserve keys"
                                  className="w-full px-3 py-1.5 rounded border border-gray-200 bg-white text-gray-900 text-xs focus:outline-none focus:border-indigo-500 transition-colors placeholder:text-gray-300"
                                />
                              </div>

                              <div className="space-y-1">
                                <label className="font-mono text-gray-500">Security Access Role</label>
                                <select
                                  value={editUserRole}
                                  onChange={(e) => setEditUserRole(e.target.value as UserRole)}
                                  className="w-full px-3 py-1.5 rounded border border-gray-200 bg-white text-gray-700 text-xs focus:outline-none focus:border-indigo-500 transition-colors font-sans"
                                >
                                  <option value={UserRole.USER}>Standard User</option>
                                  <option value={UserRole.MANAGER}>Workspace Manager</option>
                                  <option value={UserRole.ADMIN}>System Administrator</option>
                                </select>
                              </div>

                              <div className="space-y-1">
                                <label className="font-mono text-gray-500">Profile Status Code</label>
                                <select
                                  value={editUserStatus}
                                  onChange={(e) => setEditUserStatus(e.target.value as UserStatus)}
                                  className="w-full px-3 py-1.5 rounded border border-gray-200 bg-white text-gray-700 text-xs focus:outline-none focus:border-indigo-500 transition-colors font-sans"
                                >
                                  <option value={UserStatus.ACTIVE}>ACTIVE (Live)</option>
                                  <option value={UserStatus.PENDING}>PENDING (Verification)</option>
                                  <option value={UserStatus.SUSPENDED}>SUSPENDED (Locked)</option>
                                </select>
                              </div>

                              <div className="space-y-1 flex flex-col justify-end pb-3">
                                <div className="flex items-center gap-2">
                                  <input
                                    type="checkbox"
                                    id="edit_is_verified_checkbox"
                                    checked={editUserIsVerified}
                                    onChange={(e) => setEditUserIsVerified(e.target.checked)}
                                    className="rounded text-indigo-650 cursor-pointer"
                                  />
                                  <label htmlFor="edit_is_verified_checkbox" className="font-mono text-gray-500 select-none cursor-pointer">
                                    Flag Verified SSO
                                  </label>
                                </div>
                              </div>

                              <div className="md:col-span-3 flex justify-end gap-2.5 mt-2 pt-2 border-t border-gray-150">
                                <button
                                  type="button"
                                  onClick={() => setEditingUser(null)}
                                  className="px-4 py-2 rounded border border-gray-200 bg-white hover:bg-gray-50 transition-colors cursor-pointer text-xs"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded shadow-sm cursor-pointer text-xs"
                                >
                                  Commit Profile Changes
                                </button>
                              </div>
                            </form>
                          </div>
                        )}

                        {/* SaaS Bulk User Operations & Selection States Banner */}
                        {selectedUserIds.length > 0 && (
                          <div className="flex items-center justify-between bg-indigo-50 border border-indigo-150 p-3 rounded-lg mb-4 text-xs">
                            <div className="flex items-center gap-2 text-indigo-805">
                              <AlertTriangle className="w-4 h-4 text-amber-500" />
                              <span><strong>{selectedUserIds.length}</strong> system profiles selected for automated processing</span>
                            </div>
                            <div className="flex gap-2">
                              <button
                                onClick={() => handleBulkAction("suspend")}
                                className="px-2.5 py-1 rounded bg-white hover:bg-rose-50 border border-indigo-200 text-rose-600 hover:text-rose-700 font-medium cursor-pointer"
                              >
                                Mass Suspend
                              </button>
                              <button
                                onClick={() => handleBulkAction("activate")}
                                className="px-2.5 py-1 rounded bg-white hover:bg-emerald-50 border border-indigo-200 text-emerald-600 hover:text-emerald-700 font-medium cursor-pointer"
                              >
                                Mass Activate
                              </button>
                              <button
                                onClick={() => handleBulkAction("delete")}
                                className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white font-medium cursor-pointer"
                              >
                                Mass Purge
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Interactive list table */}
                        <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm text-left">
                          <h2 className="text-sm font-semibold text-gray-900">Enterprise Registry Directories</h2>
                          <p className="text-xs text-gray-400 mt-1 mb-4">View active registered system employees, elevate authorization roles, suspend threats, or purge records.</p>
                          
                          <div className="overflow-x-auto border border-gray-200 bg-white rounded-lg">
                            <table className="w-full text-xs font-mono text-left">
                              <thead>
                                <tr className="border-b border-gray-200 bg-gray-50 text-gray-750">
                                  <th className="p-3 text-center w-10 border-r border-gray-200">
                                    <input
                                      type="checkbox"
                                      checked={selectedUserIds.length > 0 && selectedUserIds.length === systemUsers.filter(u => u.id !== currUser?.id).length}
                                      onChange={(e) => handleSelectAllUsers(e.target.checked)}
                                      className="rounded text-indigo-650 cursor-pointer"
                                    />
                                  </th>
                                  <th className="p-3 text-gray-700 font-bold border-r border-gray-200">SaaS Identity</th>
                                  <th className="p-3 text-gray-700 font-bold border-r border-gray-200">Clearance Role</th>
                                  <th className="p-3 text-gray-700 font-bold border-r border-gray-200">State Logs</th>
                                  <th className="p-3 text-gray-700 font-bold">Action Adjustments</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-gray-150">
                                {systemUsers.map((user) => (
                                  <tr key={user.id} className="hover:bg-gray-50/50">
                                    <td className="p-3 text-center border-r border-gray-200">
                                      <input
                                        type="checkbox"
                                        disabled={user.id === currUser?.id}
                                        checked={selectedUserIds.includes(user.id)}
                                        onChange={(e) => handleSelectUser(user.id, e.target.checked)}
                                        className="rounded text-indigo-650 cursor-pointer disabled:opacity-30"
                                      />
                                    </td>
                                    <td className="p-3 border-r border-gray-200">
                                      <div className="flex items-center gap-2">
                                        <img src={user.avatar || ""} className="w-6 h-6 rounded-full border border-gray-200" referrerPolicy="no-referrer" />
                                        <div>
                                          <p className="font-semibold text-gray-900">{user.name}</p>
                                          <p className="text-[10px] text-gray-400 leading-none mt-0.5">{user.email}</p>
                                        </div>
                                      </div>
                                    </td>
                                    
                                    <td className="p-3 border-r border-gray-200">
                                      <select
                                        value={user.role}
                                        onChange={(e) => handleAdminRoleChange(user.id, e.target.value as UserRole)}
                                        className="bg-white border border-gray-200 rounded px-2 py-1 text-[11px] text-gray-750 focus:outline-none focus:border-indigo-500 font-sans transition-colors"
                                      >
                                        <option value={UserRole.USER}>User (Std)</option>
                                        <option value={UserRole.MANAGER}>Manager</option>
                                        <option value={UserRole.ADMIN}>Admin</option>
                                      </select>
                                    </td>

                                    <td className="p-3 border-r border-gray-200">
                                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] uppercase font-bold border ${
                                        user.status === UserStatus.ACTIVE ? "bg-emerald-50 border-emerald-100 text-emerald-700" :
                                        user.status === UserStatus.SUSPENDED ? "bg-rose-50 border-rose-100 text-rose-700 animate-pulse" :
                                        "bg-amber-50 border-amber-100 text-amber-700"
                                      }`}>
                                        {user.status}
                                      </span>
                                    </td>

                                    <td className="p-3">
                                      <div className="flex gap-1.5 items-center">
                                        <button
                                          type="button"
                                          onClick={() => startEditingUser(user)}
                                          className="px-2 py-1 rounded bg-white hover:bg-slate-50 text-indigo-600 hover:text-indigo-800 border border-gray-200 hover:border-slate-300 transition-colors cursor-pointer text-[10px] font-sans"
                                          title="Modify complete user details"
                                        >
                                          Edit Profile
                                        </button>

                                        {user.status === UserStatus.ACTIVE ? (
                                          <button
                                            onClick={() => handleAdminStatusChange(user.id, UserStatus.SUSPENDED)}
                                            className="px-2 py-1 rounded bg-white hover:bg-rose-50 text-gray-500 hover:text-rose-650 border border-gray-200 hover:border-rose-300 transition-colors cursor-pointer text-[10px] font-sans"
                                            title="Suspend user and revoke active sessions"
                                          >
                                            Suspend
                                          </button>
                                        ) : (
                                          <button
                                            onClick={() => handleAdminStatusChange(user.id, UserStatus.ACTIVE)}
                                            className="px-2 py-1 rounded bg-white hover:bg-emerald-50 text-gray-500 hover:text-emerald-650 border border-gray-200 hover:border-emerald-300 transition-colors cursor-pointer text-[10px] font-sans"
                                          >
                                            Activate
                                          </button>
                                        )}

                                        <button
                                          disabled={user.id === currUser?.id}
                                          onClick={() => handleAdminDeleteUser(user.id)}
                                          className="px-2 py-1 rounded bg-white disabled:opacity-40 hover:bg-rose-50 text-rose-600 border border-gray-200 hover:border-rose-300 transition-colors cursor-pointer"
                                          title="Purge account record"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>

                      </div>
                    )}
                  </motion.div>
                )}


                {/* 4. CHRONOLOGICAL STREAM OF SECURITY AUDIT LOGS */}
                {activeTab === "audit" && (
                  <motion.div 
                    initial={{ opacity: 0, y: 8 }} 
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="space-y-6"
                  >
                    {currUser.role !== UserRole.ADMIN ? (
                      // Block unauthorized
                      <div className="rounded-xl border border-gray-200 bg-white p-12 text-center flex flex-col items-center max-w-lg mx-auto mt-12 shadow-sm">
                        <Lock className="w-12 h-12 text-rose-600 bg-rose-50 p-2.5 rounded-full border border-rose-100 mb-4" />
                        <h3 className="text-base font-semibold text-gray-900">Administrative privilege requested</h3>
                        <p className="text-xs text-gray-400 mt-2 leading-relaxed">
                          Only Personnel holding verified <span className="font-mono text-rose-600 font-bold">ADMIN</span> role designations can query the core infrastructure security log channels.
                        </p>
                      </div>
                    ) : (
                      // Real operational streams
                      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm text-left space-y-4">
                        <div className="flex flex-wrap gap-4 items-center justify-between border-b border-gray-150 pb-4">
                          <div>
                            <h2 className="text-sm font-semibold text-gray-900">Unified Corporate Security Logs</h2>
                            <p className="text-xs text-gray-400 mt-1">Real-time system telemetry logging registered logins, token rotation requests, status changes, and privilege alerts.</p>
                          </div>
                          
                          {/* Search Filters list */}
                          <div className="flex gap-2.5">
                            <div className="relative">
                              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2.5" />
                              <input 
                                type="text"
                                value={auditSearch}
                                onChange={(e) => setAuditSearch(e.target.value)}
                                placeholder="Search IP or event..."
                                className="pl-8 pr-3 py-1.5 rounded bg-white border border-gray-200 text-xs text-gray-800 placeholder:text-gray-400 focus:outline-none focus:border-indigo-500 transition-colors"
                              />
                            </div>
                            
                            <select
                              value={auditCategory}
                              onChange={(e) => setAuditCategory(e.target.value)}
                              className="px-2 py-1.5 rounded bg-white border border-gray-200 text-xs text-gray-700 focus:outline-none focus:border-indigo-500 cursor-pointer font-sans transition-colors"
                            >
                              <option value="all">All Logs Types</option>
                              <option value="auth">Auth Events Only</option>
                              <option value="admin">Admin Actions Only</option>
                              <option value="security">Security Breaches Only</option>
                            </select>
                          </div>
                        </div>

                        {/* Stream rows */}
                        <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-1">
                          {filteredLogs.map((log) => (
                            <div 
                              key={log.id} 
                              className="p-3 rounded bg-gray-50 border border-gray-150 leading-normal hover:border-gray-350 hover:bg-gray-100/40 transition-all text-left"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase border ${
                                  log.action.includes("failed") || log.action.includes("denied") 
                                    ? "bg-rose-50 border-rose-100 text-rose-700 animate-pulse" 
                                    : log.action.startsWith("admin.") 
                                      ? "bg-amber-50 border-amber-100 text-amber-700" 
                                      : "bg-indigo-50 border-indigo-100 text-indigo-700"
                                }`}>
                                  {log.action}
                                </span>
                                <span className="text-[10px] font-mono text-gray-400">
                                  {new Date(log.createdAt).toLocaleString()}
                                </span>
                              </div>

                              <div className="mt-2 text-xs text-gray-600 font-sans text-left">
                                Targeted Operator:{" "}
                                <span className="font-mono text-gray-800 font-semibold">{log.userEmail || "System/Public User"}</span>
                              </div>

                              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-gray-400 font-mono text-left">
                                <span>Network Source IP: <span className="text-gray-600">{log.ip}</span></span>
                                <span className="text-gray-300">•</span>
                                <span className="truncate max-w-sm">Agent Client: <span className="text-gray-600">{log.userAgent}</span></span>
                              </div>

                              {log.metadata && (
                                <div className="mt-2 p-2 rounded bg-gray-100 border border-gray-250 text-[10px] text-gray-500 font-mono overflow-x-auto whitespace-pre text-left">
                                  {JSON.stringify(JSON.parse(log.metadata), null, 2)}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>

                      </div>
                    )}
                  </motion.div>
                )}


                {/* 5. INTERACTIVE SAAS PLAYGROUND PENTEST CLINIC */}
                {activeTab === "lab" && (
                  <motion.div 
                    initial={{ opacity: 0, y: 8 }} 
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="space-y-6"
                  >
                    
                    <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm text-left">
                      <div className="flex items-center gap-3 border-b border-gray-150 pb-3 mb-4">
                        <Terminal className="w-5 h-5 text-amber-500" />
                        <div>
                          <h2 className="text-sm font-semibold text-gray-900">SaaS Pentesting Clinic Mode</h2>
                          <p className="text-xs text-gray-400 mt-1">Simulate malicious actions like brute force bursts or high-density IP spoof attacks in real-time to watch protective shields trigger instantly.</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        
                        {/* Brute force scenario card */}
                        <div className="p-4.5 rounded-lg bg-gray-50 border border-gray-200 space-y-3">
                          <h3 className="text-xs font-mono font-bold text-gray-800 flex items-center gap-1.5">
                            <Lock className="w-4 h-4 text-rose-500" />
                            Lockout Trigger Simulation
                          </h3>
                          <p className="text-[11px] text-gray-500 leading-normal">
                            Our system tracks repeated authentication failures per email/IP block. Hit 5 errors and the IP database suspends credential parsing for 15 minutes to defeat dictionary attacks.
                          </p>
                          
                          <div className="p-2.5 rounded bg-white border border-gray-200 flex items-center justify-between text-[11px]">
                            <span className="text-gray-450">Total Simulated Fails Registered:</span>
                            <span className="font-mono text-rose-600 font-bold">{failedAttemptsCount} / 5</span>
                          </div>

                          <button
                            onClick={triggerLabBruteForceLimit}
                            className="w-full py-1.5 rounded bg-rose-50 hover:bg-rose-100 border border-rose-200 hover:border-rose-300 text-rose-700 text-xs font-semibold font-mono transition-all cursor-pointer shadow-sm"
                          >
                            Execute Bursts of 5 Auth Failures
                          </button>
                        </div>

                        {/* Rate Limit scenario card */}
                        <div className="p-4.5 rounded-lg bg-gray-50 border border-gray-200 space-y-3">
                          <h3 className="text-xs font-mono font-bold text-gray-800 flex items-center gap-1.5">
                            <Sliders className="w-4 h-4 text-indigo-500" />
                            Burst Request Denial (IP Throttle)
                          </h3>
                          <p className="text-[11px] text-gray-500 leading-normal">
                            Express middleware inspects request counts per IP. Triggering high densities returns HTTP Status 429 Too Many Requests to prevent distributed availability degradation (DDoS).
                          </p>

                          <div className="p-2.5 rounded bg-white border border-gray-200 flex items-center justify-between text-[11px]">
                            <span className="text-gray-450">Throttled HTTP 429 Codes Caught:</span>
                            <span className="font-mono text-indigo-600 font-bold">{rateLimitTestsCount} Throttles</span>
                          </div>

                          <button
                            onClick={triggerRateLimitTesting}
                            className="w-full py-1.5 rounded bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 hover:border-indigo-305 text-indigo-700 text-xs font-semibold font-mono transition-all cursor-pointer shadow-sm"
                          >
                            Exceed IP Speed Thresholds Group Pings
                          </button>
                        </div>

                      </div>
                    </div>

                  </motion.div>
                )}

                {/* 6. LEADS GENERATION CRM WORKSPACE */}
                {activeTab === "leads" && (
                  <motion.div 
                    initial={{ opacity: 0, y: 8 }} 
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="space-y-6"
                  >
                    <LeadsWorkspace token={accessToken || ""} currUser={currUser!} />
                  </motion.div>
                )}


              </AnimatePresence>
            </div>

          </div>

          {/* Footer information section */}
          <footer className="border-t border-gray-200 bg-gray-50 px-6 py-4 mt-auto text-center font-mono text-[9px] text-gray-400">
            <p>LeadGen Enterprise ID Module Version 4.8 | JWT Signature algs: HS256 | CSP Strict Profiles: ON</p>
          </footer>

        </div>
      )}

    </div>
  );
}
