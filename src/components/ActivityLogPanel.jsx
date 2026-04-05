import React, { useState, useEffect, useCallback } from 'react';
import {
    Activity as ActivityIcon, RefreshCw, Database, Clock, Zap,
    Filter, Download, X, Globe, Shield, AlertTriangle, Info, ExternalLink
} from 'lucide-react';

import { logAdminActivity, API_URL } from '../utils/logger';
const EXPLORER_URL = "https://amoy.polygonscan.com/tx/";

// Severity badge config
const SEVERITY_CONFIG = {
    INFO:     { color: 'blue',   bg: 'bg-blue-500/10',   text: 'text-blue-400',   border: 'border-blue-500/20',  icon: Info },
    WARNING:  { color: 'yellow', bg: 'bg-yellow-500/10',  text: 'text-yellow-400', border: 'border-yellow-500/20', icon: AlertTriangle },
    CRITICAL: { color: 'red',    bg: 'bg-red-500/10',     text: 'text-red-400',    border: 'border-red-500/20',   icon: Shield },
};

// --- HELPER: PII Decryption Marker ---
const isEncrypted = (val) => {
    if (!val) return false;
    if (typeof val === 'object') return true;
    if (typeof val === 'string' && (val.startsWith('{') || val.includes('"iv"'))) return true;
    return false;
};

const formatName = (val) => {
    if (!val) return "";
    if (isEncrypted(val)) return "[Encrypted]";
    return val;
};

