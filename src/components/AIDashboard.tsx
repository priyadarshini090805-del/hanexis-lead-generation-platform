import React, { useState, useEffect } from "react";
import { 
  Sparkles, History, Bookmark, Award, HelpCircle, 
  Copy, Check, Star, Trash2, FolderPlus, Search, 
  Sliders, MessageSquare, Compass, Send, RotateCw, 
  BarChart2, FileText, TrendingUp, AlertCircle, X, ChevronRight, User
} from "lucide-react";
import { Lead, AIGeneration, AITemplate, AIUsage } from "../types.js";

interface AIDashboardProps {
  token: string;
  currUser: { id: string; email: string; role: string; name?: string | null };
  leads: Lead[];
  onBack: () => void;
  initialLeadId?: string | null;
}

export const AIDashboard: React.FC<AIDashboardProps> = ({
  token,
  currUser,
  leads,
  onBack,
  initialLeadId = null
}) => {
  // Navigation tabs of original dashboard design code
  const [activeSubTab, setActiveSubTab] = useState<"generator" | "library" | "history" | "analytics">("generator");
  
  // Component lists
  const [history, setHistory] = useState<AIGeneration[]>([]);
  const [templates, setTemplates] = useState<AITemplate[]>([]);
  const [usageStats, setUsageStats] = useState<any[]>([]);
  
  // Loading & notification state indicators
  const [loading, setLoading] = useState(false);
  const [submittingTemplate, setSubmittingTemplate] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Generator inputs
  const [selectedLeadId, setSelectedLeadId] = useState<string>(initialLeadId || "");
  const [selectedType, setSelectedType] = useState<"connection" | "followup" | "pitch" | "email" | "linkedin">("connection");
  const [selectedTone, setSelectedTone] = useState<string>("Professional");
  const [selectedLength, setSelectedLength] = useState<string>("Medium");
  const [selectedObjective, setSelectedObjective] = useState<string>("Book Meeting");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [customInstructions, setCustomInstructions] = useState<string>("");
  const [generatedResult, setGeneratedResult] = useState<AIGeneration | null>(null);

  // Templates Editor modal
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState("");
  const [newTemplateCategory, setNewTemplateCategory] = useState<"connection" | "followup" | "pitch" | "email" | "linkedin">("connection");
  const [newTemplateType, setNewTemplateType] = useState("Professional");
  const [newTemplatePrompt, setNewTemplatePrompt] = useState("");

  // Library & History searching and filtering variables
  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<string>("all");
  const [showOnlyFavorites, setShowOnlyFavorites] = useState(false);

  // Load backend sources on wake
  useEffect(() => {
    fetchHistoryAndTemplates();
    fetchUsageStatistics();
  }, [token]);

  const fetchHistoryAndTemplates = async () => {
    try {
      setErrorMsg("");
      const [histRes, tplRes] = await Promise.all([
        fetch("/api/ai/history", {
          headers: { "Authorization": `Bearer ${token}` }
        }),
        fetch("/api/ai/templates", {
          headers: { "Authorization": `Bearer ${token}` }
        })
      ]);

      const histData = await histRes.json();
      const tplData = await tplRes.json();

      if (histData.success) setHistory(histData.history);
      if (tplData.success) {
        setTemplates(tplData.templates);
        // Pre-select first template matching active category if none chosen
        const matching = tplData.templates.filter((t: AITemplate) => t.category === selectedType);
        if (matching.length > 0) {
          setSelectedTemplateId(matching[0].id);
        }
      }
    } catch (err: any) {
      setErrorMsg("Failed to synchronize central prompt and generations library");
    }
  };

  const fetchUsageStatistics = async () => {
    try {
      const res = await fetch("/api/ai/usage", {
        headers: { "Authorization": `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setUsageStats(data.analytics);
      }
    } catch (err) {
      console.error("Usage tracking analytical mapping failed", err);
    }
  };

  // Synchronize template match selection when type category alters
  useEffect(() => {
    const matching = templates.filter(t => t.category === selectedType);
    if (matching.length > 0) {
      setSelectedTemplateId(matching[0].id);
    } else {
      setSelectedTemplateId("");
    }
  }, [selectedType, templates]);

  // Handle Generation action
  const handleGenerate = async () => {
    setLoading(true);
    setErrorMsg("");
    setSuccessMsg("");
    setGeneratedResult(null);

    const activeTemplate = templates.find(t => t.id === selectedTemplateId);
    const body = {
      leadId: selectedLeadId || undefined,
      tone: selectedTone,
      length: selectedLength,
      objective: selectedObjective,
      customInstructions: customInstructions ? customInstructions.trim() : activeTemplate?.promptText
    };

    let endpoint = "/api/ai/generate-message";
    if (selectedType === "followup") endpoint = "/api/ai/generate-followup";
    else if (selectedType === "pitch") endpoint = "/api/ai/generate-pitch";
    else if (selectedType === "email") endpoint = "/api/ai/generate-email";
    else if (selectedType === "linkedin") endpoint = "/api/ai/generate-linkedin";

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify(body)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || "Failed to parse generation content");
      }

      setGeneratedResult(data);
      setSuccessMsg("Outreach context successfully personalized!");
      
      // Update historical references
      fetchHistoryAndTemplates();
      fetchUsageStatistics();
    } catch (err: any) {
      setErrorMsg(err.message || "Encountered server connection issue during generation.");
    } finally {
      setLoading(false);
    }
  };

  // Star/Favorite toggle
  const toggleFavorite = async (id: string) => {
    try {
      const res = await fetch(`/api/ai/history/${id}/favorite`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        // Redraw lists
        setHistory(prev => prev.map(item => item.id === id ? { ...item, isFavorite: data.generation.isFavorite } : item));
        if (generatedResult?.id === id) {
          setGeneratedResult(prev => prev ? { ...prev, isFavorite: data.generation.isFavorite } : null);
        }
      }
    } catch (err) {
      setErrorMsg("Could not star selected message.");
    }
  };

  // CRM Message Library Save toggle
  const toggleLibrarySave = async (id: string) => {
    try {
      const res = await fetch(`/api/ai/history/${id}/library`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setHistory(prev => prev.map(item => item.id === id ? { ...item, isSaved: data.generation.isSaved } : item));
        if (generatedResult?.id === id) {
          setGeneratedResult(prev => prev ? { ...prev, isSaved: data.generation.isSaved } : null);
        }
        setSuccessMsg(data.generation.isSaved ? "Saved to message outreach library!" : "Removed from CRM library.");
      }
    } catch (err) {
      setErrorMsg("Failed to change library status of message.");
    }
  };

  // Clipboard copy helper
  const handleCopyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Create custom AI prompt template
  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTemplateName || !newTemplatePrompt) {
      setErrorMsg("Please provide all template definitions.");
      return;
    }

    setSubmittingTemplate(true);
    try {
      const res = await fetch("/api/ai/templates", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          name: newTemplateName,
          category: newTemplateCategory,
          type: newTemplateType,
          promptText: newTemplatePrompt
        })
      });

      const data = await res.json();
      if (data.success) {
        setTemplates(prev => [...prev, data.template]);
        setShowTemplateModal(false);
        setNewTemplateName("");
        setNewTemplatePrompt("");
        setSuccessMsg(`Created customized template: ${data.template.name}`);
      } else {
        setErrorMsg(data.error || "Could not instantiate custom prompt.");
      }
    } catch (err) {
      setErrorMsg("Failed to add template.");
    } finally {
      setSubmittingTemplate(false);
    }
  };

  // Remove custom prompt template
  const handleDeleteTemplate = async (id: string) => {
    if (!window.confirm("Are you sure you want to delete this custom template?")) return;
    try {
      const res = await fetch(`/api/ai/templates/${id}`, {
        method: "DELETE",
        headers: { "Authorization": `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setTemplates(prev => prev.filter(t => t.id !== id));
        setSuccessMsg("Template deleted successfully.");
      } else {
        setErrorMsg(data.error || "Cannot delete system templates.");
      }
    } catch (err) {
      setErrorMsg("Failed to delete template.");
    }
  };

  // Filter lists matching user requirements
  const filteredHistory = history.filter(item => {
    const matchesSearch = 
      item.generatedText.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (item.prompt && item.prompt.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (item.tone && item.tone.toLowerCase().includes(searchQuery.toLowerCase()));
    
    const matchesType = filterType === "all" || item.type === filterType;
    const matchesFav = !showOnlyFavorites || item.isFavorite;

    return matchesSearch && matchesType && matchesFav;
  });

  const librarySavedMessages = history.filter(item => {
    if (!item.isSaved) return false;
    const matchesSearch = 
      item.generatedText.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (item.prompt && item.prompt.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesType = filterType === "all" || item.type === filterType;
    const matchesFav = !showOnlyFavorites || item.isFavorite;

    return matchesSearch && matchesType && matchesFav;
  });

  const selectedLead = leads.find(l => l.id === selectedLeadId);

  // Quotas calculus metrics
  const todayDate = new Date().toISOString().split("T")[0];
  const userTodayUsage = usageStats.find(u => u.date === todayDate) || { totalTokens: 0, costEstimate: 0 };
  const dailyCostPercent = Math.min(100, (userTodayUsage.costEstimate / 5.0) * 100);
  const dailyTokenPercent = Math.min(100, (userTodayUsage.totalTokens / 500000) * 100);

  return (
    <div className="w-full text-gray-800 antialiased font-sans flex flex-col gap-6 select-none" id="ai_personalization_view">
      {/* Dynamic SubHeader */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 border-b border-gray-100 pb-5">
        <div className="text-left">
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg shrink-0">
              <Sparkles className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-xl font-bold text-gray-900 tracking-tight flex items-center gap-1.5">
                <span>AI Personalization Command Center</span>
              </h1>
              <p className="text-xs text-gray-500 mt-0.5">
                Tailor human-like, context-aware outreaches using dynamic lead profile data.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start md:self-center">
          <button
            onClick={onBack}
            className="px-3.5 py-1.5 text-xs font-semibold text-gray-650 bg-white border border-gray-200 hover:bg-gray-50 rounded-lg shadow-sm cursor-pointer transition-colors"
          >
            Back to Active Pipeline
          </button>
        </div>
      </div>

      {/* Quota gauges & Notification banners */}
      {errorMsg && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-medium text-emerald-700 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Segment controls */}
      <div className="flex border-b border-gray-200 gap-1 mt-1">
        <button
          onClick={() => { setActiveSubTab("generator"); setErrorMsg(""); }}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            activeSubTab === "generator" 
              ? "border-indigo-600 text-indigo-600" 
              : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI Generator Panel</span>
          </div>
        </button>

        <button
          onClick={() => { setActiveSubTab("library"); setErrorMsg(""); }}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            activeSubTab === "library"
              ? "border-indigo-600 text-indigo-600"
              : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          <div className="flex items-center gap-1.5">
            <Bookmark className="w-3.5 h-3.5" />
            <span>Outreach Library ({librarySavedMessages.length})</span>
          </div>
        </button>

        <button
          onClick={() => { setActiveSubTab("history"); setErrorMsg(""); }}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            activeSubTab === "history"
              ? "border-indigo-600 text-indigo-600"
              : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          <div className="flex items-center gap-1.5">
            <History className="w-3.5 h-3.5" />
            <span>Generation History ({filteredHistory.length})</span>
          </div>
        </button>

        <button
          onClick={() => { setActiveSubTab("analytics"); setErrorMsg(""); }}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            activeSubTab === "analytics"
              ? "border-indigo-600 text-indigo-600"
              : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          <div className="flex items-center gap-1.5">
            <BarChart2 className="w-3.5 h-3.5" />
            <span>Cost & Quota Controls</span>
          </div>
        </button>
      </div>

      {/* SUB-TABS VIEWS */}

      {/* 1. AI GENERATION WORKSPACE */}
      {activeSubTab === "generator" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Controls Form Area */}
          <div className="lg:col-span-5 bg-white border border-gray-200 rounded-xl shadow-xs p-5 flex flex-col gap-5 text-left">
            <div>
              <h2 className="text-sm font-bold text-gray-901 flex items-center gap-1.5">
                <Sliders className="w-4 h-4 text-indigo-600" />
                <span>Personalization Dossier Setup</span>
              </h2>
              <p className="text-xxs text-gray-400 mt-0.5">Provide a lead target or manual configurations below.</p>
            </div>

            {/* Target Lead Selector */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider">Target CRM Lead Profile</label>
              <select
                value={selectedLeadId}
                onChange={(e) => setSelectedLeadId(e.target.value)}
                className="w-full text-xs border border-gray-250.5 rounded-lg p-2 bg-white focus:outline-none focus:ring-1 focus:ring-indigo-550 transition-all text-gray-805"
              >
                <option value="">-- Workspace General Custom Seed (No Lead Chosen) --</option>
                {leads.map(lead => (
                  <option key={lead.id} value={lead.id}>
                    {lead.fullName} {lead.company ? `(${lead.company})` : ""} - {lead.industry || "General"}
                  </option>
                ))}
              </select>
              {selectedLead && (
                <div className="p-2 bg-slate-50 border border-slate-200.5 rounded-lg text-xxs flex flex-col gap-0.5 text-gray-500">
                  <div className="flex justify-between font-medium">
                    <span>Title: <span className="text-gray-800">{selectedLead.jobTitle || "Professional"}</span></span>
                    <span>Industry: <span className="text-gray-800">{selectedLead.industry || "N/A"}</span></span>
                  </div>
                  <div className="flex justify-between mt-1">
                    <span>Source: <span className="text-indigo-650 underline">{selectedLead.source}</span></span>
                    <span>Tags: <span className="text-gray-850 font-semibold">{selectedLead.tags.join(", ") || "None"}</span></span>
                  </div>
                </div>
              )}
            </div>

            {/* Message Category / Type */}
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider">Campaign Target Category</label>
                <select
                  value={selectedType}
                  onChange={(e: any) => setSelectedType(e.target.value)}
                  className="w-full text-xs border border-gray-250.5 rounded-lg p-2 bg-white text-gray-800 focus:outline-none focus:ring-1 focus:ring-indigo-550"
                >
                  <option value="connection">Connection Sequence</option>
                  <option value="followup">Strategic Follow-Up</option>
                  <option value="pitch">Problem-Solution Pitch</option>
                  <option value="email">Rich Email Template</option>
                  <option value="linkedin">LinkedIn Direct</option>
                </select>
              </div>

              {/* Central template matching */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider">Curation Prompt Template</label>
                <select
                  value={selectedTemplateId}
                  onChange={(e) => setSelectedTemplateId(e.target.value)}
                  disabled={templates.filter(t => t.category === selectedType).length === 0}
                  className="w-full text-xs border border-gray-250.5 rounded-lg p-2 bg-white text-gray-850 focus:outline-none focus:ring-1 focus:ring-indigo-550 disabled:bg-gray-50 disabled:text-gray-400"
                >
                  {templates.filter(t => t.category === selectedType).map(t => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.isSystem ? "Sys" : "Custom"})
                    </option>
                  ))}
                  {templates.filter(t => t.category === selectedType).length === 0 && (
                    <option value="">No templates found</option>
                  )}
                </select>
              </div>
            </div>

            {/* Adaptable tone & options parameters */}
            <div className="grid grid-cols-3 gap-2">
              <div className="flex flex-col gap-1.5">
                <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider">Vocal Tone</label>
                <select
                  value={selectedTone}
                  onChange={(e) => setSelectedTone(e.target.value)}
                  className="w-full text-xxs border border-gray-250.5 rounded-lg p-1.5 bg-white text-gray-805"
                >
                  <option value="Professional">Professional</option>
                  <option value="Friendly">Friendly</option>
                  <option value="Formal">Formal</option>
                  <option value="Executive">Executive</option>
                  <option value="Technical">Technical</option>
                  <option value="Casual">Casual</option>
                  <option value="Persuasive">Persuasive</option>
                  <option value="Consultative">Consultative</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider">Target Length</label>
                <select
                  value={selectedLength}
                  onChange={(e) => setSelectedLength(e.target.value)}
                  className="w-full text-xxs border border-gray-250.5 rounded-lg p-1.5 bg-white text-gray-805"
                >
                  <option value="Short">Short (&lt; 30 words)</option>
                  <option value="Medium">Medium (50-100 words)</option>
                  <option value="Long">Long (150-250 words)</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider">CTA Objective</label>
                <select
                  value={selectedObjective}
                  onChange={(e) => setSelectedObjective(e.target.value)}
                  className="w-full text-xxs border border-gray-250.5 rounded-lg p-1.5 bg-white text-gray-805"
                >
                  <option value="Book Meeting">Book Meeting</option>
                  <option value="Generate Interest">Generate Interest</option>
                  <option value="Start Conversation">Start Conversation</option>
                  <option value="Demo Request">Request Demo</option>
                  <option value="Follow-Up">Follow Up</option>
                  <option value="Reconnect">Reconnect</option>
                </select>
              </div>
            </div>

            {/* Custom parameters direction overrides */}
            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between items-center">
                <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider">Specific Custom Guidelines & Hooks</label>
                <button
                  onClick={() => setShowTemplateModal(true)}
                  className="text-xxs text-indigo-600 hover:text-indigo-850 font-bold transition-all"
                >
                  + Add Central Template
                </button>
              </div>
              <textarea
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                placeholder="Ex. Encourage peer collaboration on SaaS scale. Remind them of current API vulnerabilities."
                className="w-full h-24 text-xs border border-gray-250.5 rounded-lg p-2 focus:outline-none focus:ring-1 focus:ring-indigo-550 text-gray-805"
              />
            </div>

            {/* Call Action button */}
            <button
              onClick={handleGenerate}
              disabled={loading}
              className="w-full py-2.5 bg-indigo-600 hover:bg-slate-900 duration-150 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-sm transition-colors disabled:bg-gray-300 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <RotateCw className="w-4 h-4 animate-spin text-white shrink-0" />
                  <span>Synthesizing Authentic Context...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>Generate Personalized Message</span>
                </>
              )}
            </button>
          </div>

          {/* Interactive Result Output Panel Area */}
          <div className="lg:col-span-7 flex flex-col gap-4 text-left">
            <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-5 min-h-[420px] flex flex-col justify-between">
              {/* Header result metadata */}
              <div>
                <div className="flex justify-between items-start border-b border-gray-100 pb-3 mb-4">
                  <div>
                    <h2 className="text-sm font-bold text-gray-901 flex items-center gap-1.5">
                      <Compass className="w-4 h-4 text-emerald-600" />
                      <span>Contextual Output Screen</span>
                    </h2>
                    <p className="text-xxs text-gray-400 mt-0.5">Review copy, save, favorite, or reuse outreach suggestions.</p>
                  </div>

                  {generatedResult && (
                    <div className="flex gap-1">
                      <button
                        onClick={() => toggleFavorite(generatedResult.id)}
                        className={`p-1.5 rounded-md border duration-100 ${
                          generatedResult.isFavorite 
                            ? "bg-amber-50 text-amber-500 border-amber-250" 
                            : "bg-white text-gray-400 border-gray-205.5 hover:text-gray-600"
                        }`}
                        title="Star Favorite"
                      >
                        <Star className="w-4 h-4 fill-current" />
                      </button>

                      <button
                        onClick={() => toggleLibrarySave(generatedResult.id)}
                        className={`p-1.5 rounded-md border duration-100 ${
                          generatedResult.isSaved 
                            ? "bg-indigo-50 text-indigo-600 border-indigo-200" 
                            : "bg-white text-gray-400 border-gray-205.5 hover:text-gray-600"
                        }`}
                        title={generatedResult.isSaved ? "Saved to Library" : "Save to CRM Library"}
                      >
                        <Bookmark className="w-4 h-4" />
                      </button>

                      <button
                        onClick={() => handleCopyText(generatedResult.id, generatedResult.generatedText)}
                        className="p-1.5 rounded-md border bg-white border-gray-205.5 text-gray-500 hover:text-gray-800"
                        title="Copy to Clipboard"
                      >
                        {copiedId === generatedResult.id ? (
                          <Check className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  )}
                </div>

                {/* Main Body */}
                {generatedResult ? (
                  <div className="flex flex-col gap-4">
                    {/* Visual box of personalized text */}
                    <div className="p-4 bg-slate-50 rounded-xl border border-dashed border-slate-350 min-h-[220px] text-xs leading-relaxed text-gray-805 whitespace-pre-line select-text">
                      {generatedResult.generatedText}
                    </div>

                    {/* Operational system tokens details */}
                    <div className="grid grid-cols-4 gap-2 border-t border-slate-100 pt-3 text-xxs text-gray-400">
                      <div>
                        <span className="block font-semibold text-gray-500 uppercase tracking-wider">AI Model</span>
                        <span className="text-gray-700 font-mono mt-0.5 block truncate" title={generatedResult.model}>
                          {generatedResult.model}
                        </span>
                      </div>
                      <div>
                        <span className="block font-semibold text-gray-500 uppercase tracking-wider">Prompt Tokens</span>
                        <span className="text-gray-700 font-mono mt-0.5 block">{generatedResult.tokensPrompt}</span>
                      </div>
                      <div>
                        <span className="block font-semibold text-gray-500 uppercase tracking-wider">Output Tokens</span>
                        <span className="text-gray-700 font-mono mt-0.5 block">{generatedResult.tokensCompletion}</span>
                      </div>
                      <div>
                        <span className="block font-semibold text-gray-500 uppercase tracking-wider">Cost Estimate</span>
                        <span className="text-emerald-700 font-mono font-bold mt-0.5 block">
                          ${generatedResult.costEstimate ? generatedResult.costEstimate.toFixed(5) : "0.00000"}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="py-24 text-center text-gray-400 flex flex-col items-center justify-center gap-3">
                    <Sparkles className="w-10 h-10 text-indigo-200 animate-pulse" />
                    <div>
                      <p className="text-xs font-semibold text-gray-650">Outreach Workspace Idle</p>
                      <p className="text-xxs text-gray-400 max-w-sm mx-auto mt-0.5">
                        Configure targets and tap the button to compile customized copy.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Tips banner footer */}
              <div className="mt-4 p-2.5 bg-indigo-50/50 rounded-lg text-xxs text-indigo-705 border border-indigo-100/50 flex items-start gap-2">
                <HelpCircle className="w-3.5 h-3.5 shrink-0 text-indigo-500 mt-0.5" />
                <span>
                  <strong>Strategic Advantage:</strong> Lead personalization pulls existing status details and note commentary logs automatically to avoid repetitive robotic generic sales pitches.
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. SAVED OUTREACH MESSAGE LIBRARY */}
      {activeSubTab === "library" && (
        <div className="flex flex-col gap-4 text-left">
          {/* Controls filtering block */}
          <div className="bg-white border border-gray-200.5 rounded-lg p-3.5 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between shadow-xs">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-2.5 w-4 h-4 text-gray-400" />
              <input
                type="text"
                placeholder="Search generated messages copy, objective, leads..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full text-xs pl-9 pr-4 py-2 border border-gray-205.5 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 text-gray-805"
              />
            </div>

            <div className="flex flex-wrap gap-2 items-center">
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className="text-xs border border-gray-205.5 rounded-lg p-2 bg-white text-gray-800"
              >
                <option value="all">All Channels</option>
                <option value="connection">Connections</option>
                <option value="followup">Follow-ups</option>
                <option value="pitch">Pitches</option>
                <option value="email">Emails</option>
                <option value="linkedin">LinkedIn</option>
              </select>

              <button
                onClick={() => setShowOnlyFavorites(prev => !prev)}
                className={`px-3 py-2 border rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-colors ${
                  showOnlyFavorites 
                    ? "bg-amber-50 text-amber-700 border-amber-300" 
                    : "bg-white text-gray-550 border-gray-205.5 hover:bg-gray-50"
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${showOnlyFavorites ? "fill-current" : ""}`} />
                <span>Favorites Only</span>
              </button>
            </div>
          </div>

          {/* Grid display layout */}
          {librarySavedMessages.length === 0 ? (
            <div className="bg-white border rounded-xl py-16 text-center text-gray-400 flex flex-col items-center justify-center gap-2">
              <Bookmark className="w-8 h-8 text-slate-300" />
              <p className="text-xs font-semibold text-gray-650">No saved templates in your CRM Library</p>
              <p className="text-xxs text-gray-400">Save active generations to secure template snippets here for the team.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {librarySavedMessages.map(item => {
                const itemLead = leads.find(l => l.id === item.leadId);
                return (
                  <div key={item.id} className="bg-white border border-gray-200 rounded-xl p-4 shadow-xxs flex flex-col justify-between hover:border-slate-350 duration-150">
                    <div>
                      {/* Top banner */}
                      <div className="flex justify-between items-start border-b border-gray-100 pb-2 mb-3">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="px-2 py-0.5 bg-indigo-50 border border-indigo-150 rounded text-xxs font-bold text-indigo-700 capitalize">
                              {item.type}
                            </span>
                            <span className="text-xxs text-gray-400 font-mono">
                              By {item.userEmail === currUser.email ? "me" : item.userEmail}
                            </span>
                          </div>
                          {itemLead && (
                            <span className="text-xxs text-gray-500 font-semibold block mt-1 hover:underline">
                              For: {itemLead.fullName} ({itemLead.company || "General"})
                            </span>
                          )}
                        </div>

                        <div className="flex gap-1 shrink-0">
                          <button
                            onClick={() => toggleFavorite(item.id)}
                            className={`p-1 rounded hover:bg-slate-100 ${item.isFavorite ? "text-amber-500" : "text-gray-300"}`}
                          >
                            <Star className={`w-4 h-4 ${item.isFavorite ? "fill-current" : ""}`} />
                          </button>

                          <button
                            onClick={() => toggleLibrarySave(item.id)}
                            className="p-1 rounded text-gray-350 hover:text-red-500 hover:bg-red-50"
                            title="Remove from Library"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>

                          <button
                            onClick={() => handleCopyText(item.id, item.generatedText)}
                            className="p-1 rounded text-gray-350 hover:bg-slate-50 text-gray-500 hover:text-gray-800"
                            title="Copy Copy snippet"
                          >
                            {copiedId === item.id ? (
                              <Check className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <Copy className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Content block */}
                      <div className="text-xs text-gray-800 bg-slate-50/50 p-3 rounded-lg leading-relaxed whitespace-pre-line max-h-44 overflow-y-auto mb-3 border border-slate-100">
                        {item.generatedText}
                      </div>
                    </div>

                    {/* Footer spec tag indicators */}
                    <div className="flex justify-between items-center text-xxs text-gray-400 pt-2 border-t border-gray-100">
                      <span>Tone: <strong className="text-gray-700 font-normal">{item.tone}</strong></span>
                      <span>Length: <strong className="text-gray-700 font-normal">{item.length || "Medium"}</strong></span>
                      <span className="font-mono text-gray-500 font-semibold block">
                        Estimated cost: ${item.costEstimate ? item.costEstimate.toFixed(5) : "0"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. GENERATION HISTORIC AUDIT LOGS */}
      {activeSubTab === "history" && (
        <div className="flex flex-col gap-4 text-left">
          {/* Filtering */}
          <div className="bg-white border border-gray-200.5 rounded-lg p-3 flex items-center justify-between shadow-xxs">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-3 top-2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                placeholder="Search history content..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full text-xs pl-8 pr-4 py-1.5 border border-gray-205.5 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-550 text-gray-805"
              />
            </div>

            <div className="text-xxs font-semibold text-gray-400 uppercase tracking-wider">
              {filteredHistory.length} Total generations logs
            </div>
          </div>

          {/* Table list history */}
          <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-gray-150 text-gray-500 font-semibold select-none">
                    <th className="p-3">Category</th>
                    <th className="p-3">Target Lead</th>
                    <th className="p-3">Generated Snippet Snippet</th>
                    <th className="p-3 text-center">Stars</th>
                    <th className="p-3 text-right">Tokens Used</th>
                    <th className="p-3 text-right">Estimate Cost</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredHistory.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-12 text-center text-gray-400">
                        No generations recorded.
                      </td>
                    </tr>
                  ) : (
                    filteredHistory.map(item => {
                      const itemLead = leads.find(l => l.id === item.leadId);
                      return (
                        <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                          <td className="p-3 whitespace-nowrap">
                            <span className="px-2 py-0.5 bg-slate-100 text-slate-700 border border-slate-200 font-semibold rounded text-xxs block w-max uppercase">
                              {item.type}
                            </span>
                            <span className="text-xxxxs text-slate-400 block mt-0.5">{item.tone} • {item.length}</span>
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            {itemLead ? (
                              <div>
                                <span className="font-semibold block text-gray-800">{itemLead.fullName}</span>
                                <span className="text-xxxxs block text-gray-400">{itemLead.company || "No Company"}</span>
                              </div>
                            ) : (
                              <span className="text-xxs text-gray-400 italic">Workspace General</span>
                            )}
                          </td>
                          <td className="p-3 max-w-xs truncate font-serif" title={item.generatedText}>
                            {item.generatedText}
                          </td>
                          <td className="p-3 text-center">
                            <button
                              onClick={() => toggleFavorite(item.id)}
                              className={`p-1 shrink-0 ${item.isFavorite ? "text-amber-500" : "text-gray-300 hover:text-gray-600"}`}
                            >
                              <Star className={`w-4 h-4 shrink-0 ${item.isFavorite ? "fill-current" : ""}`} />
                            </button>
                          </td>
                          <td className="p-3 text-right font-mono text-xxs text-gray-500">
                            {item.tokensTotal.toLocaleString()}
                          </td>
                          <td className="p-3 text-right font-mono text-emerald-700 text-xxs font-bold">
                            ${item.costEstimate ? item.costEstimate.toFixed(5) : "0"}
                          </td>
                          <td className="p-3 text-right whitespace-nowrap">
                            <button
                              onClick={() => handleCopyText(item.id, item.generatedText)}
                              className="px-2.5 py-1 bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-600 hover:text-white duration-100 rounded text-xxs font-bold cursor-pointer transition-colors"
                            >
                              {copiedId === item.id ? "Copied" : "Copy"}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. AI ANALYTICS & COST MANAGEMENT */}
      {activeSubTab === "analytics" && (
        <div className="flex flex-col gap-6 text-left">
          {/* Quick Metrics Bento Widget */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {/* Daily Spent Budget Card */}
            <div className="bg-white border border-gray-200.5 rounded-xl p-5 shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-xxs font-bold text-gray-400 uppercase tracking-wider block">Today Spent Budget</span>
                <span className="text-2xl font-bold text-gray-901 mt-1 block">
                  ${userTodayUsage.costEstimate ? userTodayUsage.costEstimate.toFixed(4) : "0.0000"}
                </span>
                <span className="text-xxs text-gray-400 mt-1 block h-1">Allocated cap limit: $5.00/day</span>
              </div>
              <div className="mt-4">
                <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                  <div 
                    className="bg-indigo-600 h-full rounded-full transition-all duration-300"
                    style={{ width: `${dailyCostPercent}%` }}
                  />
                </div>
                <div className="flex justify-between items-center text-xxxxs text-gray-400 mt-1">
                  <span>Usage Rate: {dailyCostPercent.toFixed(1)}%</span>
                  <span>Spent budget quota</span>
                </div>
              </div>
            </div>

            {/* Daily Token Limits Gauge */}
            <div className="bg-white border border-gray-200.5 rounded-xl p-5 shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-xxs font-bold text-gray-400 uppercase tracking-wider block">Completed Prompt Tokens Today</span>
                <span className="text-2xl font-bold text-gray-901 mt-1 block">
                  {userTodayUsage.totalTokens ? userTodayUsage.totalTokens.toLocaleString() : "0"}
                </span>
                <span className="text-xxs text-gray-400 mt-1 block h-1">Daily Token Cap: 500k tokens</span>
              </div>
              <div className="mt-4">
                <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                  <div 
                    className="bg-emerald-505 h-full rounded-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${dailyTokenPercent}%` }}
                  />
                </div>
                <div className="flex justify-between items-center text-xxxxs text-gray-400 mt-1">
                  <span>Quota used: {dailyTokenPercent.toFixed(1)}%</span>
                  <span>Daily tokens ceiling status</span>
                </div>
              </div>
            </div>

            {/* AI Core Model status */}
            <div className="bg-white border border-gray-200.5 rounded-xl p-5 shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-xxs font-bold text-gray-400 uppercase tracking-wider block">Operational AI Infrastructure</span>
                <span className="text-lg font-bold text-gray-850 mt-2 block flex items-center gap-1.5 text-indigo-650">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0 select-none animate-pulse" />
                  <span>Enterprise GenAI Cluster</span>
                </span>
                <p className="text-xxs text-gray-400 mt-1">
                  Enterprise-grade high reliability connection using cached completions.
                </p>
              </div>

              <div className="p-2.5 bg-slate-50 border border-slate-150.5 rounded-lg text-xxxxs text-gray-400 flex items-center justify-between">
                <span>Rate limiting: <strong className="text-gray-700 font-normal">Active</strong></span>
                <span>Max parameters safety: <strong className="text-gray-700 font-normal">Strict</strong></span>
              </div>
            </div>
          </div>

          {/* Historical Usage logs and graphs */}
          <div className="bg-white border border-gray-200.5 rounded-xl p-5 shadow-xs text-left">
            <h3 className="text-sm font-bold text-gray-901 flex items-center gap-1.5 mb-4">
              <TrendingUp className="w-4 h-4 text-indigo-600" />
              <span>Generation Analytics History By Day</span>
            </h3>

            {usageStats.length === 0 ? (
              <div className="py-12 text-center text-gray-400 text-xxs">
                No past daily analytic aggregates recorded. Start generating customized outreaches.
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {usageStats.map(stat => (
                  <div key={stat.date} className="p-3 bg-slate-50 rounded-lg border border-slate-100 flex items-center justify-between text-xs">
                    <span className="font-semibold block text-gray-750 font-mono">{stat.date}</span>
                    <div className="flex items-center gap-6 text-xxs text-gray-405">
                      <span>Total tokens: <strong className="text-gray-705 font-mono">{stat.totalTokens.toLocaleString()}</strong></span>
                      <span>Estimate Cost: <strong className="text-emerald-700 font-mono font-bold">${stat.costEstimate.toFixed(5)}</strong></span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: ADD CUSTOM CENTRAL TEMPLATE */}
      {showTemplateModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xxs flex items-center justify-center p-4">
          <div className="bg-white border border-gray-250 rounded-xl max-w-lg w-full p-5 shadow-xl text-left relative animate-in fade-in zoom-in-95 duration-150">
            <button
              onClick={() => { setShowTemplateModal(false); setErrorMsg(""); }}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <h2 className="text-sm font-bold text-gray-950 flex items-center gap-1.5 mb-2">
              <FolderPlus className="w-4 h-4 text-indigo-600" />
              <span>Create Unified Curation Prompt Template</span>
            </h2>
            <p className="text-xxs text-gray-400 mb-4">
              Centrally stored custom templates are shared across the CRM workspace workspace-wide.
            </p>

            <form onSubmit={handleCreateTemplate} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider">Template Title Name</label>
                <input
                  type="text"
                  required
                  placeholder="Ex. CFO Personalization pitch sequence"
                  value={newTemplateName}
                  onChange={(e) => setNewTemplateName(e.target.value)}
                  className="w-full text-xs p-2 border border-gray-205.5 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 text-gray-805"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider">Category</label>
                  <select
                    value={newTemplateCategory}
                    onChange={(e: any) => setNewTemplateCategory(e.target.value)}
                    className="w-full text-xs border border-gray-205.5 rounded-lg p-2 bg-white text-gray-800"
                  >
                    <option value="connection">Connection Sequence</option>
                    <option value="followup">Strategic Follow-Up</option>
                    <option value="pitch">Problem-Solution Pitch</option>
                    <option value="email">Rich Email Template</option>
                    <option value="linkedin">LinkedIn Direct</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider">Designated Tone Preset</label>
                  <input
                    type="text"
                    placeholder="Ex. Conversational, Professional"
                    value={newTemplateType}
                    onChange={(e) => setNewTemplateType(e.target.value)}
                    className="w-full text-xs p-2 border border-gray-205.5 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 text-gray-805"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider">Prompt Custom Instructions Text</label>
                <textarea
                  required
                  placeholder="Explain how the AI should position details. Ex: Remind them about regional pipeline changes and ask directly for a 10 min presentation call."
                  value={newTemplatePrompt}
                  onChange={(e) => setNewTemplatePrompt(e.target.value)}
                  className="w-full h-32 text-xs border border-gray-205.5 rounded-lg p-2 focus:outline-none focus:ring-1 focus:ring-indigo-500 text-gray-805"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-gray-100 pt-3 mt-1">
                <button
                  type="button"
                  onClick={() => setShowTemplateModal(false)}
                  className="px-3 py-1.5 text-xs text-gray-500 hover:text-gray-700 bg-white border border-gray-200.5 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingTemplate}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-indigo-650 hover:bg-slate-900 rounded-lg shadow cursor-pointer transition-colors"
                >
                  {submittingTemplate ? "Creating..." : "Save Central Template"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
