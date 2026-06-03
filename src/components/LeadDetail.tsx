import React, { useState, useEffect } from "react";
import { 
  ArrowLeft, Mail, Phone, MapPin, Globe, Linkedin, Briefcase, Calendar, 
  ChevronRight, Tag, Plus, PlusCircle, Trash, Edit, Check, X, Bookmark, 
  UserPlus, UserCheck, MessageSquare, History, ShieldAlert, AlertCircle, Clock,
  Sparkles, Star, Copy, RotateCw
} from "lucide-react";
import { Lead, LeadStatus, LeadNote, LeadActivity, LeadStatusHistory } from "../types.js";

interface LeadDetailProps {
  leadId: string;
  onBack: () => void;
  token: string;
  assignees: { id: string; name: string | null; email: string }[];
  onUpdateLead: (l: Lead) => void;
}

export const LeadDetail: React.FC<LeadDetailProps> = ({
  leadId,
  onBack,
  token,
  assignees,
  onUpdateLead
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  
  // Scoped API response data
  const [lead, setLead] = useState<Lead | null>(null);
  const [notes, setNotes] = useState<LeadNote[]>([]);
  const [activities, setActivities] = useState<LeadActivity[]>([]);
  const [history, setHistory] = useState<LeadStatusHistory[]>([]);

  // Tab views
  const [activeSubTab, setActiveSubTab] = useState<"timeline" | "notes" | "ai">("timeline");

  // AI personalization state keys
  const [aiType, setAiType] = useState<"connection" | "followup" | "pitch" | "summary">("connection");
  const [aiTone, setAiTone] = useState("Professional");
  const [aiLength, setAiLength] = useState("Medium");
  const [aiObjective, setAiObjective] = useState("Book Meeting");
  const [aiCustomInstructions, setAiCustomInstructions] = useState("");
  const [aiResult, setAiResult] = useState<any | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiErrorMsg, setAiErrorMsg] = useState("");
  const [aiSuccessMsg, setAiSuccessMsg] = useState("");
  const [aiCopiedId, setAiCopiedId] = useState<string | null>(null);

  // Interaction State handlers
  const [newNote, setNewNote] = useState("");
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteContent, setEditingNoteContent] = useState("");
  const [customTagInput, setCustomTagInput] = useState("");
  const [allTags, setAllTags] = useState<{ id: string; name: string; color: string }[]>([]);

  // Fetch complete Lead details
  const fetchLeadDossier = async () => {
    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (!res.ok) throw new Error("Failed to load Lead Dossier profile");
      const data = await res.json();
      setLead(data.lead);
      setNotes(data.notes);
      setActivities(data.activities);
      setHistory(data.history);
      setError("");
    } catch (err: any) {
      setError(err.message || "Failed to parse CRM particulars");
    } finally {
      setLoading(false);
    }
  };

  const fetchCustomTags = async () => {
    try {
      const res = await fetch("/api/leads/custom-tags", {
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setAllTags(data.tags);
      }
    } catch {}
  };

  useEffect(() => {
    setLoading(true);
    fetchLeadDossier();
    fetchCustomTags();
  }, [leadId]);

  const handleAIGenerate = async () => {
    setAiLoading(true);
    setAiErrorMsg("");
    setAiSuccessMsg("");
    setAiResult(null);

    let endpoint = "/api/ai/generate-message";
    if (aiType === "followup") endpoint = "/api/ai/generate-followup";
    else if (aiType === "pitch") endpoint = "/api/ai/generate-pitch";
    else if (aiType === "summary") endpoint = "/api/ai/generate-summary";

    try {
      const res = await fetch(endpoint, {
         method: "POST",
         headers: {
           "Content-Type": "application/json",
           "Authorization": `Bearer ${token}`
         },
         body: JSON.stringify({
           leadId,
           tone: aiTone,
           length: aiLength,
           objective: aiObjective,
           customInstructions: aiCustomInstructions ? aiCustomInstructions.trim() : undefined
         })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || "Failed to generate outreach sequence");
      }

      setAiResult(data);
      setAiSuccessMsg("Outreach context successfully personalized!");
      fetchLeadDossier();
    } catch (err: any) {
      setAiErrorMsg(err.message || "Failed to draft copy.");
    } finally {
      setAiLoading(false);
    }
  };

  const handleAiFavorite = async () => {
    if (!aiResult) return;
    try {
      const res = await fetch(`/api/ai/history/${aiResult.id}/favorite`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setAiResult(prev => prev ? { ...prev, isFavorite: data.generation.isFavorite } : null);
      }
    } catch (err) {
      setAiErrorMsg("Could not star message.");
    }
  };

  const handleAiLibrarySave = async () => {
    if (!aiResult) return;
    try {
      const res = await fetch(`/api/ai/history/${aiResult.id}/library`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setAiResult(prev => prev ? { ...prev, isSaved: data.generation.isSaved } : null);
        setAiSuccessMsg(data.generation.isSaved ? "Saved to outreach library!" : "Removed from CRM library.");
      }
    } catch (err) {
      setAiErrorMsg("Failed to change library status.");
    }
  };

  const handleAiCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setAiCopiedId("current");
    setTimeout(() => setAiCopiedId(null), 2000);
  };

  // Handle direct updates: e.g. change status, owner or edit custom taggers
  const handlePatchLead = async (updates: Partial<Lead>) => {
    if (!lead) return;
    try {
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify(updates)
      });
      if (!res.ok) throw new Error("Failed to push profile modifications");
      const data = await res.json();
      setLead(data.lead);
      onUpdateLead(data.lead);
      await fetchLeadDossier(); // Refresh timeline and status changes logs
    } catch (err: any) {
      alert(err.message || "Push error");
    }
  };

  // Status transitions
  const handleStatusTransition = (newStatus: LeadStatus) => {
    handlePatchLead({ status: newStatus });
  };

  // Re-allocation
  const handleAssigneeChange = (userId: string) => {
    const val = userId === "clear" ? null : userId;
    handlePatchLead({ assignedUserId: val });
  };

  // Tag inclusions / removals
  const handleToggleTag = (tagName: string) => {
    if (!lead) return;
    let nextTags = [...lead.tags];
    if (nextTags.includes(tagName)) {
      nextTags = nextTags.filter(t => t !== tagName);
    } else {
      nextTags.push(tagName);
    }
    handlePatchLead({ tags: nextTags });
  };

  const handleCreateCustomTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTagInput.trim()) return;
    try {
      const res = await fetch("/api/leads/custom-tags", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          name: customTagInput.trim(),
          color: "bg-indigo-100 border-indigo-200 text-indigo-850"
        })
      });
      if (res.ok) {
        setCustomTagInput("");
        fetchCustomTags();
      }
    } catch {}
  };

  const handleDeleteTagRegistry = async (id: string) => {
    try {
      const res = await fetch(`/api/leads/custom-tags/${id}`, {
        method: "DELETE",
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (res.ok) {
        fetchCustomTags();
        if (lead) fetchLeadDossier();
      }
    } catch {}
  };

  // Notes operations
  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNote.trim() || !lead) return;

    try {
      const res = await fetch(`/api/leads/${lead.id}/notes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ content: newNote.trim() })
      });
      if (res.ok) {
        setNewNote("");
        fetchLeadDossier();
      }
    } catch {}
  };

  const handleUpdateNote = async (noteId: string) => {
    if (!editingNoteContent.trim() || !lead) return;
    try {
      const res = await fetch(`/api/leads/${lead.id}/notes/${noteId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ content: editingNoteContent.trim() })
      });
      if (res.ok) {
        setEditingNoteId(null);
        setEditingNoteContent("");
        fetchLeadDossier();
      }
    } catch {}
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!lead) return;
    try {
      const res = await fetch(`/api/leads/${lead.id}/notes/${noteId}`, {
        method: "DELETE",
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (res.ok) {
        fetchLeadDossier();
      }
    } catch {}
  };

  if (loading) {
    return (
      <div className="bg-white p-12 text-center rounded-xl border border-gray-150 animate-pulse text-gray-500 font-medium">
        Analyzing lead dossiers and records pipeline...
      </div>
    );
  }

  if (error || !lead) {
    return (
      <div className="bg-white p-8 text-center rounded-xl border border-gray-150 text-rose-600 font-medium">
        <p className="mb-4">{error || "This lead particulars are currently offline."}</p>
        <button onClick={onBack} className="p-2 border border-gray-200 rounded text-xs hover:bg-gray-50 text-gray-700 font-black">
          ← Return to Directory
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6" id="lead_detail_page">
      {/* Header back tracker */}
      <div className="flex items-center justify-between">
        <button 
          onClick={onBack}
          className="flex items-center gap-2 text-xs font-black text-gray-500 hover:text-indigo-600 cursor-pointer py-1.5 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Return to Leads Directory</span>
        </button>

        <span className="text-[10px] font-mono text-gray-400 font-bold uppercase">
          Lead Record: <span className="text-gray-900">{lead.id}</span>
        </span>
      </div>

      {/* Two-Column Workspace Frame */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column (Main metadata files) */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          <div className="bg-white p-6 rounded-xl border border-gray-150 shadow-sm flex flex-col gap-5 text-left">
            
            {/* Visual Title */}
            <div>
              <h2 className="text-xl font-bold font-sans text-gray-905">{lead.fullName}</h2>
              <p className="text-xs text-gray-400 font-sans mt-0.5">{lead.jobTitle || "Business Professional"} at {lead.company || "Independent Organization"}</p>
            </div>

            {/* In-Line Status progression */}
            <div className="grid grid-cols-1 gap-2.5 bg-gray-50 p-3 rounded-lg border border-gray-100">
              <label className="text-[10px] font-mono font-bold text-gray-400 uppercase">Process Phase State</label>
              <select 
                value={lead.status}
                onChange={(e) => handleStatusTransition(e.target.value as LeadStatus)}
                className="w-full bg-white p-2 rounded border border-gray-200 text-xs font-semibold uppercase font-sans text-indigo-705 outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value={LeadStatus.NEW}>New</option>
                <option value={LeadStatus.ASSIGNED}>Assigned</option>
                <option value={LeadStatus.CONTACTED}>Contacted</option>
                <option value={LeadStatus.QUALIFIED}>Qualified</option>
                <option value={LeadStatus.PROPOSAL_SENT}>Proposal Sent</option>
                <option value={LeadStatus.NEGOTIATION}>Negotiation</option>
                <option value={LeadStatus.CONVERTED}>Converted</option>
                <option value={LeadStatus.LOST}>Lost</option>
                <option value={LeadStatus.ARCHIVED}>Archived</option>
              </select>
            </div>

            {/* In-Line Allocation Assignee */}
            <div className="grid grid-cols-1 gap-2 bg-gray-50 p-3 rounded-lg border border-gray-100">
              <label className="text-[10px] font-mono font-bold text-gray-400 uppercase">Responsible Professional</label>
              <select 
                value={lead.assignedUserId || ""}
                onChange={(e) => handleAssigneeChange(e.target.value)}
                className="w-full bg-white p-2 rounded border border-gray-200 text-xs text-gray-700 outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="clear">Unassigned</option>
                {assignees.map(a => (
                  <option key={a.id} value={a.id}>{a.name || a.email}</option>
                ))}
              </select>
            </div>

            {/* High-Fidelity Address Cards & Contacts */}
            <div className="flex flex-col gap-3 font-sans text-xs text-gray-650 pt-2 border-t border-gray-100">
              <label className="text-[10px] font-mono font-bold text-gray-400 uppercase leading-none">Contact Dossier</label>
              
              <div className="flex items-center gap-3">
                <Mail className="w-4 h-4 text-gray-400 shrink-0" />
                <span className="hover:underline cursor-pointer text-indigo-650 font-medium">{lead.email}</span>
              </div>

              {lead.phone && (
                <div className="flex items-center gap-3">
                  <Phone className="w-4 h-4 text-gray-400 shrink-0" />
                  <span className="font-mono text-gray-700 font-medium">{lead.phone}</span>
                </div>
              )}

              {(lead.city || lead.country) && (
                <div className="flex items-start gap-3">
                  <MapPin className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" />
                  <span>
                    {[lead.city, lead.state, lead.country].filter(Boolean).join(", ")}
                  </span>
                </div>
              )}

              {lead.website && (
                <div className="flex items-center gap-3">
                  <Globe className="w-4 h-4 text-gray-400 shrink-0" />
                  <a href={lead.website} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline leading-none">
                    {lead.website}
                  </a>
                </div>
              )}

              {lead.linkedinUrl && (
                <div className="flex items-center gap-3">
                  <Linkedin className="w-4 h-4 text-gray-400 shrink-0" />
                  <a href={lead.linkedinUrl} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline leading-none flex items-center gap-1">
                    <span>LinkedIn Profile</span>
                  </a>
                </div>
              )}
            </div>

            {/* Registry Info metadata */}
            <div className="flex flex-col gap-3 pt-3 border-t border-gray-100 text-xs text-gray-500">
              <div className="flex justify-between">
                <span>Roster Origin:</span>
                <span className="font-semibold capitalize text-gray-700">{lead.source}</span>
              </div>
              <div className="flex justify-between">
                <span>Record Created:</span>
                <span className="font-mono text-gray-700">{new Date(lead.createdAt).toLocaleDateString()}</span>
              </div>
              <div className="flex justify-between">
                <span>Last Event Tick:</span>
                <span className="font-mono text-gray-700">{new Date(lead.lastActivityAt).toLocaleDateString()}</span>
              </div>
            </div>

          </div>

          {/* Interactive Tag managers boards */}
          <div className="bg-white p-6 rounded-xl border border-gray-150 shadow-sm flex flex-col gap-4 text-left">
            <h3 className="text-xs font-black font-mono text-gray-400 uppercase tracking-wider leading-none">Tag Workspace</h3>

            <div className="flex flex-wrap gap-1.5">
              {allTags.map(t => {
                const isActive = lead.tags.includes(t.name);
                return (
                  <span 
                    key={t.id}
                    onClick={() => handleToggleTag(t.name)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs cursor-pointer border transition-all ${
                      isActive 
                        ? `${t.color || "bg-indigo-100 border-indigo-200 text-indigo-800 font-bold"} shadow-sm`
                        : "bg-white hover:bg-gray-50 text-gray-500 border-gray-200"
                    }`}
                  >
                    <span>{t.name}</span>
                    {isActive ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Plus className="w-3.5 h-3.5 shrink-0 text-gray-400" />}
                  </span>
                )
              })}
            </div>

            {/* Custom tag add form */}
            <form onSubmit={handleCreateCustomTag} className="flex gap-2 border-t border-gray-100 pt-3">
              <input 
                type="text"
                placeholder="Declare new tag..."
                value={customTagInput}
                onChange={(e) => setCustomTagInput(e.target.value)}
                className="flex-grow p-1.5 pr-3 text-xs border border-gray-200 rounded-lg outline-none focus:border-indigo-500 font-sans"
              />
              <button 
                type="submit"
                disabled={!customTagInput.trim()}
                className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-lg p-1.5 px-3 cursor-pointer shadow-sm text-xs font-black"
              >
                Create
              </button>
            </form>
          </div>
        </div>

        {/* Right Column (Timeline activities/audits & Interactive notes) */}
        <div className="lg:col-span-7 flex flex-col gap-6">
          <div className="bg-white rounded-xl border border-gray-150 shadow-sm overflow-hidden flex flex-col min-h-[500px]">
            
            {/* Swapping header subtabs links */}
            <div className="bg-gray-50 px-4 border-b border-gray-150 flex items-center justify-between">
              <div className="flex gap-4">
                <button 
                  onClick={() => setActiveSubTab("timeline")}
                  className={`py-3 text-xs font-black uppercase tracking-wider border-b-2 cursor-pointer transition-colors ${
                    activeSubTab === "timeline" 
                      ? "border-indigo-600 text-indigo-705" 
                      : "border-transparent text-gray-400 hover:text-gray-700"
                  }`}
                >
                  Timeline Activity
                </button>
                <button 
                  onClick={() => setActiveSubTab("notes")}
                  className={`py-3 text-xs font-black uppercase tracking-wider border-b-2 cursor-pointer transition-colors ${
                    activeSubTab === "notes" 
                      ? "border-indigo-600 text-indigo-705" 
                      : "border-transparent text-gray-400 hover:text-gray-700"
                  }`}
                >
                  Lead Notes ({notes.length})
                </button>
                <button 
                  onClick={() => setActiveSubTab("ai")}
                  className={`py-3 text-xs font-black uppercase tracking-wider border-b-2 cursor-pointer transition-colors flex items-center gap-1 ${
                    activeSubTab === "ai" 
                      ? "border-indigo-600 text-indigo-705" 
                      : "border-transparent text-gray-400 hover:text-gray-700"
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  <span>AI Personalizer</span>
                </button>
              </div>

              <Clock className="w-4 h-4 text-gray-400" />
            </div>

            {/* Body swap container */}
            <div className="p-6 flex-grow overflow-y-auto">
              {/* TIMELINE VIEW */}
              {activeSubTab === "timeline" && (
                <div className="flex flex-col gap-6 text-left relative before:content-[''] before:absolute before:left-3.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-gray-100">
                  {activities.length === 0 ? (
                    <p className="text-gray-400 text-sm font-medium py-12 text-center before:hidden">No logged activities are recorded for this dossier profile.</p>
                  ) : (
                    activities.map(act => (
                      <div key={act.id} className="relative pl-9 flex flex-col gap-1 transition-all">
                        {/* Timed marker bullseye icons depending on action */}
                        <div className="absolute left-1 top-0 w-6 h-6 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center shrink-0">
                          {act.action === "created" && <Plus className="w-3.5 h-3.5" />}
                          {act.action === "updated" && <Edit className="w-3 h-3" />}
                          {act.action === "status_changed" && <Bookmark className="w-3 h-3" />}
                          {act.action === "assigned" && <UserCheck className="w-3 h-3" />}
                          {act.action === "note_added" && <MessageSquare className="w-3 h-3" />}
                          {act.action === "tag_added" && <Tag className="w-3 h-3" />}
                          {act.action === "tag_removed" && <Tag className="w-3 h-3" />}
                          {act.action === "merged" && <AlertCircle className="w-3 h-3" />}
                        </div>

                        <div className="flex flex-col leading-tight">
                          <p className="text-xs font-black text-gray-800 leading-normal">{act.details}</p>
                          <p className="text-[10px] text-gray-400 font-mono mt-0.5">
                            Performed by <span className="font-bold text-gray-500">{act.userName}</span> ({act.userId}) | {new Date(act.createdAt).toLocaleString()}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* NOTES / COMMENTS VIEW */}
              {activeSubTab === "notes" && (
                <div className="flex flex-col gap-6 text-left">
                  {/* Append Note form */}
                  <form onSubmit={handleAddNote} className="flex gap-3 mb-2">
                    <input 
                      type="text"
                      placeholder="Append business update notes, call details, or memo..."
                      value={newNote}
                      onChange={(e) => setNewNote(e.target.value)}
                      className="flex-grow p-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-indigo-500 font-sans"
                    />
                    <button 
                      type="submit"
                      disabled={!newNote.trim()}
                      className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-lg p-2 px-4 shadow-sm text-sm font-black cursor-pointer leading-none"
                    >
                      Post Note
                    </button>
                  </form>

                  {/* List comments notes cascade */}
                  <div className="flex flex-col gap-4">
                    {notes.length === 0 ? (
                      <p className="p-8 text-center text-gray-400 text-sm font-medium">No business notes has been posted for this dossier registry.</p>
                    ) : (
                      notes.map(n => (
                        <div key={n.id} className="p-4 bg-gray-50 border border-gray-150 rounded-xl flex flex-col gap-2 relative">
                          <div className="flex justify-between items-center select-none">
                            <div className="leading-tight">
                              <p className="text-xs font-bold text-gray-800">{n.authorName}</p>
                              <p className="text-[10px] text-gray-400 font-mono font-bold mt-0.5">{new Date(n.createdAt).toLocaleDateString()} {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                            </div>

                            <div className="flex gap-2">
                              {editingNoteId === n.id ? (
                                <button 
                                  onClick={() => handleUpdateNote(n.id)}
                                  className="p-1 rounded bg-indigo-500 text-white text-[10px] font-black shrink-0 cursor-pointer"
                                  title="Save alterations"
                                >
                                  <Check className="w-3 h-3" />
                                </button>
                              ) : (
                                <button 
                                  onClick={() => { setEditingNoteId(n.id); setEditingNoteContent(n.content); }}
                                  className="p-1 rounded hover:bg-white border border-transparent hover:border-gray-250 text-gray-450 hover:text-gray-800 shrink-0 cursor-pointer"
                                  title="Edit note text"
                                >
                                  <Edit className="w-3 h-3" />
                                </button>
                              )}
                              <button 
                                onClick={() => handleDeleteNote(n.id)}
                                className="p-1 rounded hover:bg-rose-50 border border-transparent hover:border-rose-250 text-gray-450 hover:text-rose-600 shrink-0 cursor-pointer"
                                title="Delete note comment"
                              >
                                <Trash className="w-3 h-3" />
                              </button>
                            </div>
                          </div>

                          {editingNoteId === n.id ? (
                            <input 
                              type="text"
                              value={editingNoteContent}
                              onChange={(e) => setEditingNoteContent(e.target.value)}
                              className="w-full bg-white p-1.5 text-xs text-gray-700 rounded border border-gray-200 outline-none focus:border-indigo-500"
                            />
                          ) : (
                            <p className="text-xs text-gray-750 font-sans leading-relaxed whitespace-pre-wrap">{n.content}</p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* AI PERSONALIZER VIEW */}
              {activeSubTab === "ai" && (
                <div className="flex flex-col gap-4 text-left">
                  {/* Header alert flags */}
                  {aiErrorMsg && (
                    <div className="p-2.5 bg-red-50 border border-red-200 text-xxs font-medium text-red-700 rounded-lg flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{aiErrorMsg}</span>
                    </div>
                  )}

                  {aiSuccessMsg && (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-xxs font-medium text-emerald-700 rounded-lg flex items-center gap-2">
                      <Check className="w-4 h-4 shrink-0 text-emerald-600" />
                      <span>{aiSuccessMsg}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                    {/* Setup selectors */}
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col gap-4">
                      <span className="text-xxs font-extrabold uppercase tracking-widest text-slate-450 block">Outreach parameters (Pre-filled context)</span>
                      
                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex flex-col gap-1">
                          <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">Outreach Type</label>
                          <select
                            value={aiType}
                            onChange={(e: any) => setAiType(e.target.value)}
                            className="text-xs p-1.5 bg-white border border-gray-200 rounded-lg outline-none text-gray-805"
                          >
                            <option value="connection">Connection Pitch</option>
                            <option value="followup">Follow-Up Message</option>
                            <option value="pitch">Problem-Solution Pitch</option>
                            <option value="summary">Lead Dossier Summary</option>
                          </select>
                        </div>

                        <div className="flex flex-col gap-1">
                          <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">Outreach Tone</label>
                          <select
                            value={aiTone}
                            onChange={(e) => setAiTone(e.target.value)}
                            className="text-xs p-1.5 bg-white border border-gray-200 rounded-lg outline-none text-gray-805"
                          >
                            <option value="Professional">Professional</option>
                            <option value="Friendly">Friendly</option>
                            <option value="Executive">Executive</option>
                            <option value="Technical">Technical</option>
                            <option value="Persuasive">Persuasive</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex flex-col gap-1">
                          <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">Expected Length</label>
                          <select
                            value={aiLength}
                            onChange={(e) => setAiLength(e.target.value)}
                            className="text-xs p-1.5 bg-white border border-gray-200 rounded-lg outline-none text-gray-805"
                          >
                            <option value="Short">Short (&lt; 30 words)</option>
                            <option value="Medium">Medium (50-100 words)</option>
                            <option value="Long">Long (150-250 words)</option>
                          </select>
                        </div>

                        <div className="flex flex-col gap-1">
                          <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">CTA Objective</label>
                          <select
                            value={aiObjective}
                            onChange={(e) => setAiObjective(e.target.value)}
                            className="text-xs p-1.5 bg-white border border-gray-200 rounded-lg outline-none text-gray-805"
                          >
                            <option value="Book Meeting">Book Meeting</option>
                            <option value="Generate Interest">Generate Interest</option>
                            <option value="Start Conversation">Start Conversation</option>
                            <option value="Demo Request">Request Demo</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">Unique Custom Angle hooks</label>
                        <textarea
                          placeholder="Provide specific guidelines... (e.g. highlight scalability stats)"
                          value={aiCustomInstructions}
                          onChange={(e) => setAiCustomInstructions(e.target.value)}
                          className="text-xs p-2 bg-white border border-gray-200 rounded-lg outline-none h-16 text-gray-805 resize-none"
                        />
                      </div>

                      <button
                        onClick={handleAIGenerate}
                        disabled={aiLoading}
                        className="p-2 bg-indigo-650 hover:bg-slate-905 duration-100 font-bold text-xs text-white rounded-lg flex items-center justify-center gap-1.5 shadow-sm disabled:bg-gray-300 disabled:cursor-not-allowed select-none"
                      >
                        {aiLoading ? (
                          <>
                            <RotateCw className="w-3.5 h-3.5 animate-spin text-white" />
                            <span>Compiling dossier intelligence...</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4" />
                            <span>Generate Pre-Filled Outreach</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Result and Actions panel */}
                    <div className="p-4 bg-white border border-gray-200 rounded-xl min-h-[300px] flex flex-col justify-between shadow-xxs">
                      <div>
                        <div className="flex justify-between items-center border-b border-gray-100 pb-2 mb-3">
                          <span className="text-xxs font-extrabold uppercase tracking-widest text-slate-450 block">AI Output Screen</span>
                          
                          {aiResult && (
                            <div className="flex gap-1.5">
                              <button
                                onClick={handleAiFavorite}
                                className={`p-1 border rounded hover:bg-slate-50 transition-all ${aiResult.isFavorite ? "text-amber-500 border-amber-250 bg-amber-50" : "text-gray-400 border-gray-200"}`}
                                title="Star message"
                              >
                                <Star className={`w-3.5 h-3.5 ${aiResult.isFavorite ? "fill-current" : ""}`} />
                              </button>

                              <button
                                onClick={handleAiLibrarySave}
                                className={`p-1 border rounded hover:bg-slate-50 transition-all ${aiResult.isSaved ? "text-indigo-600 border-indigo-200 bg-indigo-50" : "text-gray-400 border-gray-200"}`}
                                title={aiResult.isSaved ? "Saved" : "Save to Library"}
                              >
                                <Bookmark className="w-3.5 h-3.5" />
                              </button>

                              <button
                                onClick={() => handleAiCopy(aiResult.generatedText)}
                                className="p-1 border border-gray-200 rounded hover:bg-slate-50 text-gray-500 hover:text-gray-800"
                                title="Copy copy"
                              >
                                {aiCopiedId === "current" ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600 font-bold" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>

                        {aiResult ? (
                          <div className="text-xs text-gray-800 bg-slate-50 p-3 rounded-lg leading-relaxed whitespace-pre-wrap max-h-56 overflow-y-auto">
                            {aiResult.generatedText}
                          </div>
                        ) : (
                          <div className="py-16 text-center text-gray-400 flex flex-col items-center justify-center gap-2">
                            <Sparkles className="w-8 h-8 text-indigo-200 animate-pulse" />
                            <p className="text-xxs font-semibold">Ready to Personalize Outreach</p>
                            <p className="text-[10px] text-gray-400 max-w-xs leading-normal">
                              We pre-fill the lead's company, industry, job title, and activity history automatically!
                            </p>
                          </div>
                        )}
                      </div>

                      {aiResult && (
                        <div className="mt-3 pt-2 border-t border-gray-100 flex justify-between items-center text-[10px] text-gray-400 font-mono">
                          <span>Model: {aiResult.model || "gpt-4o-mini"}</span>
                          <span>Est. Cost: ${aiResult.costEstimate ? aiResult.costEstimate.toFixed(5) : "0.00000"}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

          </div>
        </div>

      </div>
    </div>
  );
};
