import React, { useState } from "react";
import { AlertTriangle, HelpCircle, Columns, ChevronRight, UserPlus, Merge, CheckSquare } from "lucide-react";
import { Lead } from "../types.js";

interface LeadDuplicateWizProps {
  incomingLeadData: any;
  duplicates: Lead[];
  onMerge: (survivorId: string, victimId: string) => Promise<void>;
  onForceSave: () => Promise<void>;
  onCancel: () => void;
}

export const LeadDuplicateWiz: React.FC<LeadDuplicateWizProps> = ({
  incomingLeadData,
  duplicates,
  onMerge,
  onForceSave,
  onCancel
}) => {
  const [survivorId, setSurvivorId] = useState<string>(duplicates[0]?.id || "");
  const [submitting, setSubmitting] = useState(false);

  // Survivor select tracker
  const matchedSurvivor = duplicates.find(d => d.id === survivorId);

  const handleSubmitMerge = async () => {
    if (!matchedSurvivor) return;
    setSubmitting(true);
    try {
      // Find the victim ID (the duplicate that is being absorbed)
      const victim = duplicates.find(d => d.id !== survivorId) || duplicates[0];
      await onMerge(survivorId, victim.id);
    } catch {
      alert("Merging error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitForce = async () => {
    setSubmitting(true);
    try {
      await onForceSave();
    } catch {
      alert("Force save error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white p-6 rounded-xl border border-rose-200 shadow-lg text-left max-w-2xl mx-auto flex flex-col gap-5 select-none animate-in zoom-in-95 duration-150" id="duplicate_wizard_container">
      {/* Alert Header */}
      <div className="p-4 bg-rose-50 border border-rose-150 rounded-lg text-rose-800 flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
        <div className="leading-tight text-xs font-sans">
          <p className="font-extrabold text-sm mb-1">Duplicate Leads Detected!</p>
          <p>
            An existing CRM profile shares either the matching unique **Email**, **Phone**, **LinkedIn account URL**, or same **Corporation & Name combination** as your submission.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        
        {/* Left Side: Incoming submitted particulars */}
        <div className="p-4 rounded-xl border border-gray-150 bg-gray-50/50 text-xs text-gray-700 flex flex-col gap-2">
          <label className="text-[10px] font-mono font-bold text-gray-400 uppercase leading-none">Incoming Submission</label>
          <h4 className="font-bold text-sm text-gray-900 mt-1">{incomingLeadData.firstName} {incomingLeadData.lastName}</h4>
          <p className="truncate"><span className="font-medium text-gray-400">Email:</span> {incomingLeadData.email}</p>
          <p><span className="font-medium text-gray-400">Company:</span> {incomingLeadData.company || "—"}</p>
          <p><span className="font-medium text-gray-400">Phone:</span> {incomingLeadData.phone || "—"}</p>
        </div>

        {/* Right Side: Matched profile dropdown list picker */}
        <div className="p-4 rounded-xl border border-gray-150 bg-white text-xs text-gray-700 flex flex-col gap-2 shadow-sm">
          <label className="text-[10px] font-mono font-bold text-gray-400 uppercase leading-none">Existing Conflicting Dossier</label>
          
          <select
            value={survivorId}
            onChange={(e) => setSurvivorId(e.target.value)}
            className="w-full bg-white p-2 rounded border border-gray-200 text-xs font-semibold outline-none focus:border-indigo-500 mt-1 cursor-pointer text-gray-800"
          >
            {duplicates.map(d => (
              <option key={d.id} value={d.id}>{d.fullName} ({d.id})</option>
            ))}
          </select>

          {matchedSurvivor && (
            <div className="flex flex-col gap-1 mt-1 leading-normal">
              <p className="truncate"><span className="text-gray-400 font-medium">Contact:</span> {matchedSurvivor.email}</p>
              <p className="font-sans text-[11px] font-mono bg-indigo-50 border border-indigo-100 p-1 rounded text-indigo-750 flex items-center justify-between">
                <span>Phase Status:</span>
                <span className="uppercase text-[9px] font-black">{matchedSurvivor.status}</span>
              </p>
            </div>
          )}
        </div>

      </div>

      {/* Dynamic Selector controls for recovery routes */}
      <div className="flex flex-col gap-3 pt-4 border-t border-gray-100">
        
        {/* Scenario 1: ABSORB MERGE */}
        <div className="flex items-center justify-between p-3 bg-indigo-50/50 border border-indigo-150 rounded-xl">
          <div className="text-left text-xs text-gray-700 leading-tight">
            <h5 className="font-black text-gray-900 flex items-center gap-1">
              <Merge className="w-4 h-4 text-indigo-500 shrink-0" />
              <span>Recommended: Merge records profiles</span>
            </h5>
            <p className="text-[11px] text-gray-400 mt-1">
              Select existing dossier survivor above. Incoming fields will merge cleanly, avoiding junk lists.
            </p>
          </div>
          <button 
            type="button"
            disabled={submitting}
            onClick={handleSubmitMerge}
            className="shrink-0 p-2 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-black shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-40 leading-none"
          >
            <span>Merge profiles</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Scenario 2: FORCES SAVE DUPLICATES */}
        <div className="flex items-center justify-between p-3 bg-gray-50 border border-gray-200 rounded-xl">
          <div className="text-left text-xs text-gray-650 leading-tight">
            <h5 className="font-bold text-gray-800 flex items-center gap-1">
              <UserPlus className="w-4 h-4 text-gray-400 shrink-0" />
              <span>Ignore Warnings: Add as new duplicate</span>
            </h5>
            <p className="text-[11px] text-gray-400 mt-1">
              Persist incoming submission as an entirely distinct client record.
            </p>
          </div>
          <button 
            type="button"
            disabled={submitting}
            onClick={handleSubmitForce}
            className="shrink-0 p-2 px-4 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 font-bold rounded-lg text-xs flex items-center gap-1 cursor-pointer disabled:opacity-40 leading-none"
          >
            <span>Force Insert</span>
          </button>
        </div>

      </div>

      {/* Go Back button */}
      <div className="flex justify-end pt-2">
        <button 
          onClick={onCancel}
          disabled={submitting}
          className="p-2 px-4 rounded border border-gray-200 text-xs hover:bg-gray-50 cursor-pointer disabled:opacity-40 leading-none text-gray-500 font-bold"
        >
          Cancel & Edit Details
        </button>
      </div>

    </div>
  );
};
