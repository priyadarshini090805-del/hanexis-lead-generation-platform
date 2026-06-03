import React, { useState, useEffect, useMemo } from "react";
import { 
  Plus, Upload, Download, RefreshCw, X, Shield, AlertTriangle, 
  Check, FileSpreadsheet, ListFilter, HelpCircle, Columns, Sparkles
} from "lucide-react";
import { Lead, LeadStatus } from "../types.js";
import { LeadDashboard } from "./LeadDashboard.js";
import { LeadTable } from "./LeadTable.js";
import { LeadDetail } from "./LeadDetail.js";
import { LeadImportExport } from "./LeadImportExport.js";
import { LeadDuplicateWiz } from "./LeadDuplicateWiz.js";
import { AIDashboard } from "./AIDashboard.js";

interface LeadsWorkspaceProps {
  token: string;
  currUser: { id: string; email: string; role: string; name?: string | null };
}

export const LeadsWorkspace: React.FC<LeadsWorkspaceProps> = ({
  token,
  currUser
}) => {
  // Directory state
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Filter parameters state
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [source, setSource] = useState("");
  const [assignee, setAssignee] = useState("");
  const [country, setCountry] = useState("");
  const [industry, setIndustry] = useState("");
  const [dateStart, setDateStart] = useState("");
  const [dateEnd, setDateEnd] = useState("");

  // Assignees roster directory
  const [assignees, setAssignees] = useState<{ id: string; name: string | null; email: string; role: string }[]>([]);

  // Sub-views swapping tracker
  const [viewState, setViewState] = useState<"table" | "detail" | "imports" | "ai">("table");
  const [activeLeadId, setActiveLeadId] = useState<string | null>(null);
  const [selectedAiLeadId, setSelectedAiLeadId] = useState<string | null>(null);

  // Manual modal creation controller
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);

  // Lead Form state keys
  const [formFirstName, setFormFirstName] = useState("");
  const [formLastName, setFormLastName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formCompany, setFormCompany] = useState("");
  const [formJobTitle, setFormJobTitle] = useState("");
  const [formWebsite, setFormWebsite] = useState("");
  const [formIndustry, setFormIndustry] = useState("");
  const [formCountry, setFormCountry] = useState("");
  const [formState, setFormState] = useState("");
  const [formCity, setFormCity] = useState("");
  const [formLinkedinUrl, setFormLinkedinUrl] = useState("");
  const [formSource, setFormSource] = useState("manual");
  const [formNotes, setFormNotes] = useState("");
  const [formAssignedUserId, setFormAssignedUserId] = useState("");
  const [formTagsString, setFormTagsString] = useState("");

  // Duplicates Review State holders
  const [duplicateConflicts, setDuplicateConflicts] = useState<Lead[]>([]);
  const [pendingIncomingPayload, setPendingIncomingPayload] = useState<any | null>(null);

  // Query API lead directories
  const fetchLeads = async () => {
    setLoading(true);
    try {
      const qp = new URLSearchParams();
      if (search) qp.append("search", search);
      if (status) qp.append("status", status);
      if (source) qp.append("source", source);
      if (assignee) qp.append("assignedUserId", assignee);
      if (country) qp.append("country", country);
      if (industry) qp.append("industry", industry);
      if (dateStart) qp.append("dateStart", dateStart);
      if (dateEnd) qp.append("dateEnd", dateEnd);

      const res = await fetch(`/api/leads?${qp.toString()}`, {
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (!res.ok) throw new Error("Could not download CRM lead archives information");
      const data = await res.json();
      setLeads(data.leads || []);
      setErrorMsg("");
    } catch (err: any) {
      setErrorMsg(err.message || "Pipeline retrieval issue.");
    } finally {
      setLoading(false);
    }
  };

  const fetchAssigneesRoster = async () => {
    try {
      const res = await fetch("/api/leads/assignees", {
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setAssignees(data.assignees || []);
      }
    } catch {}
  };

  // Run searches whenever query definitions shifts
  useEffect(() => {
    fetchLeads();
  }, [search, status, source, assignee, country, industry, dateStart, dateEnd]);

  useEffect(() => {
    fetchAssigneesRoster();
  }, []);

  // Compute country list and industry list dynamically for dropdown options
  const countries = useMemo(() => {
    const list = leads.map(l => l.country).filter(Boolean);
    return Array.from(new Set(list)) as string[];
  }, [leads]);

  const industries = useMemo(() => {
    const list = leads.map(l => l.industry).filter(Boolean);
    return Array.from(new Set(list)) as string[];
  }, [leads]);

  const handleClearFilters = () => {
    setSearch("");
    setStatus("");
    setSource("");
    setAssignee("");
    setCountry("");
    setIndustry("");
    setDateStart("");
    setDateEnd("");
  };

  // Clear modal helper
  const handleResetForm = () => {
    setFormFirstName("");
    setFormLastName("");
    setFormEmail("");
    setFormPhone("");
    setFormCompany("");
    setFormJobTitle("");
    setFormWebsite("");
    setFormIndustry("");
    setFormCountry("");
    setFormState("");
    setFormCity("");
    setFormLinkedinUrl("");
    setFormSource("manual");
    setFormNotes("");
    setFormAssignedUserId("");
    setFormTagsString("");
    setEditingLead(null);
    setDuplicateConflicts([]);
    setPendingIncomingPayload(null);
  };

  const handleOpenCreateModal = () => {
    handleResetForm();
    setShowCreateModal(true);
  };

  const handleOpenEditModal = (target: Lead) => {
    handleResetForm();
    setEditingLead(target);
    setFormFirstName(target.firstName);
    setFormLastName(target.lastName || "");
    setFormEmail(target.email);
    setFormPhone(target.phone || "");
    setFormCompany(target.company || "");
    setFormJobTitle(target.jobTitle || "");
    setFormWebsite(target.website || "");
    setFormIndustry(target.industry || "");
    setFormCountry(target.country || "");
    setFormState(target.state || "");
    setFormCity(target.city || "");
    setFormLinkedinUrl(target.linkedinUrl || "");
    setFormSource(target.source);
    setFormAssignedUserId(target.assignedUserId || "");
    setFormTagsString(target.tags ? target.tags.join(", ") : "");
    setShowCreateModal(true);
  };

  // Submit lead (inserts or puts editing)
  const handleSaveLead = async (e: React.FormEvent, forceSave: boolean = false) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    const tagsArr = formTagsString.split(",").map(t => t.trim()).filter(Boolean);
    const body: any = {
      firstName: formFirstName.slice(0, 50).trim(),
      lastName: formLastName.slice(0, 50).trim(),
      email: formEmail.toLowerCase().trim(),
      phone: formPhone.trim(),
      company: formCompany.trim(),
      jobTitle: formJobTitle.trim(),
      website: formWebsite.trim(),
      industry: formIndustry.trim(),
      country: formCountry.trim(),
      state: formState.trim(),
      city: formCity.trim(),
      linkedinUrl: formLinkedinUrl.trim(),
      source: formSource,
      notes: formNotes.trim(),
      tags: tagsArr,
      assignedUserId: formAssignedUserId === "" ? null : formAssignedUserId,
    };

    if (forceSave) {
      body.forceSave = true;
    }

    try {
      if (editingLead) {
        // Edit Endpoint
        const res = await fetch(`/api/leads/${editingLead.id}`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
          },
          body: JSON.stringify(body)
        });
        if (!res.ok) {
          const err = await res.json();
          throw new Error(err.error || "Update operation failed");
        }
        setSuccessMsg("Lead properties saved successfully.");
      } else {
        // Create Endpoint
        const res = await fetch("/api/leads", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
          },
          body: JSON.stringify(body)
        });

        const data = await res.json();
        if (!res.ok) {
          if (res.status === 409 && data.duplicateReviewRequired) {
            // Block and activate Duplicate reviewer panel!
            setDuplicateConflicts(data.duplicates || []);
            setPendingIncomingPayload(body);
            return; // Halt form progression
          }
          throw new Error(data.error || "Creation parameters were rejected by validator");
        }
        setSuccessMsg("Lead registered in pipeline.");
      }

      setShowCreateModal(false);
      handleResetForm();
      fetchLeads();

    } catch (err: any) {
      setErrorMsg(err.message || "Manual submission issue");
    }
  };

  // Duplicate Wiz Resolve Merging Call
  const handleMergeDuplicates = async (survivorId: string, victimId: string) => {
    try {
      const res = await fetch("/api/leads/duplicates/merge", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ survivorId, victimId })
      });
      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || "Merger was not authorized");
      }
      setSuccessMsg("Records merged cleanly. Victim details absorbed.");
      setShowCreateModal(false);
      handleResetForm();
      fetchLeads();
    } catch (err: any) {
      alert(err.message || "Merging pipeline issue");
    }
  };

  // Force Save duplicate creation
  const handleForceSaveDuplicate = async () => {
    if (!pendingIncomingPayload) return;
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ ...pendingIncomingPayload, forceSave: true })
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Ingestion parameters rejected");
      }
      setSuccessMsg("Duplicate lead created anyway.");
      setShowCreateModal(false);
      handleResetForm();
      fetchLeads();
    } catch (err: any) {
      alert(err.message || "Could not ignore warnings");
    }
  };

  // Bulk Updates
  const handleBulkUpdate = async (ids: string[], updates: any) => {
    try {
      const res = await fetch("/api/leads/bulk-update", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ ids, updates })
      });
      if (!res.ok) throw new Error("Bulk update aborted by verification rules");
      setSuccessMsg("Modified bulk lead list.");
      fetchLeads();
    } catch (err: any) {
      alert(err.message || "Bulk operation error");
    }
  };

  // Bulk Deletions
  const handleBulkDelete = async (ids: string[]) => {
    try {
      const res = await fetch("/api/leads/bulk-delete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ ids })
      });
      if (!res.ok) throw new Error("Bulk deletion was rejected");
      setSuccessMsg("Checked leads purged.");
      fetchLeads();
    } catch (err: any) {
      alert(err.message || "Bulk remove error");
    }
  };

  // Purge single dossier record
  const handleDeleteLeadsSingle = async (id: string) => {
    if (!confirm("Are you sure you want to permanently delete this lead? This action is irreversible.")) return;
    try {
      const res = await fetch(`/api/leads/${id}`, {
        method: "DELETE",
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (!res.ok) throw new Error("Purge request rejected");
      setSuccessMsg("Dossier record purged.");
      fetchLeads();
    } catch (err: any) {
      alert(err.message || "Purge execution issue");
    }
  };

  return (
    <div className="flex flex-col gap-6" id="crm_leads_workspace_wrapper">
      
      {/* Dynamic Notifications */}
      {successMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-150 text-emerald-800 rounded-lg text-xs font-sans flex items-center justify-between select-none">
          <div className="flex items-center gap-1.5 font-bold">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg("")} className="text-emerald-500 hover:text-emerald-700 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Primary header panel containing action buttons */}
      {viewState === "table" && (
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 select-none">
          <div className="text-left">
            <h1 className="text-xl font-bold font-sans text-gray-905 flex items-center gap-2">
              <Shield className="w-5 h-5 text-indigo-600" />
              <span>CRM Lead Pipeline</span>
            </h1>
            <p className="text-xs text-gray-400 font-sans mt-0.5">Segment, track, allocate, and import pipeline resources directly.</p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => { setSelectedAiLeadId(null); setViewState("ai"); }}
              className="px-4 py-2 border border-indigo-100 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors shadow-sm"
              id="open_ai_personalization_btn"
            >
              <Sparkles className="w-4 h-4 text-indigo-500" />
              <span>AI Personalization Engine</span>
            </button>

            <button 
              onClick={() => setViewState("imports")}
              className="px-4 py-2 border border-gray-200.5 bg-white text-gray-650 hover:bg-gray-50 rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors shadow-sm"
              id="open_importer_btn"
            >
              <Upload className="w-4 h-4 text-gray-400" />
              <span>Import XLSX/CSV</span>
            </button>

            <button 
              onClick={handleOpenCreateModal}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors shadow-sm leading-none"
              id="create_lead_modal_trigger"
            >
              <Plus className="w-4.5 h-4.5 shrink-0" />
              <span>Manual Entry</span>
            </button>
          </div>
        </div>
      )}

      {/* SWAPPING SUB-PANELS OUTLET */}
      {viewState === "table" && (
        <>
          <LeadDashboard 
            leads={leads}
            search={search}
            setSearch={setSearch}
            status={status}
            setStatus={setStatus}
            source={source}
            setSource={setSource}
            assignee={assignee}
            setAssignee={setAssignee}
            country={country}
            setCountry={setCountry}
            industry={industry}
            setIndustry={setIndustry}
            dateStart={dateStart}
            setDateStart={setDateStart}
            dateEnd={dateEnd}
            setDateEnd={setDateEnd}
            clearFilters={handleClearFilters}
            assignees={assignees}
            countries={countries}
            industries={industries}
          />
          
          {loading ? (
            <div className="bg-white p-16 text-center text-gray-400 border border-gray-150 rounded-xl font-sans font-semibold animate-pulse select-none">
              Loading pipeline matching lead archives...
            </div>
          ) : (
            <LeadTable 
              leads={leads}
              onSelectLead={(id) => { setActiveLeadId(id); setViewState("detail"); }}
              onEditLead={(l) => handleOpenEditModal(l)}
              onDeleteLead={handleDeleteLeadsSingle}
              assignees={assignees}
              onBulkUpdate={handleBulkUpdate}
              onBulkDelete={handleBulkDelete}
              userRole={currUser.role}
            />
          )}
        </>
      )}

      {viewState === "detail" && activeLeadId && (
        <LeadDetail 
          leadId={activeLeadId}
          onBack={() => { setViewState("table"); fetchLeads(); }}
          token={token}
          assignees={assignees}
          onUpdateLead={() => {}}
        />
      )}

      {viewState === "imports" && (
        <LeadImportExport 
          token={token}
          onDone={fetchLeads}
          onClose={() => setViewState("table")}
          leads={leads}
          assignees={assignees}
        />
      )}

      {viewState === "ai" && (
        <AIDashboard 
          token={token}
          currUser={currUser}
          leads={leads}
          onBack={() => setViewState("table")}
          initialLeadId={selectedAiLeadId}
        />
      )}

      {/* CREATE / EDIT DIALOG FORM MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-[2px] z-50 flex items-center justify-center p-4">
          
          {/* If there's an active duplicate reviewing pending, block form UI and render the Duplicate reviewer wizard instead! */}
          {duplicateConflicts.length > 0 ? (
            <LeadDuplicateWiz 
              incomingLeadData={pendingIncomingPayload}
              duplicates={duplicateConflicts}
              onMerge={handleMergeDuplicates}
              onForceSave={handleForceSaveDuplicate}
              onCancel={() => setDuplicateConflicts([])} // Returns to manual form for alterations
            />
          ) : (
            <div className="bg-white rounded-xl border border-gray-150 shadow-2xl max-w-2xl w-full flex flex-col text-left overflow-hidden animate-in zoom-in-95 duration-100 max-h-[90vh]">
              
              {/* Header Title */}
              <div className="bg-gray-50 px-6 py-4 border-b border-gray-150 flex items-center justify-between select-none">
                <h3 className="text-sm font-bold font-sans text-gray-802">
                  {editingLead ? `Alter Record: ${editingLead.fullName}` : "Add Manual CRM Entry"}
                </h3>
                <button onClick={() => setShowCreateModal(false)} className="text-gray-400 hover:text-gray-600 cursor-pointer">
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>

              {/* Form body */}
              <form onSubmit={(e) => handleSaveLead(e, false)} className="flex flex-col flex-grow overflow-y-auto p-6 gap-4 font-sans text-xs">
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* First Name */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-mono text-gray-400 font-bold uppercase">First Name <span className="text-rose-500">*</span></label>
                    <input 
                      type="text"
                      required
                      placeholder="Input first name..."
                      value={formFirstName}
                      onChange={(e) => setFormFirstName(e.target.value)}
                      className="p-2 border border-gray-200 rounded-lg outline-none focus:border-indigo-500 bg-white"
                    />
                  </div>

                  {/* Last Name */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-mono text-gray-400 font-bold uppercase">Last Name</label>
                    <input 
                      type="text"
                      placeholder="Input last name..."
                      value={formLastName}
                      onChange={(e) => setFormLastName(e.target.value)}
                      className="p-2 border border-gray-200 rounded-lg outline-none focus:border-indigo-500 bg-white"
                    />
                  </div>

                  {/* Email Address */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-mono text-gray-400 font-bold uppercase">Email Address <span className="text-rose-500">*</span></label>
                    <input 
                      type="email"
                      required
                      placeholder="Input business email..."
                      value={formEmail}
                      onChange={(e) => setFormEmail(e.target.value)}
                      className="p-2 border border-gray-200 rounded-lg outline-none focus:border-indigo-500 bg-white"
                    />
                  </div>

                  {/* Phone */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-mono text-gray-400 font-bold uppercase">Phone Number</label>
                    <input 
                      type="text"
                      placeholder="Input telephone format..."
                      value={formPhone}
                      onChange={(e) => setFormPhone(e.target.value)}
                      className="p-2 border border-gray-200 rounded-lg outline-none focus:border-indigo-500 bg-white"
                    />
                  </div>

                  {/* Company */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-mono text-gray-400 font-bold uppercase">Corporation / Company</label>
                    <input 
                      type="text"
                      placeholder="Input enterprise name..."
                      value={formCompany}
                      onChange={(e) => setFormCompany(e.target.value)}
                      className="p-2 border border-gray-200 rounded-lg outline-none focus:border-indigo-500 bg-white"
                    />
                  </div>

                  {/* Job Title */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-mono text-gray-400 font-bold uppercase">Business Title / Role</label>
                    <input 
                      type="text"
                      placeholder="E.g. Vice President, Procurement..."
                      value={formJobTitle}
                      onChange={(e) => setFormJobTitle(e.target.value)}
                      className="p-2 border border-gray-200 rounded-lg outline-none focus:border-indigo-500 bg-white"
                    />
                  </div>
                </div>

                {/* Secondary data parameters */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-gray-100">
                  
                  {/* Country */}
                  <div className="flex flex-col gap-1">
                    <label className="text-[9px] font-mono text-gray-400 uppercase font-black">Country</label>
                    <input 
                      type="text"
                      placeholder="Locale..."
                      value={formCountry}
                      onChange={(e) => setFormCountry(e.target.value)}
                      className="p-1.5 border border-gray-200 rounded-lg outline-none bg-white text-xs"
                    />
                  </div>

                  {/* City */}
                  <div className="flex flex-col gap-1">
                    <label className="text-[9px] font-mono text-gray-400 uppercase font-black">City</label>
                    <input 
                      type="text"
                      placeholder="Location City..."
                      value={formCity}
                      onChange={(e) => setFormCity(e.target.value)}
                      className="p-1.5 border border-gray-200 rounded-lg outline-none bg-white text-xs"
                    />
                  </div>

                  {/* Industry */}
                  <div className="flex flex-col gap-1">
                    <label className="text-[9px] font-mono text-gray-400 uppercase font-black">Vertical Industry</label>
                    <input 
                      type="text"
                      placeholder="E.g. Healthcare, Tech..."
                      value={formIndustry}
                      onChange={(e) => setFormIndustry(e.target.value)}
                      className="p-1.5 border border-gray-200 rounded-lg outline-none bg-white text-xs"
                    />
                  </div>

                  {/* Website */}
                  <div className="flex flex-col gap-1">
                    <label className="text-[9px] font-mono text-gray-400 uppercase font-black">Website URL</label>
                    <input 
                      type="text"
                      placeholder="https://..."
                      value={formWebsite}
                      onChange={(e) => setFormWebsite(e.target.value)}
                      className="p-1.5 border border-gray-200 rounded-lg outline-none bg-white text-xs"
                    />
                  </div>

                  {/* LinkedIn Url */}
                  <div className="flex flex-col gap-1 col-span-2">
                    <label className="text-[9px] font-mono text-gray-400 uppercase font-black">LinkedIn Account Link</label>
                    <input 
                      type="text"
                      placeholder="https://linkedin.com/in/..."
                      value={formLinkedinUrl}
                      onChange={(e) => setFormLinkedinUrl(e.target.value)}
                      className="p-1.5 border border-gray-200 rounded-lg outline-none bg-white text-xs"
                    />
                  </div>

                </div>

                {/* Allocations owners */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-gray-100">
                  {/* Lead Source */}
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-mono text-gray-450 uppercase font-bold">Source Stream</label>
                    <select
                      value={formSource}
                      onChange={(e) => setFormSource(e.target.value)}
                      className="p-2 border border-gray-200 rounded-lg outline-none bg-white cursor-pointer"
                    >
                      <option value="manual">Manual Entry</option>
                      <option value="import">Import file upload</option>
                      <option value="website">Corporate Website</option>
                      <option value="linkedin">LinkedIn Channel</option>
                      <option value="google">Google Campaign</option>
                      <option value="referral">Internal Referral</option>
                      <option value="api">Dynamic API Key</option>
                      <option value="campaign">Marketing Campaign</option>
                    </select>
                  </div>

                  {/* Assigned User */}
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-mono text-gray-455 uppercase font-bold">Allocate Owner</label>
                    <select
                      value={formAssignedUserId}
                      onChange={(e) => setFormAssignedUserId(e.target.value)}
                      className="p-2 border border-gray-200 rounded-lg outline-none bg-white cursor-pointer"
                    >
                      <option value="">-- Keep Unassigned --</option>
                      {assignees.map(a => (
                        <option key={a.id} value={a.id}>{a.name || a.email} ({a.role})</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Tags multi string */}
                <div className="flex flex-col gap-1.5">
                  <label className="text-[10px] font-mono text-gray-400 font-bold uppercase">Manual Tags (comma separated)</label>
                  <input 
                    type="text"
                    placeholder="E.g. VIP, Hot, LeadGen2026..."
                    value={formTagsString}
                    onChange={(e) => setFormTagsString(e.target.value)}
                    className="p-2 border border-gray-200 rounded-lg outline-none bg-white"
                  />
                </div>

                {/* First comment note */}
                {!editingLead && (
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-mono text-gray-450 uppercase font-bold">First Activity Memo / Comment</label>
                    <input 
                      type="text"
                      placeholder="Insert first CRM comment details (optional)..."
                      value={formNotes}
                      onChange={(e) => setFormNotes(e.target.value)}
                      className="p-2 border border-gray-200 rounded-lg outline-none bg-white"
                    />
                  </div>
                )}

                {/* Error Banner inside modal */}
                {errorMsg && (
                  <div className="p-3 bg-rose-50 border border-rose-150 text-rose-700 text-xs rounded-lg flex items-center gap-1.5 leading-relaxed font-sans">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {/* Action footer */}
                <div className="flex justify-end gap-3 pt-4 border-t border-gray-100 select-none">
                  <button 
                    type="button" 
                    onClick={() => setShowCreateModal(false)}
                    className="p-2 px-4 border border-gray-200 text-gray-600 rounded-lg hover:bg-gray-50 cursor-pointer"
                  >
                    Discard Changes
                  </button>
                  <button 
                    type="submit"
                    className="p-2 px-6 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-black shadow shadow-indigo-200 cursor-pointer text-xs"
                    id="save_lead_particulars_submit"
                  >
                    Commit Lead Particulars
                  </button>
                </div>

              </form>

            </div>
          )}

        </div>
      )}

    </div>
  );
};
