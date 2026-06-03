import React, { useState } from "react";
import { 
  TrendingUp, Star, CheckCircle, RefreshCw, XCircle, Search, Filter, 
  ChevronDown, ChevronUp, Save, Trash2, Calendar
} from "lucide-react";
import { Lead, LeadStatus } from "../types.js";

interface LeadDashboardProps {
  leads: Lead[];
  search: string;
  setSearch: (s: string) => void;
  status: string;
  setStatus: (s: string) => void;
  source: string;
  setSource: (s: string) => void;
  assignee: string;
  setAssignee: (s: string) => void;
  country: string;
  setCountry: (s: string) => void;
  industry: string;
  setIndustry: (s: string) => void;
  dateStart: string;
  setDateStart: (s: string) => void;
  dateEnd: string;
  setDateEnd: (s: string) => void;
  clearFilters: () => void;
  assignees: { id: string; name: string | null; email: string }[];
  countries: string[];
  industries: string[];
}

export const LeadDashboard: React.FC<LeadDashboardProps> = ({
  leads,
  search, setSearch,
  status, setStatus,
  source, setSource,
  assignee, setAssignee,
  country, setCountry,
  industry, setIndustry,
  dateStart, setDateStart,
  dateEnd, setDateEnd,
  clearFilters,
  assignees,
  countries,
  industries
}) => {
  const [showFilters, setShowFilters] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [savedFilters, setSavedFilters] = useState<{ name: string; search: string; status: string; source: string; assignee: string; country: string; industry: string }[]>(() => {
    try {
      const saved = localStorage.getItem("crm_saved_filters");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Calculate high-fidelity cards
  const stats = React.useMemo(() => {
    let total = leads.length;
    let newLeads = leads.filter(l => l.status === LeadStatus.NEW).length;
    let contactedOf = leads.filter(l => l.status === LeadStatus.CONTACTED).length;
    let converted = leads.filter(l => l.status === LeadStatus.CONVERTED).length;
    let lost = leads.filter(l => l.status === LeadStatus.LOST).length;

    return { total, newLeads, contactedOf, converted, lost };
  }, [leads]);

  const handleSaveFilter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!saveName.trim()) return;
    const item = {
      name: saveName.trim(),
      search,
      status,
      source,
      assignee,
      country,
      industry
    };
    const nextSaved = [...savedFilters.filter(f => f.name !== item.name), item];
    setSavedFilters(nextSaved);
    localStorage.setItem("crm_saved_filters", JSON.stringify(nextSaved));
    setSaveName("");
  };

  const handleLoadFilter = (f: typeof savedFilters[number]) => {
    setSearch(f.search);
    setStatus(f.status);
    setSource(f.source);
    setAssignee(f.assignee);
    setCountry(f.country);
    setIndustry(f.industry);
  };

  const handleDeleteFilter = (name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextSaved = savedFilters.filter(f => f.name !== name);
    setSavedFilters(nextSaved);
    localStorage.setItem("crm_saved_filters", JSON.stringify(nextSaved));
  };

  return (
    <div className="flex flex-col gap-6" id="lead_dashboard_section">
      {/* Dynamic Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {/* Total Leads */}
        <div className="bg-white p-4 rounded-xl border border-gray-150 shadow-sm flex items-center gap-4">
          <div className="p-3 bg-indigo-50 text-indigo-600 rounded-lg">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[10px] font-mono font-semibold text-gray-400 uppercase tracking-wider leading-none">Total Leads</p>
            <h3 className="text-xl font-bold font-sans text-gray-905 mt-1">{stats.total}</h3>
          </div>
        </div>

        {/* New Leads */}
        <div className="bg-white p-4 rounded-xl border border-gray-150 shadow-sm flex items-center gap-4">
          <div className="p-3 bg-blue-50 text-blue-600 rounded-lg">
            <Star className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[10px] font-mono font-semibold text-gray-400 uppercase tracking-wider leading-none">New Leads</p>
            <h3 className="text-xl font-bold font-sans text-gray-905 mt-1">{stats.newLeads}</h3>
          </div>
        </div>

        {/* Contacted */}
        <div className="bg-white p-4 rounded-xl border border-gray-150 shadow-sm flex items-center gap-4">
          <div className="p-3 bg-amber-50 text-amber-600 rounded-lg">
            <RefreshCw className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[10px] font-mono font-semibold text-gray-400 uppercase tracking-wider leading-none">Contacted</p>
            <h3 className="text-xl font-bold font-sans text-gray-905 mt-1">{stats.contactedOf}</h3>
          </div>
        </div>

        {/* Converted */}
        <div className="bg-white p-4 rounded-xl border border-gray-150 shadow-sm flex items-center gap-4">
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-lg">
            <CheckCircle className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[10px] font-mono font-semibold text-gray-400 uppercase tracking-wider leading-none">Converted</p>
            <h3 className="text-xl font-bold font-sans text-emerald-705 mt-1">{stats.converted}</h3>
          </div>
        </div>

        {/* Lost */}
        <div className="bg-white p-4 rounded-xl border border-gray-150 shadow-sm flex items-center gap-4 col-span-2 lg:col-span-1">
          <div className="p-3 bg-rose-50 text-rose-600 rounded-lg">
            <XCircle className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[10px] font-mono font-semibold text-gray-400 uppercase tracking-wider leading-none">Lost Leads</p>
            <h3 className="text-xl font-bold font-sans text-rose-605 mt-1">{stats.lost}</h3>
          </div>
        </div>
      </div>

      {/* Advanced Collapsible Search & Filter Pane */}
      <div className="bg-white p-4 rounded-xl border border-gray-150 shadow-sm flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row gap-3">
          {/* Main search input */}
          <div className="relative flex-grow">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
            <input 
              type="text"
              placeholder="Search leads across Name, Email, Phone, Company, Tags..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 text-sm rounded-lg border border-gray-200 outline-none focus:border-indigo-500 font-sans"
              id="global_lead_search_input"
            />
          </div>

          <div className="flex gap-2">
            {/* Collapse toggle */}
            <button 
              onClick={() => setShowFilters(!showFilters)}
              className={`px-4 py-2 rounded-lg text-sm border flex items-center gap-2 font-medium cursor-pointer transition-all ${
                showFilters 
                  ? "bg-indigo-50 border-indigo-200 text-indigo-700" 
                  : "bg-white border-gray-200 hover:border-gray-350 text-gray-650"
              }`}
              id="filter_collapse_toggle"
            >
              <Filter className="w-4 h-4" />
              <span>Filters</span>
              {showFilters ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {/* Clear Filters */}
            {(search || status || source || assignee || country || industry || dateStart || dateEnd) && (
              <button 
                onClick={clearFilters}
                className="px-4 py-2 border border-gray-200 rounded-lg text-sm font-medium hover:bg-gray-50 text-gray-600 cursor-pointer transition-colors"
                id="clear_filters_btn"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Saved Filters Shortcut pills */}
        {savedFilters.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-semibold font-mono text-gray-400 uppercase">Saved:</span>
            {savedFilters.map(f => (
              <span 
                key={f.name}
                onClick={() => handleLoadFilter(f)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs bg-gray-50 hover:bg-gray-100 text-gray-700 border border-gray-200 rounded-full cursor-pointer transition-colors"
              >
                <span>{f.name}</span>
                <Trash2 
                  className="w-3 h-3 text-gray-400 hover:text-rose-600 shrink-0" 
                  onClick={(e) => handleDeleteFilter(f.name, e)}
                />
              </span>
            ))}
          </div>
        )}

        {/* Filters dropdown inputs */}
        {showFilters && (
          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-4 p-4 bg-gray-50/50 rounded-lg border border-gray-100 transition-all">
            {/* Status */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] font-mono text-gray-400 font-bold uppercase">Status Profile</label>
              <select 
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="p-2 text-xs rounded-lg border border-gray-200 bg-white font-sans outline-none focus:border-indigo-500"
              >
                <option value="">All Statuses</option>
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

            {/* Source */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] font-mono text-gray-400 font-bold uppercase">Lead Source</label>
              <select 
                value={source}
                onChange={(e) => setSource(e.target.value)}
                className="p-2 text-xs rounded-lg border border-gray-200 bg-white font-sans outline-none focus:border-indigo-500"
              >
                <option value="">All Sources</option>
                <option value="manual">Manual Entry</option>
                <option value="import">Roster Import</option>
                <option value="website">Corporate Website</option>
                <option value="linkedin">LinkedIn Pipeline</option>
                <option value="google">Google Campaign</option>
                <option value="referral">Internal Referral</option>
                <option value="api">Automated API</option>
                <option value="campaign">Marketing Campaign</option>
              </select>
            </div>

            {/* Assignee */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] font-mono text-gray-400 font-bold uppercase">Assigned Professional</label>
              <select 
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
                className="p-2 text-xs rounded-lg border border-gray-200 bg-white font-sans outline-none focus:border-indigo-500 focus:ring-0"
              >
                <option value="">All Assignees</option>
                <option value="unassigned">Unassigned Only</option>
                {assignees.map(a => (
                  <option key={a.id} value={a.id}>{a.name || a.email} ({a.id})</option>
                ))}
              </select>
            </div>

            {/* Country */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] font-mono text-gray-400 font-bold uppercase">Country Locale</label>
              <select 
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="p-2 text-xs rounded-lg border border-gray-200 bg-white font-sans outline-none focus:border-indigo-500 focus:ring-0"
              >
                <option value="">All Countries</option>
                {countries.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            {/* Industry */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] font-mono text-gray-400 font-bold uppercase">Vertical / Industry</label>
              <select 
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                className="p-2 text-xs rounded-lg border border-gray-200 bg-white font-sans outline-none focus:border-indigo-500 focus:ring-0"
              >
                <option value="">All Industries</option>
                {industries.map(ind => (
                  <option key={ind} value={ind}>{ind}</option>
                ))}
              </select>
            </div>

            {/* Date Start */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] font-mono text-gray-400 font-bold uppercase">Added Since Date</label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-gray-400 absolute right-2.5 top-2.5" />
                <input 
                  type="date"
                  value={dateStart}
                  onChange={(e) => setDateStart(e.target.value)}
                  className="w-full p-2 text-xs rounded-lg border border-gray-200 bg-white font-sans pr-8 outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* Date End */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] font-mono text-gray-400 font-bold uppercase">Added Before Date</label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-gray-400 absolute right-2.5 top-2.5" />
                <input 
                  type="date"
                  value={dateEnd}
                  onChange={(e) => setDateEnd(e.target.value)}
                  className="w-full p-2 text-xs rounded-lg border border-gray-200 bg-white font-sans pr-8 outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* Save Filter Form */}
            <form onSubmit={handleSaveFilter} className="flex flex-col gap-1.5 justify-end">
              <label className="text-[10px] font-mono text-gray-400 font-bold uppercase">Save Current Segment</label>
              <div className="flex gap-1.5">
                <input 
                  type="text"
                  placeholder="Segment label..."
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  className="flex-grow p-1.5 text-xs rounded-lg border border-gray-200 bg-white font-sans outline-none focus:border-indigo-500"
                />
                <button 
                  type="submit"
                  title="Save search parameters segment"
                  disabled={!saveName.trim()}
                  className="p-1.5 px-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-lg cursor-pointer flex items-center justify-center transition-colors shadow-sm text-xs"
                >
                  <Save className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
