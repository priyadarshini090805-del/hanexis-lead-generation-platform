import React, { useState } from "react";
import { 
  ArrowUpDown, ChevronLeft, ChevronRight, User, Circle, ShieldAlert,
  Trash2, UserCheck, CheckCircle2, Bookmark, Eye, Edit2, AlertTriangle
} from "lucide-react";
import { Lead, LeadStatus } from "../types.js";

interface LeadTableProps {
  leads: Lead[];
  onSelectLead: (id: string) => void;
  onEditLead: (lead: Lead) => void;
  onDeleteLead: (id: string) => void;
  assignees: { id: string; name: string | null; email: string }[];
  onBulkUpdate: (ids: string[], updates: any) => Promise<void>;
  onBulkDelete: (ids: string[]) => Promise<void>;
  userRole: string;
}

type SortField = "fullName" | "company" | "email" | "phone" | "status" | "createdAt";

export const LeadTable: React.FC<LeadTableProps> = ({
  leads,
  onSelectLead,
  onEditLead,
  onDeleteLead,
  assignees,
  onBulkUpdate,
  onBulkDelete,
  userRole
}) => {
  const [sortField, setSortField] = useState<SortField>("createdAt");
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Bulk operation states
  const [bulkStatus, setBulkStatus] = useState("");
  const [bulkAssignee, setBulkAssignee] = useState("");
  const [showBulkConfirmDelete, setShowBulkConfirmDelete] = useState(false);

  // Sorting logic
  const sortedLeads = React.useMemo(() => {
    return [...leads].sort((a, b) => {
      let valA = a[sortField] || "";
      let valB = b[sortField] || "";

      if (typeof valA === "string" && typeof valB === "string") {
        return sortAsc 
          ? valA.localeCompare(valB) 
          : valB.localeCompare(valA);
      }
      return 0;
    });
  }, [leads, sortField, sortAsc]);

  // Pagination bounds
  const totalPages = Math.ceil(sortedLeads.length / pageSize) || 1;
  const paginatedLeads = React.useMemo(() => {
    const startIdx = (currentPage - 1) * pageSize;
    return sortedLeads.slice(startIdx, startIdx + pageSize);
  }, [sortedLeads, currentPage, pageSize]);

  // Reset page helper on length shifts
  React.useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [leads.length, totalPages, currentPage]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === paginatedLeads.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(paginatedLeads.map(l => l.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter(x => x !== id));
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

  const handleBulkStatusChange = async (val: string) => {
    if (!val) return;
    await onBulkUpdate(selectedIds, { status: val });
    setBulkStatus("");
    setSelectedIds([]);
  };

  const handleBulkAssignChange = async (val: string) => {
    if (!val) return;
    const updateVal = val === "clear" ? null : val;
    await onBulkUpdate(selectedIds, { assignedUserId: updateVal });
    setBulkAssignee("");
    setSelectedIds([]);
  };

  const handleBulkDeleteSubmit = async () => {
    await onBulkDelete(selectedIds);
    setSelectedIds([]);
    setShowBulkConfirmDelete(false);
  };

  // Status badges colors matching approved Enterprise design
  const getStatusBadge = (status: LeadStatus) => {
    switch (status) {
      case LeadStatus.NEW:
        return "bg-blue-50 border-blue-200 text-blue-700";
      case LeadStatus.ASSIGNED:
        return "bg-indigo-50 border-indigo-200 text-indigo-705";
      case LeadStatus.CONTACTED:
        return "bg-amber-50 border-amber-250 text-amber-705";
      case LeadStatus.QUALIFIED:
        return "bg-teal-50 border-teal-200 text-teal-705";
      case LeadStatus.PROPOSAL_SENT:
        return "bg-purple-50 border-purple-200 text-purple-705";
      case LeadStatus.NEGOTIATION:
        return "bg-violet-50 border-violet-200 text-violet-705";
      case LeadStatus.CONVERTED:
        return "bg-emerald-50 border-emerald-200 text-emerald-705";
      case LeadStatus.LOST:
        return "bg-rose-50 border-rose-200 text-rose-700";
      case "archived":
        return "bg-gray-100 border-gray-200 text-gray-500";
      default:
        return "bg-gray-50 border-gray-200 text-gray-600";
    }
  };

  return (
    <div className="bg-white rounded-xl border border-gray-150 shadow-sm overflow-hidden flex flex-col" id="lead_table_section">
      {/* Scrollable grid frame */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[900px]">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-150 text-[10px] uppercase font-mono text-gray-400 font-bold">
              {/* Batch Select Box */}
              <th className="p-4 w-12 text-center">
                <input 
                  type="checkbox"
                  checked={paginatedLeads.length > 0 && selectedIds.length === paginatedLeads.length}
                  onChange={toggleSelectAll}
                  className="rounded border-gray-300 text-indigo-600 focus:ring-0 outline-none h-4 w-4 shrink-0"
                />
              </th>
              
              {/* Column Sort: Name */}
              <th className="p-4 cursor-pointer hover:bg-gray-100" onClick={() => toggleSort("fullName")}>
                <div className="flex items-center gap-1.5">
                  <span>Name</span>
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </div>
              </th>

              {/* Column Sort: Company */}
              <th className="p-4 cursor-pointer hover:bg-gray-100" onClick={() => toggleSort("company")}>
                <div className="flex items-center gap-1.5">
                  <span>Company & Job Title</span>
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </div>
              </th>

              {/* Column Sort: Contact Info */}
              <th className="p-4 cursor-pointer hover:bg-gray-100" onClick={() => toggleSort("email")}>
                <div className="flex items-center gap-1.5">
                  <span>Contact Info</span>
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </div>
              </th>

              {/* Column Sort: Status */}
              <th className="p-4 cursor-pointer hover:bg-gray-100" onClick={() => toggleSort("status")}>
                <div className="flex items-center gap-1.5">
                  <span>Status Badge</span>
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </div>
              </th>

              {/* Dynamic Tags list column */}
              <th className="p-4">Lead Tags</th>

              {/* Assigned Rep column */}
              <th className="p-4">Assigned Professional</th>

              {/* Column Sort: Date */}
              <th className="p-4 cursor-pointer hover:bg-gray-100 w-32" onClick={() => toggleSort("createdAt")}>
                <div className="flex items-center gap-1.5">
                  <span>Created At</span>
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </div>
              </th>

              {/* Action Buttons header */}
              <th className="p-4 text-right w-24">Actions</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-gray-100 text-sm">
            {paginatedLeads.length === 0 ? (
              <tr>
                <td colSpan={9} className="p-12 text-center text-gray-400 font-medium">
                  No registered CRM leads match selected search queries or filters.
                </td>
              </tr>
            ) : (
              paginatedLeads.map(l => {
                const isChecked = selectedIds.includes(l.id);
                // Lookup assignee
                const matchedRep = l.assignedUserId ? assignees.find(a => a.id === l.assignedUserId) : null;

                return (
                  <tr 
                    key={l.id} 
                    className={`hover:bg-gray-50/40 transition-colors ${isChecked ? "bg-indigo-50/10" : ""}`}
                  >
                    {/* Row Select Box */}
                    <td className="p-4 text-center">
                      <input 
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelectOne(l.id)}
                        className="rounded border-gray-300 text-indigo-600 focus:ring-0 outline-none h-4 w-4 cursor-pointer"
                      />
                    </td>

                    {/* Name column */}
                    <td className="p-4">
                      <div className="leading-tight text-left">
                        <p className="font-semibold text-gray-800 hover:text-indigo-600 cursor-pointer" onClick={() => onSelectLead(l.id)}>{l.fullName}</p>
                        <p className="text-[10px] text-gray-400 font-mono mt-0.5">{l.id}</p>
                      </div>
                    </td>

                    {/* Company and title */}
                    <td className="p-4">
                      {l.company ? (
                        <div className="text-left leading-tight">
                          <p className="font-medium text-gray-700">{l.company}</p>
                          {l.jobTitle && <p className="text-xs text-gray-400 font-sans">{l.jobTitle}</p>}
                        </div>
                      ) : (
                        <span className="text-gray-300 text-xs">—</span>
                      )}
                    </td>

                    {/* Contact particulars */}
                    <td className="p-4">
                      <div className="text-left leading-tight">
                        <p className="text-xs text-indigo-650 hover:underline cursor-pointer font-medium">{l.email}</p>
                        {l.phone && <p className="text-[11px] text-gray-400 font-mono mt-0.5">{l.phone}</p>}
                      </div>
                    </td>

                    {/* Status Badge */}
                    <td className="p-4">
                      <span className={`inline-flex items-center px-2.5 py-0.5 text-xs rounded-full border font-medium uppercase shrink-0 ${getStatusBadge(l.status as LeadStatus)}`}>
                        {l.status}
                      </span>
                    </td>

                    {/* Tags column */}
                    <td className="p-4">
                      <div className="flex flex-wrap gap-1 max-w-[200px]">
                        {l.tags && l.tags.length > 0 ? (
                          l.tags.map(t => (
                            <span 
                              key={t}
                              className="px-2 py-0.5 text-[10px] bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-200 rounded-md font-sans transition-colors"
                            >
                              {t}
                            </span>
                          ))
                        ) : (
                          <span className="text-gray-300 text-xs">—</span>
                        )}
                      </div>
                    </td>

                    {/* Assigned user dropdown */}
                    <td className="p-4">
                      {matchedRep ? (
                        <div className="flex items-center gap-2 text-xs">
                          <div className="p-1 bg-gray-100 text-gray-600 rounded-full shrink-0">
                            <User className="w-3 h-3" />
                          </div>
                          <div className="text-left leading-tight">
                            <p className="font-semibold text-gray-700">{matchedRep.name || matchedRep.email}</p>
                            <p className="text-[10px] text-gray-400 font-mono font-bold capitalize">{matchedRep.role}</p>
                          </div>
                        </div>
                      ) : (
                        <span className="text-gray-400 text-xs flex items-center gap-1.5 font-medium">
                          <Circle className="w-2.5 h-2.5 text-amber-500 fill-amber-500" />
                          <span>Unassigned</span>
                        </span>
                      )}
                    </td>

                    {/* Added Date Mono format */}
                    <td className="p-4 font-mono text-xs text-gray-500">
                      {new Date(l.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                    </td>

                    {/* Actions tools */}
                    <td className="p-4 text-right">
                      <div className="flex justify-end gap-2 shrink-0">
                        <button 
                          onClick={() => onSelectLead(l.id)} 
                          className="p-1.5 rounded hover:bg-indigo-50 text-gray-400 hover:text-indigo-600 cursor-pointer"
                          title="View entire dossier dossier"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button 
                          onClick={() => onEditLead(l)} 
                          className="p-1.5 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-650 cursor-pointer"
                          title="Edit particulars"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button 
                          onClick={() => onDeleteLead(l.id)} 
                          className="p-1.5 rounded hover:bg-rose-50 text-gray-400 hover:text-rose-600 cursor-pointer"
                          title="Purge dossier"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Bulk actions sliding footer bar (triggers when items are checked) */}
      {selectedIds.length > 0 && (
        <div className="bg-slate-900 text-gray-100 p-4 border-t border-slate-800 flex flex-col md:flex-row items-center justify-between gap-4 select-none animate-in fade-in slide-in-from-bottom-2 duration-150">
          <div className="flex items-center gap-3">
            <span className="p-1.5 bg-indigo-500 text-white rounded font-mono text-xs font-black">{selectedIds.length}</span>
            <p className="text-xs font-semibold">Bulk action targets checked</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Status batch dropdown */}
            <select 
              value={bulkStatus}
              onChange={(e) => handleBulkStatusChange(e.target.value)}
              className="bg-slate-800 text-gray-100 text-xs p-1.5 rounded border border-slate-700 outline-none hover:bg-slate-750 cursor-pointer"
            >
              <option value="">Update Status...</option>
              <option value={LeadStatus.NEW}>New</option>
              <option value={LeadStatus.ASSIGNED}>Assigned</option>
              <option value={LeadStatus.CONTACTED}>Contacted</option>
              <option value={LeadStatus.QUALIFIED}>Qualified</option>
              <option value={LeadStatus.PROPOSAL_SENT}>Proposal Sent</option>
              <option value={LeadStatus.NEGOTIATION}>Negotiation</option>
              <option value={LeadStatus.CONVERTED}>Converted</option>
              <option value={LeadStatus.LOST}>Lost</option>
              <option value="archived">Archived</option>
            </select>

            {/* Rep assignee batch dropdown */}
            <select
              value={bulkAssignee}
              onChange={(e) => handleBulkAssignChange(e.target.value)}
              className="bg-slate-800 text-gray-100 text-xs p-1.5 rounded border border-slate-700 outline-none hover:bg-slate-750 cursor-pointer"
            >
              <option value="">Reassign Owner...</option>
              <option value="clear">Unassigned</option>
              {assignees.map(a => (
                <option key={a.id} value={a.id}>{a.name || a.email}</option>
              ))}
            </select>

            {/* Delete button option */}
            {showBulkConfirmDelete ? (
              <div className="flex items-center gap-2 border border-rose-500/55 p-1 bg-rose-550/10 rounded">
                <span className="text-[11px] text-rose-350 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  Really purge?
                </span>
                <button 
                  onClick={handleBulkDeleteSubmit} 
                  className="bg-rose-600 text-white text-xs p-1 px-2.5 rounded font-black cursor-pointer hover:bg-rose-700 hover:text-white"
                >
                  Yes
                </button>
                <button 
                  onClick={() => setShowBulkConfirmDelete(false)} 
                  className="bg-transparent text-gray-400 text-xs p-1 cursor-pointer hover:text-gray-200"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button 
                onClick={() => setShowBulkConfirmDelete(true)}
                className="bg-rose-600 hover:bg-rose-700 font-bold hover:text-white text-white text-xs p-1.5 px-3 rounded cursor-pointer transition-colors flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Bulk Delete</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Pagination control panel */}
      <div className="p-4 bg-gray-50 border-t border-gray-150 flex flex-col sm:flex-row items-center justify-between gap-4 font-sans select-none text-xs text-gray-500">
        <div className="flex items-center gap-2">
          <span>Displaying</span>
          <select 
            value={pageSize}
            onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}
            className="p-1 px-2 border border-gray-200 bg-white rounded text-gray-700 shadow-sm outline-none focus:border-indigo-500"
          >
            <option value={10}>10 records</option>
            <option value={25}>25 records</option>
            <option value={50}>50 records</option>
            <option value={100}>100 records</option>
          </select>
          <span>of <span className="font-black text-gray-800">{sortedLeads.length}</span> CRM results</span>
        </div>

        <div className="flex items-center gap-3">
          <button 
            onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
            disabled={currentPage === 1}
            className="p-1.5 border border-gray-200 rounded-lg hover:bg-white text-gray-600 bg-gray-50 cursor-pointer disabled:opacity-40 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span>Page <span className="font-extrabold text-gray-800">{currentPage}</span> of {totalPages}</span>
          <button 
            onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
            disabled={currentPage === totalPages}
            className="p-1.5 border border-gray-200 rounded-lg hover:bg-white text-gray-600 bg-gray-50 cursor-pointer disabled:opacity-40 transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
