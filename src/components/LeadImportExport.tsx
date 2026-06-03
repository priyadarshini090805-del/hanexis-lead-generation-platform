import React, { useState, useEffect } from "react";
import { 
  Upload, FileSpreadsheet, Download, RefreshCw, CheckCircle, AlertTriangle, 
  Trash2, ArrowLeft, ArrowUpRight, HelpCircle, Columns, Play, ListOrdered
} from "lucide-react";
import * as XLSX from "xlsx";

interface LeadImportExportProps {
  token: string;
  onDone: () => void;
  onClose: () => void;
  leads: any[];
  assignees: { id: string; name: string | null; email: string }[];
}

export const LeadImportExport: React.FC<LeadImportExportProps> = ({
  token,
  onDone,
  onClose,
  leads,
  assignees
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState("");
  const [parsing, setParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  
  // Sheet Data state
  const [fileColumns, setFileColumns] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<any[][]>([]);
  
  // Schema Mappings
  const [mappings, setMappings] = useState<Record<string, string>>({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    company: "",
    jobTitle: "",
    website: "",
    industry: "",
    country: "",
    city: "",
    source: "",
    tags: ""
  });

  const schemaMeta = [
    { field: "firstName", label: "First Name", required: true },
    { field: "lastName", label: "Last Name", required: false },
    { field: "email", label: "Email Address", required: true },
    { field: "phone", label: "Phone Number", required: false },
    { field: "company", label: "Company", required: false },
    { field: "jobTitle", label: "Job Title", required: false },
    { field: "website", label: "Website", required: false },
    { field: "industry", label: "Industry", required: false },
    { field: "country", label: "Country", required: false },
    { field: "city", label: "City", required: false },
    { field: "source", label: "Source / Reference CodeID", required: false },
    { field: "tags", label: "Metadata Tags (comma separated)", required: false }
  ];

  // Ingestion results
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [importSummary, setImportSummary] = useState<{ successCount: number; failedCount: number; errorLogs: string[] } | null>(null);
  const [importHistory, setImportHistory] = useState<any[]>([]);

  const fetchHistoryList = async () => {
    try {
      const res = await fetch("/api/leads/imports/history", {
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setImportHistory(data.imports || []);
      }
    } catch {}
  };

  useEffect(() => {
    fetchHistoryList();
  }, []);

  // Handle parsing selection
  const handleFileSelection = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg("");
    setImportSummary(null);
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    setFile(selectedFile);
    setFileName(selectedFile.name);
    parseSheetColumns(selectedFile);
  };

  const parseSheetColumns = (f: File) => {
    setParsing(true);
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const dataStr = evt.target?.result;
        const workbook = XLSX.read(dataStr, { type: "binary" });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        
        // Parse raw rows as arrays
        const json: any[][] = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
        if (json.length === 0) {
          throw new Error("Target file lacks content rows.");
        }

        const headers = json[0].map(h => String(h || "").trim());
        setFileColumns(headers);
        setRawRows(json.slice(1)); // Skip first row headers
        
        // Auto map logical guesses
        const initialMap: Record<string, string> = {};
        schemaMeta.forEach(sm => {
          const matched = headers.find(h => {
            const normalizedH = h.toLowerCase().replace(/[\s\-_]/g, "");
            const normalizedSM = sm.field.toLowerCase();
            const normalizedLabel = sm.label.toLowerCase().replace(/[\s\-_]/g, "");
            return (
              normalizedH === normalizedSM ||
              normalizedH === normalizedLabel ||
              normalizedH.includes(normalizedSM) ||
              normalizedSM.includes(normalizedH)
            );
          });
          initialMap[sm.field] = matched || "";
        });
        setMappings(initialMap);

      } catch (err: any) {
        setErrorMsg(err.message || "Failed to process target spreadsheet");
      } finally {
        setParsing(false);
      }
    };
    reader.readAsBinaryString(f);
  };

  const handleFieldMappingChange = (field: string, col: string) => {
    setMappings(prev => ({ ...prev, [field]: col }));
  };

  // Perform client-side mapping into standard JSON objects
  const handleTriggerIngest = async () => {
    setErrorMsg("");
    setImportSummary(null);

    // Validate required fields
    if (!mappings.firstName) {
      setErrorMsg("Mapping requires alignment for First Name field.");
      return;
    }
    if (!mappings.email) {
      setErrorMsg("Mapping requires alignment for Email Address field.");
      return;
    }

    setIsSubmitting(true);
    try {
      // Build final rows arrays
      const mappedPayloadRows = rawRows.map(row => {
        const obj: Record<string, any> = {};
        
        schemaMeta.forEach(sm => {
          const colName = mappings[sm.field];
          if (colName) {
            const colIdx = fileColumns.indexOf(colName);
            if (colIdx !== -1) {
              let val = row[colIdx];
              // Handle conversions
              if (val === undefined || val === null) {
                obj[sm.field] = "";
              } else if (sm.field === "tags") {
                obj[sm.field] = String(val).split(",").map(t => t.trim()).filter(Boolean);
              } else {
                obj[sm.field] = String(val).trim();
              }
            } else {
              obj[sm.field] = "";
            }
          } else {
            obj[sm.field] = "";
          }
        });

        // Default source
        if (!obj.source) {
          obj.source = "import";
        }

        return obj;
      });

      // Post final payload to /api/leads/imports/csv
      const res = await fetch("/api/leads/imports/csv", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          filename: fileName,
          rows: mappedPayloadRows
        })
      });

      if (!res.ok) {
        const errDetails = await res.json();
        throw new Error(errDetails.error || "Bulk ingestion process was rejected");
      }

      const report = await res.json();
      setImportSummary({
        successCount: report.successCount,
        failedCount: report.failedCount,
        errorLogs: report.errorLogs || []
      });

      // Clear current file
      setFile(null);
      setFileName("");
      setFileColumns([]);
      setRawRows([]);
      fetchHistoryList();
      onDone(); // Parent refresh trigger

    } catch (err: any) {
      setErrorMsg(err.message || "Failed to finalize insertion payload");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Export functions using 'xlsx' package 
  const triggerExportXLSX = (type: "xlsx" | "csv") => {
    try {
      // Transform records into simple columns
      const formatted = leads.map(l => {
        const assigned = l.assignedUserId ? (assignees.find(a => a.id === l.assignedUserId)?.email || l.assignedUserId) : "Unassigned";
        return {
          "Lead ID": l.id,
          "First Name": l.firstName,
          "Last Name": l.lastName,
          "Full Name": l.fullName,
          "Email Address": l.email,
          "Corporate Phone": l.phone || "",
          "Company": l.company || "",
          "Job Title": l.jobTitle || "",
          "Country Location": l.country || "",
          "State": l.state || "",
          "City": l.city || "",
          "Website": l.website || "",
          "Vertical Industry": l.industry || "",
          "Status Cycle": l.status,
          "Source Stream": l.source,
          "Assigned Assignee": assigned,
          "Creation Timestamp": new Date(l.createdAt).toISOString()
        };
      });

      const worksheet = XLSX.utils.json_to_sheet(formatted);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "CRM Leads Directory");
      
      if (type === "xlsx") {
        XLSX.writeFile(workbook, `CRM_leads_registry_${Date.now()}.xlsx`);
      } else {
        XLSX.writeFile(workbook, `CRM_leads_registry_${Date.now()}.csv`, { bookType: "csv" });
      }
    } catch {
      alert("Export compilation error");
    }
  };

  return (
    <div className="flex flex-col gap-6 text-left" id="lead_import_export_portal">
      {/* Return header */}
      <div className="flex items-center justify-between">
        <button 
          onClick={onClose}
          className="flex items-center gap-2 text-xs font-black text-gray-500 hover:text-indigo-600 cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Exit Importer Interface</span>
        </button>

        <h2 className="text-sm font-bold font-sans text-gray-800 uppercase tracking-widest">Import & Export Portal</h2>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Side (Uploader & Mapper) */}
        <div className="lg:col-span-8 flex flex-col gap-6">
          <div className="bg-white p-6 rounded-xl border border-gray-150 shadow-sm flex flex-col gap-5">
            <h3 className="text-sm font-bold font-sans text-gray-902">1. Select Target File</h3>

            {/* Selector wrapper */}
            <div className="border-2 border-dashed border-gray-200 hover:border-indigo-500 rounded-xl p-8 text-center transition-colors cursor-pointer relative bg-gray-50/50">
              <input 
                type="file" 
                accept=".csv,.xlsx,.xls"
                onChange={handleFileSelection}
                className="opacity-0 absolute inset-0 cursor-pointer w-full h-full"
              />
              <div className="flex flex-col items-center gap-2">
                <Upload className="w-8 h-8 text-indigo-500" />
                <p className="text-sm font-semibold text-gray-700">Choose Spreadsheet File</p>
                <p className="text-xs text-gray-400">Accepts Microsoft Excel (.xlsx, .xls) & raw CSV (.csv)</p>
                {fileName && <span className="mt-2 text-xs text-indigo-750 font-black bg-indigo-50 px-2.5 py-1 rounded border border-indigo-100">{fileName}</span>}
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 bg-rose-50 border border-rose-150 text-rose-700 rounded-lg text-xs leading-relaxed flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {importSummary && (
              <div className="p-4 bg-emerald-50 border border-emerald-150 text-emerald-800 rounded-xl flex flex-col gap-2 text-xs leading-normal font-sans">
                <div className="flex items-center gap-2 font-bold mb-1">
                  <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>Ingestion Summary Complete!</span>
                </div>
                <p>Inserted Successfully: <span className="font-extrabold text-sm text-emerald-700">{importSummary.successCount} leads</span></p>
                <p>Failed / Validation Skipped: <span className="font-extrabold text-sm text-rose-600">{importSummary.failedCount} rows</span></p>
                {importSummary.errorLogs.length > 0 && (
                  <div className="bg-white p-3 rounded border border-emerald-100 max-h-[150px] overflow-y-auto mt-2 flex flex-col gap-1 text-gray-500 font-mono text-[10px]">
                    <span className="font-sans font-bold text-gray-650 text-xs mb-1">Validation Errors logged:</span>
                    {importSummary.errorLogs.map((log, lIdx) => (
                      <span key={lIdx}>{log}</span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Mappers Rail */}
            {fileColumns.length > 0 && (
              <div className="flex flex-col gap-4 border-t border-gray-100 pt-5 text-left transition-all animate-in fade-in duration-200">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold font-sans text-gray-902 flex items-center gap-2">
                    <Columns className="w-4 h-4 text-indigo-500 shrink-0" />
                    <span>2. Schema Mapping</span>
                  </h3>
                  <span className="text-[10px] font-mono bg-amber-50 border border-amber-200 text-amber-700 font-bold px-2 py-0.5 rounded uppercase">Align Headers</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {schemaMeta.map(sm => (
                    <div key={sm.field} className="flex flex-col gap-1.5 p-3 rounded-lg border border-gray-150 bg-gray-50/50">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-gray-700 flex items-center gap-1">
                          <span>{sm.label}</span>
                          {sm.required && <span className="text-rose-500 font-extrabold">*</span>}
                        </span>
                        <span className="text-[9px] font-mono font-bold text-gray-400 uppercase shrink-0">{sm.field}</span>
                      </div>
                      
                      <select 
                        value={mappings[sm.field] || ""} 
                        onChange={(e) => handleFieldMappingChange(sm.field, e.target.value)}
                        className="w-full bg-white p-2 rounded border border-gray-200 text-xs outline-none focus:border-indigo-500 font-sans cursor-pointer text-gray-700"
                      >
                        <option value="">-- [Skip Ingestion] --</option>
                        {fileColumns.map(fc => (
                          <option key={fc} value={fc}>{fc}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>

                {/* Pre-flight Data Preview Rows */}
                {rawRows.length > 0 && (
                  <div className="flex flex-col gap-2 bg-slate-900 text-slate-100 p-4 rounded-xl border border-slate-800 font-mono text-xs shadow-inner select-none mt-2">
                    <p className="font-sans font-bold text-slate-350 flex items-center gap-1.5">
                      <ListOrdered className="w-4 h-4 shrink-0 text-indigo-400" />
                      <span>Ingestion Top 3 Preview:</span>
                    </p>
                    <div className="flex flex-col gap-2 mt-2 divide-y divide-slate-800">
                      {rawRows.slice(0, 3).map((r, rIdx) => {
                        const emailColIdx = fileColumns.indexOf(mappings.email);
                        const fnColIdx = fileColumns.indexOf(mappings.firstName);
                        return (
                          <div key={rIdx} className="pt-2 flex flex-col gap-0.5 leading-normal text-[11px]">
                            <p>Row {rIdx+1}: Name: <span className="text-white font-extrabold">{r[fnColIdx] || "—"}</span></p>
                            <p>Email: <span className="text-emerald-400 font-extrabold">{r[emailColIdx] || "—"}</span></p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Confirm Post button */}
                <button 
                  onClick={handleTriggerIngest}
                  disabled={isSubmitting || parsing}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl py-2.5 shadow-sm hover:shadow text-sm font-black flex items-center justify-center gap-2 cursor-pointer transition-all mt-4 leading-none"
                  id="submit_lead_ingestion_btn"
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                      <span>Ingesting Lead Dossiers...</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 shrink-0" />
                      <span>Import Mapped Records ({rawRows.length} rows)</span>
                    </>
                  )}
                </button>
              </div>
            )}

          </div>
        </div>

        {/* Right Side (Downloader Export & History Log) */}
        <div className="lg:col-span-4 flex flex-col gap-6">
          
          {/* Export tools */}
          <div className="bg-white p-6 rounded-xl border border-gray-150 shadow-sm flex flex-col gap-5 text-left">
            <h3 className="text-sm font-bold font-sans text-gray-802">Export Database</h3>
            <p className="text-xs text-gray-450 leading-relaxed font-sans">
              Compile and trigger a quick spreadsheet download of the current filtered results or all leads.
            </p>

            <div className="grid grid-cols-1 gap-3">
              <button 
                onClick={() => triggerExportXLSX("xlsx")}
                className="w-full p-2.5 border border-indigo-250 hover:bg-indigo-50 text-indigo-750 font-bold rounded-lg text-xs cursor-pointer flex items-center justify-center gap-2 transition-colors"
              >
                <Download className="w-4 h-4 text-indigo-500" />
                <span>Export to Microsoft Excel (.xlsx)</span>
              </button>
              <button
                onClick={() => triggerExportXLSX("csv")}
                className="w-full p-2.5 border border-gray-250 hover:bg-gray-50 text-gray-700 font-bold rounded-lg text-xs cursor-pointer flex items-center justify-center gap-2 transition-colors"
              >
                <Download className="w-4 h-4 text-gray-400" />
                <span>Export to Raw CSV (.csv)</span>
              </button>
            </div>
          </div>

          {/* Historic ingestion roster list */}
          <div className="bg-white p-6 rounded-xl border border-gray-150 shadow-sm flex flex-col gap-4 text-left">
            <h3 className="text-xs font-black font-mono text-gray-400 uppercase tracking-wider leading-none">Imports History</h3>
            
            <div className="flex flex-col gap-3 max-h-[350px] overflow-y-auto">
              {importHistory.length === 0 ? (
                <p className="text-gray-400 text-xs font-medium py-6 text-center">No previous file uploads recorded.</p>
              ) : (
                importHistory.map((h, hIdx) => (
                  <div key={h.id || hIdx} className="p-3 bg-gray-50 border border-gray-200 rounded-lg flex flex-col gap-1 text-[11px] font-sans">
                    <p className="font-extrabold text-gray-700 truncate">{h.filename}</p>
                    <div className="flex justify-between text-gray-450 text-[10px] items-center">
                      <span>{new Date(h.timestamp).toLocaleDateString()}</span>
                      <span className="font-mono text-emerald-600 font-black bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-100">+{h.successCount} rows</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

        </div>

      </div>
    </div>
  );
};