const ActivityLogPanel = ({ signer, addresses, setStatus, isProcessing, setIsProcessing, adminKey }) => {
    const [events, setEvents] = useState([]);
    const [pageInfo, setPageInfo] = useState({
        page: 1,
        limit: 50,
        total: 0,
        totalPages: 1,
    });

    // Filter state
    const [filters, setFilters] = useState({
        severity: 'ALL',
        action: '',
        admin: '',
        from: '',
        to: '',
    });
    const [showFilters, setShowFilters] = useState(false);

    const buildQueryString = useCallback((extraParams = {}) => {
        const params = new URLSearchParams();
        if (filters.severity && filters.severity !== 'ALL') params.set('severity', filters.severity);
        if (filters.action)   params.set('action', filters.action);
        if (filters.admin)    params.set('admin', filters.admin);
        if (filters.from)     params.set('from', filters.from);
        if (filters.to)       params.set('to', filters.to);
        Object.entries(extraParams).forEach(([k, v]) => params.set(k, v));
        return params.toString();
    }, [filters]);

    const fetchEvents = useCallback(async (pageOverride = 1) => {
        try {
            setIsProcessing(true);
            const qs = buildQueryString({
                page: String(pageOverride),
                limit: String(pageInfo.limit),
            });
            const headers = adminKey ? { 'x-admin-key': adminKey } : {};
            const res = await fetch(`${API_URL}/activity-logs${qs ? '?' + qs : ''}`, { headers });
            const data = await res.json();
            if (Array.isArray(data)) {
                setEvents(data);
                setPageInfo((prev) => ({
                    ...prev,
                    page: pageOverride,
                    total: data.length,
                    totalPages: 1,
                }));
                return;
            }

            setEvents(Array.isArray(data.data) ? data.data : []);
            setPageInfo((prev) => ({
                ...prev,
                page: data.page || pageOverride,
                limit: data.limit || prev.limit,
                total: data.total || 0,
                totalPages: data.totalPages || 1,
            }));
        } catch (e) {
            console.error("Failed to fetch activity logs:", e);
        } finally {
            setIsProcessing(false);
        }
    }, [buildQueryString, pageInfo.limit, adminKey]); // BE-05 FIX: Must include adminKey in dependencies

    useEffect(() => {
        if (adminKey) {
            fetchEvents(1);
        }
    }, [fetchEvents, adminKey]); // BE-05 FIX: Re-fetch if adminKey arrives late

    const applyFilters = () => fetchEvents(1);

    const clearFilters = () => {
        setFilters({ severity: 'ALL', action: '', admin: '', from: '', to: '' });
        setTimeout(() => fetchEvents(1), 50);
    };

    // --- EXPORT ---
    const exportCSV = async () => {
        try {
            const qs = buildQueryString({ format: 'csv' });
            const headers = adminKey ? { 'x-admin-key': adminKey } : {};
            const res = await fetch(`${API_URL}/activity-logs?${qs}`, { headers });
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `eit_activity_log_${Date.now()}.csv`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);

            if (signer) {
                const admin = await signer.getAddress();
                await logAdminActivity(admin, "EXPORT_DATA", "User exported Activity Logs as CSV", "INFO", null, null, null, adminKey);
            }
        } catch (e) {
            console.error("CSV export failed:", e);
        }
    };

    const exportJSON = async () => {
        try {
            const qs = buildQueryString({ format: 'json' });
            const headers = adminKey ? { 'x-admin-key': adminKey } : {};
            const res = await fetch(`${API_URL}/activity-logs?${qs}`, { headers });
            const data = await res.json();
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `eit_activity_log_${Date.now()}.json`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);

            if (signer) {
                const admin = await signer.getAddress();
                await logAdminActivity(admin, "EXPORT_DATA", "User exported Activity Logs as JSON", "INFO", null, null, null, adminKey);
            }
        } catch (e) {
            console.error("JSON export failed:", e);
        }
    };

    const formatDate = (dateString) => {
        const date = new Date(dateString);
        return {
            date: date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
            time: date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
        };
    };

    const SeverityBadge = ({ severity }) => {
        const config = SEVERITY_CONFIG[severity] || SEVERITY_CONFIG.INFO;
        const IconComp = config.icon;
        return (
            <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider ${config.bg} ${config.text} ${config.border} border shadow-sm`}>
                <IconComp size={12} className={severity === 'CRITICAL' ? 'animate-pulse' : ''} />
                {severity}
            </span>
        );
    };

    const activeFilterCount = [
        filters.severity !== 'ALL' ? 1 : 0,
        filters.action ? 1 : 0,
        filters.admin ? 1 : 0,
        filters.from ? 1 : 0,
        filters.to ? 1 : 0,
    ].reduce((a, b) => a + b, 0);

    return (
        <div className="space-y-6 animate-fade-in relative z-10 pb-10">

            {/* HEADER */}
            <div className="glass-panel p-6 border-l-4 border-l-slate-400 shadow-lg mb-4">
                <div className="flex justify-between items-start mb-2">
                    <div className="text-gray-400 text-[10px] font-bold uppercase tracking-widest opacity-70">System Audit Trail</div>
                    <ActivityIcon className="text-slate-400 opacity-40 hover:opacity-100 transition" size={24} />
                </div>
                <div className="text-3xl font-display font-bold text-white flex items-center gap-3">
                    <div className="w-3 h-3 rounded-full bg-slate-400 animate-pulse shadow-[0_0_15px_rgba(148,163,184,0.6)]"></div>
                    Admin Activity Log
                </div>
                <div className="text-[11px] text-gray-400 mt-2 font-sans max-w-2xl leading-relaxed">
                    A permanent, cryptographic record of all administrative actions. Severity-mapped actions, IP-authenticated logins, and blockchain-verified transactions ensure full regulatory transparency.
                </div>
            </div>

            {/* CONTROLS BAR */}
            <div className="glass-panel p-4 border border-white/5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => setShowFilters(!showFilters)}
                        className={`group flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all duration-300 border ${showFilters
                            ? 'bg-accent-blue/20 text-accent-blue border-accent-blue/50 shadow-[0_0_15px_rgba(59,130,246,0.2)]'
                            : 'bg-white/5 text-gray-400 border-white/10 hover:bg-white/10 hover:text-white'
                        }`}
                    >
                        <Filter size={16} className={showFilters ? 'rotate-180 transition' : 'transition'} />
                        Filters
                        {activeFilterCount > 0 && (
                            <span className="bg-accent-blue text-white text-[10px] px-2 py-0.5 rounded-full ml-1 ring-2 ring-black/50">{activeFilterCount}</span>
                        )}
                    </button>

                    <button
                        onClick={() => fetchEvents(pageInfo.page)}
                        disabled={isProcessing}
                        className="flex items-center gap-2 bg-white/5 text-gray-400 border border-white/10 hover:bg-white/10 hover:text-white px-5 py-2.5 rounded-xl font-bold text-sm transition-all"
                    >
                        <RefreshCw size={16} className={isProcessing ? "animate-spin" : ""} />
                        {isProcessing ? "Syncing..." : "Refresh"}
                    </button>
                </div>

                <div className="flex items-center gap-3">
                    <button
                        onClick={exportCSV}
                        className="flex items-center gap-2 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20 px-4 py-2 rounded-xl font-bold text-[11px] transition shadow-sm hover:shadow-emerald-500/10"
                    >
                        <Download size={14} /> EXPORT CSV
                    </button>
                    <button
                        onClick={exportJSON}
                        className="flex items-center gap-2 bg-accent-blue/10 text-accent-blue border border-accent-blue/20 hover:bg-accent-blue/20 px-4 py-2 rounded-xl font-bold text-[11px] transition shadow-sm hover:shadow-accent-blue/10"
                    >
                        <Download size={14} /> EXPORT JSON
                    </button>
                </div>
            </div>

            {/* FILTER PANEL */}
            {showFilters && (
                <div className="glass-panel p-8 border border-accent-blue/30 bg-accent-blue/5 shadow-2xl animate-slide-down">
                    <div className="flex items-center justify-between mb-8">
                        <h4 className="text-xs font-bold text-accent-blue uppercase tracking-[0.2em] flex items-center gap-3">
                            <span className="w-8 h-[1px] bg-accent-blue/30"></span>
                            <Filter size={14} /> FILTER AUDIT TRAIL
                        </h4>
                        <button onClick={clearFilters} className="text-xs text-gray-500 hover:text-white transition-all flex items-center gap-2 group">
                            <X size={14} className="group-hover:rotate-90 transition" /> Clear All Filters
                        </button>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                        {/* Row 1 */}
                        <div className="space-y-2">
                            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest ml-1">Severity Level</label>
                            <div className="relative">
                                <select
                                    className="glass-input w-full appearance-none text-sm font-medium pr-10 py-3"
                                    value={filters.severity}
                                    onChange={(e) => setFilters({ ...filters, severity: e.target.value })}
                                >
                                    <option value="ALL" className="bg-[#0a0a0c]">All Classification Levels</option>
                                    <option value="INFO" className="bg-[#0a0a0c]">🔵 INFO (Routine)</option>
                                    <option value="WARNING" className="bg-[#0a0a0c]">🟡 WARNING (Sensitive)</option>
                                    <option value="CRITICAL" className="bg-[#0a0a0c]">🔴 CRITICAL (High Risk)</option>
                                </select>
                                <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none opacity-50">
                                    <Filter size={12} />
                                </div>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest ml-1">Action Registry Keywords</label>
                            <input
                                className="glass-input w-full text-sm font-mono py-3"
                                placeholder="e.g. PAUSE, BURN, WHITELIST"
                                value={filters.action}
                                onChange={(e) => setFilters({ ...filters, action: e.target.value })}
                            />
                        </div>

                        <div className="space-y-2">
                            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest ml-1">Administrator Wallet</label>
                            <input
                                className="glass-input w-full text-sm font-mono py-3"
                                placeholder="0x..."
                                value={filters.admin}
                                onChange={(e) => setFilters({ ...filters, admin: e.target.value })}
                            />
                        </div>

                        {/* Row 2 */}
                        <div className="space-y-2 lg:col-span-1 md:col-span-2">
                            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest ml-1">Temporal Range (Start)</label>
                            <input
                                type="datetime-local"
                                className="glass-input w-full text-sm py-3"
                                value={filters.from}
                                onChange={(e) => setFilters({ ...filters, from: e.target.value })}
                            />
                        </div>

                        <div className="space-y-2 lg:col-span-1 md:col-span-2">
                            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest ml-1">Temporal Range (End)</label>
                            <input
                                type="datetime-local"
                                className="glass-input w-full text-sm py-3"
                                value={filters.to}
                                onChange={(e) => setFilters({ ...filters, to: e.target.value })}
                            />
                        </div>

                        <div className="flex items-end lg:col-span-1 md:col-span-2 mt-2">
                            <button
                                onClick={applyFilters}
                                className="w-full bg-accent-blue/20 text-accent-blue border border-accent-blue/40 hover:bg-accent-blue hover:text-black py-3.5 rounded-xl font-bold text-sm transition-all duration-300 shadow-xl shadow-accent-blue/10 active:scale-[0.98]"
                            >
                                Execute Search
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* DATA TABLE */}
            <div className="glass-panel p-0 border border-white/5 overflow-hidden shadow-2xl flex flex-col min-h-[500px]">
                <div className="p-6 border-b border-white/5 bg-white/[0.02] flex justify-between items-center gap-6">
                    <div className="flex items-center gap-6 min-w-0">
                        <h3 className="font-bold font-display text-xl text-white flex items-center gap-3 min-w-0">
                            <div className="p-2 bg-accent-violet/10 rounded-lg">
                                <Database size={20} className="text-accent-violet" />
                            </div>
                            <span className="truncate">Administrative Registry</span>
                            <span className="text-[11px] bg-white/5 text-gray-500 font-mono px-2 py-0.5 rounded-full border border-white/5 font-normal whitespace-nowrap">
                                Total matched: {pageInfo.total}
                            </span>
                        </h3>
                        <div className="flex items-center gap-6 shrink-0">
                            <div className="flex items-center gap-4">
                                <div className="flex items-center gap-2">
                                    <div className="w-1.5 h-1.5 rounded-full bg-blue-500"></div>
                                    <span className="text-[10px] font-bold text-gray-500 uppercase tracking-tighter">Info</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <div className="w-1.5 h-1.5 rounded-full bg-yellow-500"></div>
                                    <span className="text-[10px] font-bold text-gray-500 uppercase tracking-tighter">Warning</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <div className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse"></div>
                                    <span className="text-[10px] font-bold text-gray-500 uppercase tracking-tighter">Critical</span>
                                </div>
                            </div>
                            <div className="text-[10px] text-gray-600 font-mono whitespace-nowrap">
                                System Terminal v2.4.0 — Secured by EIT Protocol
                            </div>
                        </div>
                    </div>
                    <div className="text-[10px] text-gray-600 font-mono shrink-0">
                        Page {pageInfo.page} / {pageInfo.totalPages}
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                        <thead className="bg-[#0a0a0c] text-gray-500 uppercase text-[10px] font-bold tracking-widest border-b border-white/5">
                            <tr>
                                <th className="p-6">Registry Timestamp</th>
                                <th className="p-6">Classification</th>
                                <th className="p-6">Origin Detail</th>
                                <th className="p-6">Transaction Proof</th>
                                <th className="p-6 text-right">Activity Context</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                            {events.map((ev) => {
                                const sevConfig = SEVERITY_CONFIG[ev.severity] || SEVERITY_CONFIG.INFO;
                                return (
                                    <tr key={ev.id} className={`group hover:bg-white/[0.03] transition-colors duration-200 ${ev.severity === 'CRITICAL' ? 'bg-red-500/[0.02]' : ''}`}>
                                        <td className="p-6 whitespace-nowrap">
                                            <div className="flex items-center gap-4">
                                                <div className={`${sevConfig.bg} p-2.5 rounded-xl ${sevConfig.text} border ${sevConfig.border} group-hover:scale-110 transition duration-300`}>
                                                    <Zap size={16} />
                                                </div>
                                                <div className="flex flex-col">
                                                    <span className="text-gray-200 font-mono text-xs">{formatDate(ev.timestamp).time}</span>
                                                    <span className="text-[10px] text-gray-500 font-medium uppercase tracking-tighter">{formatDate(ev.timestamp).date}</span>
                                                </div>
                                            </div>
                                        </td>
                                        
                                        <td className="p-6">
                                            <SeverityBadge severity={ev.severity || 'INFO'} />
                                        </td>
                                        
                                        <td className="p-6">
                                            <div className="flex flex-col gap-1.5">
                                                <div className="flex items-center gap-2">
                                                    <div className="w-1.5 h-1.5 rounded-full bg-accent-blue/60"></div>
                                                    <span className="font-mono text-gray-300 font-bold">{ev.admin.substring(0, 6)}...{ev.admin.slice(-4)}</span>
                                                </div>
                                                {ev.ipAddress ? (
                                                    <div className="flex flex-col bg-white/[0.03] p-2 rounded-lg border border-white/5">
                                                        <span className="text-[10px] text-accent-blue font-mono flex items-center gap-1.5 font-bold">
                                                            <Globe size={10} /> {ev.ipAddress}
                                                        </span>
                                                        {ev.location && (
                                                            <span className="text-[9px] text-gray-500 font-medium">{ev.location}</span>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span className="text-gray-600 text-[10px] italic">No endpoint data</span>
                                                )}
                                            </div>
                                        </td>
                                        
                                        <td className="p-6">
                                            <div className="flex flex-col gap-1.5">
                                                <span className="text-accent-pink font-bold text-[11px] bg-accent-pink/10 px-3 py-1 rounded-md border border-accent-pink/20 inline-block w-fit tracking-tighter uppercase">
                                                    {ev.action}
                                                </span>
                                                {ev.txHash ? (
                                                    <a 
                                                        href={`${EXPLORER_URL}${ev.txHash}`}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="flex items-center gap-1.5 text-accent-blue hover:text-white transition-all text-[10px] font-mono group/tx"
                                                    >
                                                        <span className="underline opacity-60 group-hover/tx:opacity-100">Tx: {ev.txHash.substring(0, 10)}...</span>
                                                        <ExternalLink size={10} className="group-hover/tx:translate-x-0.5 group-hover/tx:-translate-y-0.5 transition duration-200" />
                                                    </a>
                                                ) : (
                                                    <span className="text-gray-700 text-[10px] italic">Internal Registry</span>
                                                )}
                                            </div>
                                        </td>
                                        
                                        <td className="p-6 text-right max-w-[300px]">
                                            <div className="bg-black/20 p-3 rounded-xl border border-white/[0.03] inline-block text-left">
                                                <p className="text-[11px] text-gray-400 font-sans leading-relaxed">
                                                    {formatName(ev.details) || "Administrative system call without extended context."}
                                                </p>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                            {events.length === 0 && !isProcessing && (
                                <tr>
                                    <td colSpan="5" className="text-center text-gray-600 py-24 font-sans bg-black/5">
                                        <div className="flex flex-col items-center gap-3 opacity-50">
                                            <Database size={40} className="text-gray-800" />
                                            <p className="font-medium">No registry entries found matching current parameters.</p>
                                        </div>
                                    </td>
                                </tr>
                            )}
                            {isProcessing && events.length === 0 && (
                                <tr>
                                    <td colSpan="5" className="text-center text-slate-400 py-24 font-sans">
                                        <div className="flex flex-col justify-center items-center gap-4">
                                            <div className="relative">
                                                <RefreshCw className="animate-spin text-accent-blue" size={32} />
                                                <div className="absolute inset-0 bg-accent-blue/20 blur-xl rounded-full"></div>
                                            </div>
                                            <span className="text-xs font-bold tracking-widest uppercase opacity-60">Synchronizing Repository...</span>
                                        </div>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
                
                {/* FOOTER */}
                <div className="p-6 bg-white/[0.01] border-t border-white/5 flex items-center justify-end">
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => fetchEvents(pageInfo.page - 1)}
                            disabled={isProcessing || pageInfo.page <= 1}
                            className="px-3 py-2 rounded-lg border border-white/10 text-[10px] font-bold uppercase tracking-widest text-gray-400 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-white/5 hover:text-white transition"
                        >
                            Prev
                        </button>
                        <button
                            onClick={() => fetchEvents(pageInfo.page + 1)}
                            disabled={isProcessing || pageInfo.page >= pageInfo.totalPages}
                            className="px-3 py-2 rounded-lg border border-white/10 text-[10px] font-bold uppercase tracking-widest text-gray-400 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-white/5 hover:text-white transition"
                        >
                            Next
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ActivityLogPanel;
