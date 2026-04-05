import React, { useState, useEffect, useCallback } from 'react';
import { ethers } from 'ethers';
import { Users, Save, CheckSquare, Square, Send, Info, Trophy, Settings, ListPlus, Search, Filter, ChevronLeft, ChevronRight, Activity, Zap, CheckCircle2 } from 'lucide-react';
import TokenABI from '../EnsureInsuredToken.json';
import DistributorABI from '../EITDistributor.json';
import addresses from '../frontend-config.json';
import { logAdminActivity, API_URL } from '../utils/logger';
import SafeProposalModal from './SafeProposalModal';
import { createSafeProposal, isSafeControlledMode } from '../utils/safeExecution';

const ReferralPanel = ({ signer, addresses, setStatus, isProcessing, setIsProcessing, adminKey, showNotification }) => {
    const [isActive, setIsActive] = useState(false);
    const [percent, setPercent] = useState("5");
    const [rewardMode, setRewardMode] = useState("PERCENT"); // "PERCENT" | "FIXED"
    const [fixedAmount, setFixedAmount] = useState("1000");
    const [referrals, setReferrals] = useState([]);
    
    // Pagination & Filtering State
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [totalItems, setTotalItems] = useState(0);
    const [searchQuery, setSearchQuery] = useState("");
    const [statusFilter, setStatusFilter] = useState(""); // "" | "PENDING" | "PAID"
    
    // Metrics
    const [metrics, setMetrics] = useState({ total: 0, pendingEit: 0, paidEit: 0 });

    const [selectedIds, setSelectedIds] = useState([]);
    const [statusMsg, setStatusMsg] = useState("");
    const [leaderboardKeys, setLeaderboardKeys] = useState(0); // force re-render when needed
    const [safeProposalConfig, setSafeProposalConfig] = useState({
        isOpen: false,
        title: "",
        proposals: []
    });
    const safeMode = isSafeControlledMode(addresses);
    const distributorOwnerSafe = addresses.DISTRIBUTOR_OWNER || addresses.TREASURY_SAFE || "";

    useEffect(() => {
        loadData();
    }, [page, searchQuery, statusFilter]);

    // Added a separate loadMetrics function so metrics aren't filtered by the table's current view.
    useEffect(() => {
        loadMetrics();
    }, []);

    const loadMetrics = async () => {
        try {
            // We fetch without pagination/filters just to calculate the high-level metrics globally.
            // Alternatively, the backend should expose a /api/referral-metrics endpoint in production.
            // For now, let's fetch 'all' by sending a high limit.
            const res = await fetch(`${API_URL}/referral-stats?limit=10000`);
            if (res.ok) {
                const data = await res.json();
                const allRefs = data.data || [];
                let pending = 0;
                let paid = 0;
                let successCount = 0;
                let rejectedCount = 0;
                allRefs.forEach(r => {
                    const totalReward = (r.referrerReward || 0) + (r.refereeBonus || 0);
                    if (r.status === 'PENDING') {
                        pending += totalReward;
                        successCount += 1;
                    }
                    if (r.status === 'PAID') {
                        paid += totalReward;
                        successCount += 1;
                    }
                    if (r.status === 'REJECTED') {
                        rejectedCount += 1;
                    }
                });
                setMetrics({ total: successCount, rejected: rejectedCount, pendingEit: pending, paidEit: paid });
                setLeaderboardKeys(prev => prev + 1); // trigger leaderboard update if needed
            }
        } catch (e) { console.error("Load Metrics Error", e); }
    };

    const loadData = async () => {
        setIsProcessing(true);
        try {
            const headers = adminKey ? { 'x-admin-key': adminKey } : {};
            const res = await fetch(`${API_URL}/ico-status?t=${Date.now()}`, { headers });
            if (res.ok) {
                const settings = await res.json();
                setIsActive(settings.referralActive || false);
                setPercent(settings.referralPercent || "5");
                setRewardMode((settings.referralMode || "PERCENT").toString().toUpperCase().trim());
                setFixedAmount(settings.referralFixedAmount || "1000");
            }

            const queryParams = new URLSearchParams({
                page,
                limit: 10,
                search: searchQuery,
                status: statusFilter
            });

            const res2 = await fetch(`${API_URL}/referral-stats?${queryParams.toString()}`, { headers });
            if (res2.ok) {
                const json = await res2.json();
                if (json.data) {
                    setReferrals(json.data);
                    setTotalPages(json.totalPages);
                    setTotalItems(json.total);
                } else {
                    // Fallback if backend isn't updated to new format yet
                    setReferrals(json);
                    setTotalPages(1);
                    setTotalItems(json.length);
                }
            }
        } catch (e) { console.error("Load Error", e); } finally {
            setIsProcessing(false);
        }
    };

    const saveSettings = async () => {
        // Sanitize inputs
        const sanitizedPercent = percent.toString().replace(/,/g, '');
        const sanitizedFixed = fixedAmount.toString().replace(/,/g, '');

        if (rewardMode === 'PERCENT' && (isNaN(sanitizedPercent) || parseFloat(sanitizedPercent) < 0)) {
            return showNotification("⚠️ Please enter a valid percentage.", "warning");
        }
        if (rewardMode === 'FIXED' && (isNaN(sanitizedFixed) || parseFloat(sanitizedFixed) < 0)) {
            return showNotification("⚠️ Please enter a valid fixed amount.", "warning");
        }

        setStatusMsg("Saving...");
        try {
            const res = await fetch(`${API_URL}/update-referral-settings`, {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-admin-key': adminKey
                },
                body: JSON.stringify({ 
                    active: isActive, 
                    percent: sanitizedPercent,
                    mode: rewardMode,
                    fixedAmount: sanitizedFixed
                })
            });

            if (res.ok) {
                if (showNotification) showNotification("✅ Referral Settings Saved Successfully", "success");
                setStatusMsg("✅ Settings Saved");
            } else {
                throw new Error("Failed to save settings");
            }

            if (signer) {
                await logAdminActivity(
                    await signer.getAddress(),
                    "UPDATE_REFERRAL_SETTINGS",
                    `Set active: ${isActive}, mode: ${rewardMode}, val: ${rewardMode === 'PERCENT' ? sanitizedPercent + '%' : sanitizedFixed + ' EIT'}`,
                    "INFO",
                    null, null,
                    null,
                    adminKey
                );
            }
        } catch (e) {
            if (showNotification) showNotification("❌ Failed to save referral settings", "danger");
            setStatusMsg("❌ Save Failed");
        }
        
        setTimeout(() => setStatusMsg(""), 3000);
    };

    const toggleSelect = (id) => {
        if (selectedIds.includes(id)) {
            setSelectedIds(selectedIds.filter(item => item !== id));
        } else {
            setSelectedIds([...selectedIds, id]);
        }
    };

    const toggleSelectAll = () => {
        const pendingIds = referrals.filter(r => r.status === "PENDING").map(r => r.id);
        if (selectedIds.length === pendingIds.length) setSelectedIds([]);
        else setSelectedIds(pendingIds);
    };

    const distributeRewards = async () => {
        if (selectedIds.length === 0) return;
        if (!signer) return showNotification("Please connect your wallet first.", "warning");

        setIsProcessing(true);
        
        try {
            const eitAddr = addresses?.EIT && typeof addresses.EIT === 'string' && addresses.EIT.startsWith('0x') ? addresses.EIT : ethers.ZeroAddress;
            const distAddr = addresses?.DISTRIBUTOR && typeof addresses.DISTRIBUTOR === 'string' && addresses.DISTRIBUTOR.startsWith('0x') ? addresses.DISTRIBUTOR : ethers.ZeroAddress;
            const token = new ethers.Contract(eitAddr, TokenABI.abi, signer);
            const distributor = new ethers.Contract(distAddr, DistributorABI.abi, signer);

            const allRecipients = [];
            const allAmounts = [];
            let totalWei = BigInt(0);

            selectedIds.forEach(id => {
                const refData = referrals.find(r => r.id === id);
                if (refData) {
                    if (refData.referrerReward > 0) {
                        const amt = ethers.parseEther(refData.referrerReward.toFixed(18));
                        allRecipients.push(refData.referrer);
                        allAmounts.push(amt);
                        totalWei += amt;
                    }
                    if (refData.refereeBonus > 0) {
                        const amt = ethers.parseEther(refData.refereeBonus.toFixed(18));
                        allRecipients.push(refData.referee);
                        allAmounts.push(amt);
                        totalWei += amt;
                    }
                }
            });

            if (allRecipients.length === 0) throw new Error("No valid rewards to send.");

            // **GAS-SAFETY CHUNKING (Max 50 per Tx)**
            const CHUNK_SIZE = 50;
            const totalChunks = Math.ceil(allRecipients.length / CHUNK_SIZE);

            if (safeMode) {
                const proposals = [];
                for (let i = 0; i < totalChunks; i++) {
                    const chunkRecipients = allRecipients.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
                    const chunkAmounts = allAmounts.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
                    proposals.push(
                        createSafeProposal({
                            title: `Referral Distribution Chunk ${i + 1}`,
                            summary: `Distribute referral rewards for ${chunkRecipients.length} wallets from the distributor owner safe.`,
                            target: addresses?.DISTRIBUTOR && typeof addresses.DISTRIBUTOR === 'string' && addresses.DISTRIBUTOR.startsWith('0x') ? addresses.DISTRIBUTOR : ethers.ZeroAddress,
                            abi: DistributorABI.abi,
                            method: "distribute",
                            args: [addresses?.EIT && typeof addresses.EIT === 'string' && addresses.EIT.startsWith('0x') ? addresses.EIT : ethers.ZeroAddress, chunkRecipients, chunkAmounts],
                            safeAddress: distributorOwnerSafe,
                            safeLabel: "Treasury Safe / Distributor Owner",
                        })
                    );
                }

                setSafeProposalConfig({
                    isOpen: true,
                    title: "Referral Reward Distribution",
                    proposals
                });
                await logAdminActivity(
                    await signer.getAddress(),
                    "CREATE_SAFE_PROPOSAL",
                    `Prepared ${totalChunks} Safe proposal(s) for ${selectedIds.length} referral reward records`,
                    "INFO",
                    null, null,
                    null,
                    adminKey
                );
                setStatusMsg(`Safe proposal bundle ready. After execution, sync the paid status in admin.`);
                setIsProcessing(false);
                return;
            }
            
            for (let i = 0; i < totalChunks; i++) {
                const chunkRecipients = allRecipients.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
                const chunkAmounts = allAmounts.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
                
                setStatusMsg(`Distributing chunk ${i + 1} of ${totalChunks} (${chunkRecipients.length} wallets)...`);
                
                const eitAddr = addresses?.EIT && typeof addresses.EIT === 'string' && addresses.EIT.startsWith('0x') ? addresses.EIT : ethers.ZeroAddress;
                const txDist = await distributor.distribute(eitAddr, chunkRecipients, chunkAmounts);
                await txDist.wait();
            }

            setStatusMsg("Updating Database...");
            await fetch(`${API_URL}/update-referral-status`, {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-admin-key': adminKey
                },
                body: JSON.stringify({ ids: selectedIds })
            });

            await logAdminActivity(
                await signer.getAddress(),
                "DISTRIBUTE_REFERRAL_REWARDS",
                `Distributed rewards for ${selectedIds.length} referral instances to ${allRecipients.length} recipients in ${totalChunks} transactions.`,
                "INFO",
                null, null,
                null,
                adminKey
            );

            setStatusMsg(`✅ SUCCESS! Sent to ${allRecipients.length} people across ${totalChunks} Txs.`);
            setSelectedIds([]);
            loadData();
            loadMetrics(); // Refresh global metrics

        } catch (e) {
            console.error(e);
            setStatusMsg("❌ Error: " + (e.reason || e.message));
        } finally {
            setIsProcessing(false);
            setTimeout(() => setStatusMsg(""), 5000);
        }
    };

    // --- LEADERBOARD CALCULATION ---
    const [leaderboard, setLeaderboard] = useState([]);
    
    // Calculate leaderboard globally rather than from the paginated local data
    useEffect(() => {
        const fetchGlobalForLeaderboard = async () => {
            try {
                const headers = adminKey ? { 'x-admin-key': adminKey } : {};
                const res = await fetch(`${API_URL}/referral-stats?limit=10000`, { headers });
                if(res.ok) {
                    const data = await res.json();
                    const allRefs = data.data || [];
                    const counts = {};
                    allRefs.forEach(ref => {
                        if (!counts[ref.referrer]) counts[ref.referrer] = { count: 0, rewards: 0, rejected: 0 };
                        if (ref.status === 'REJECTED') {
                            counts[ref.referrer].rejected += 1;
                        } else {
                            counts[ref.referrer].count += 1;
                            counts[ref.referrer].rewards += ref.referrerReward;
                        }
                    });
                    const sorted = Object.entries(counts)
                        .map(([wallet, data]) => ({ wallet, ...data }))
                        .sort((a, b) => b.rewards - a.rewards)
                        .slice(0, 10); // Return top 10
                    setLeaderboard(sorted);
                }
            } catch(e) {}
        };
        fetchGlobalForLeaderboard();
    }, [leaderboardKeys]);

    return (
        <div className="space-y-6 animate-fade-in relative z-10 pb-10">
            <SafeProposalModal
                isOpen={safeProposalConfig.isOpen}
                title={safeProposalConfig.title}
                proposals={safeProposalConfig.proposals}
                onClose={() => setSafeProposalConfig({ isOpen: false, title: "", proposals: [] })}
            />

            {/* HIGH-LEVEL METRICS */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="glass-panel p-6 border-b-4 border-b-accent-blue relative overflow-hidden group">
                    <div className="absolute -right-4 -bottom-4 opacity-5 group-hover:scale-110 transition-transform"><Users size={100} /></div>
                    <div className="text-gray-400 font-bold text-xs uppercase tracking-widest mb-2 flex items-center gap-2">
                        <Users size={14} className="text-accent-blue" /> Total Connections
                    </div>
                    <div className="text-3xl font-bold font-display text-white">{metrics.total.toLocaleString()}</div>
                    <div className="text-xs text-gray-400 mt-1 font-sans">Successful referral conversions</div>
                </div>
                
                <div className="glass-panel p-6 border-b-4 border-b-green-500 relative overflow-hidden group">
                    <div className="absolute -right-4 -bottom-4 opacity-5 group-hover:scale-110 transition-transform"><CheckCircle2 size={100} /></div>
                    <div className="text-gray-400 font-bold text-xs uppercase tracking-widest mb-2 flex items-center gap-2">
                        <CheckCircle2 size={14} className="text-green-500" /> Rewards Paid
                    </div>
                    <div className="text-3xl font-bold font-display text-green-400">{Math.floor(metrics.paidEit).toLocaleString()}</div>
                    <div className="text-xs text-gray-400 mt-1 font-mono">EIT DISTRIBUTED</div>
                </div>

                <div className="glass-panel p-6 border-b-4 border-b-accent-gold relative overflow-hidden group">
                    <div className="absolute -right-4 -bottom-4 opacity-5 group-hover:scale-110 transition-transform"><Activity size={100} /></div>
                    <div className="text-gray-400 font-bold text-xs uppercase tracking-widest mb-2 flex items-center gap-2">
                        <Zap size={14} className="text-accent-gold" /> Pending Rewards
                    </div>
                    <div className="text-3xl font-bold font-display text-accent-gold">{Math.floor(metrics.pendingEit).toLocaleString()}</div>
                    <div className="text-xs text-gray-400 mt-1 font-mono">EIT AWAITING BATCH</div>
                </div>
            </div>

            {/* HEADER / CONFIG */}
            <div className="glass-panel p-6 border-t-4 border-t-accent-blue flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div className="flex items-center gap-4">
                    <div className="bg-accent-blue/20 p-3 rounded-lg text-accent-blue border border-accent-blue/30"><Settings size={24} /></div>
                    <div>
                        <h3 className="font-bold font-display text-xl text-white">Referral Engine Config</h3>
                        <p className="text-xs text-gray-400">Manage reward percentages and system state.</p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-4 bg-black/20 p-3 rounded-lg border border-white/5">
                    <button
                        onClick={() => setIsActive(!isActive)}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-2 ${isActive ? "bg-green-500/20 text-green-400 border border-green-500/50" : "bg-red-500/20 text-red-400 border border-red-500/50"}`}
                    >
                        <div className={`w-2 h-2 rounded-full ${isActive ? "bg-green-400 shadow-[0_0_8px_rgba(74,222,128,0.8)]" : "bg-red-400"}`}></div>
                        {isActive ? "CLICK TO DISABLE" : "CLICK TO ENABLE"}
                    </button>
                    <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-gray-400">Reward Mode:</span>
                        <div className="flex bg-black/40 rounded-lg p-1 border border-white/10">
                            <button
                                onClick={() => setRewardMode("PERCENT")}
                                className={`px-3 py-1 rounded-md text-[10px] font-bold transition ${rewardMode === "PERCENT" ? "bg-accent-blue text-black" : "text-gray-400 hover:text-white"}`}
                            >
                                PERCENT %
                            </button>
                            <button
                                onClick={() => setRewardMode("FIXED")}
                                className={`px-3 py-1 rounded-md text-[10px] font-bold transition ${rewardMode === "FIXED" ? "bg-accent-blue text-black" : "text-gray-400 hover:text-white"}`}
                            >
                                TOKENS
                            </button>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-gray-400">Value:</span>
                        <div className="relative">
                            {rewardMode === "PERCENT" ? (
                                <>
                                    <input type="text" value={percent} onChange={(e) => setPercent(e.target.value)} className="glass-input w-20 pr-8 text-center text-lg font-bold text-white" placeholder="5" />
                                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 font-bold">%</span>
                                </>
                            ) : (
                                <>
                                    <input type="text" value={fixedAmount} onChange={(e) => setFixedAmount(e.target.value)} className="glass-input w-32 pr-12 text-center text-lg font-bold text-white" placeholder="1,000" />
                                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 font-bold text-[10px]">EIT</span>
                                </>
                            )}
                        </div>
                    </div>
                    <button onClick={saveSettings} className="bg-accent-blue/20 text-accent-blue border border-accent-blue/50 px-4 py-2 rounded-lg hover:bg-accent-blue hover:text-black transition font-bold flex items-center gap-2 text-sm shadow-lg shadow-accent-blue/20">
                        <Save size={16} /> Save Config
                    </button>
                </div>
            </div>

            {/* STATUS MESSAGE TOAST */}
            {statusMsg && (
                <div className="bg-accent-blue/10 border border-accent-blue/30 text-accent-blue p-3 rounded-lg flex items-center gap-2 justify-center font-bold text-sm">
                    <Info size={16} /> {statusMsg}
                </div>
            )}

            {safeMode && (
                <div className="rounded-2xl border border-accent-gold/20 bg-accent-gold/10 px-5 py-4 text-sm text-accent-gold">
                    Referral reward distributions are Safe-controlled in production mode. The batch action now builds copyable Safe payloads instead of sending token transfers directly.
                </div>
            )}

            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">

                {/* DATA TABLE (Takes up 2 columns on large screens) */}
                <div className="glass-panel p-6 border border-white/5 xl:col-span-2 flex flex-col">
                    <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
                        <h3 className="font-bold font-display text-xl text-white flex items-center gap-2">
                            <ListPlus size={22} className="text-accent-gold" /> Pending & Paid Referrals
                        </h3>

                        {/* FILTER & SEARCH ACTIONS */}
                        <div className="flex flex-wrap items-center gap-3">
                            {/* Filter Dropdown */}
                            <div className="relative group">
                                <Filter size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                                <select
                                    value={statusFilter}
                                    onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                                    className="bg-black/40 border border-white/10 text-white text-sm rounded-lg pl-9 pr-8 py-2 appearance-none focus:outline-none focus:ring-1 focus:ring-accent-blue transition cursor-pointer"
                                >
                                    <option value="">All Status</option>
                                    <option value="PENDING">Pending</option>
                                    <option value="PAID">Paid</option>
                                </select>
                            </div>

                            {/* Search Bar */}
                            <div className="relative">
                                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                                <input
                                    type="text"
                                    placeholder="Search Wallet..."
                                    value={searchQuery}
                                    onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
                                    className="bg-black/40 border border-white/10 text-white text-sm rounded-lg pl-9 pr-4 py-2 focus:outline-none focus:ring-1 focus:ring-accent-blue transition w-40 md:w-48 placeholder-gray-600"
                                />
                                {searchQuery && (
                                    <button onClick={() => { setSearchQuery(""); setPage(1); }} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white">
                                        &times;
                                    </button>
                                )}
                            </div>

                            {/* BATCH DISTRIBUTE BUTTON */}
                        <button
                            onClick={distributeRewards}
                            disabled={isProcessing || selectedIds.length === 0}
                            className={`flex items-center gap-2 px-6 py-2 rounded-lg font-bold transition shadow-lg ${isProcessing || selectedIds.length === 0
                                    ? "bg-white/5 text-gray-500 cursor-not-allowed border border-white/5"
                                    : "bg-green-500/20 text-green-400 hover:bg-green-500 hover:text-white border border-green-500/50 shadow-green-500/20"
                                }`}
                        >
                            <Send size={18} />
                            {isProcessing ? "Processing..." : safeMode ? `Build Safe Bundle (${selectedIds.length})` : `Batch Distribute (${selectedIds.length})`}
                        </button>
                        </div>
                    </div>

                    <div className="overflow-x-auto -mx-6 md:mx-0 flex-1 h-[400px]">
                        <table className="w-full text-sm text-left relative min-w-[600px]">
                            <thead className="bg-black/30 text-gray-400 uppercase font-bold border-b border-white/10 sticky top-0 z-10 backdrop-blur-md">
                                <tr>
                                    <th className="px-4 py-4 rounded-tl-lg text-center cursor-pointer hover:text-white transition w-12" onClick={toggleSelectAll}>
                                        {referrals.some(r => r.status === "PENDING") ? <CheckSquare size={18} className="mx-auto text-accent-blue" /> : <Square size={18} className="mx-auto" />}
                                    </th>
                                    <th className="px-2 py-4 w-44">Referrer</th>
                                    <th className="px-2 py-4 w-48">Referee</th>
                                    <th className="px-2 py-4 text-right w-40">Mined Bonus</th>
                                    <th className="px-4 py-4 w-28">Status</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-white/5 bg-black/10">
                                {referrals.map((ref) => {
                                    const isPaid = ref.status === "PAID";
                                    const isRejected = ref.status === "REJECTED";
                                    const isSelected = selectedIds.includes(ref.id);

                                    return (
                                        <tr key={ref.id} className={`transition font-mono border-b border-white/5 ${isSelected ? "bg-accent-blue/10" : "hover:bg-white/5"} ${isPaid || isRejected ? "opacity-50" : ""}`}>
                                            <td className="px-2 py-4 text-center">
                                                {isPaid ? (
                                                    <div className="w-5 h-5 mx-auto rounded border border-green-500/30 bg-green-500/10 text-green-500 flex items-center justify-center">
                                                        ✓
                                                    </div>
                                                ) : isRejected ? (
                                                    <div className="w-5 h-5 mx-auto rounded border border-red-500/30 bg-red-500/10 text-red-500 flex items-center justify-center font-bold text-xs cursor-not-allowed">
                                                        ✗
                                                    </div>
                                                ) : (
                                                    <div
                                                        onClick={() => toggleSelect(ref.id)}
                                                        className={`w-5 h-5 rounded mx-auto cursor-pointer border flex items-center justify-center transition-all ${isSelected ? "bg-accent-blue border-accent-blue" : "border-gray-500"}`}
                                                    >
                                                        {isSelected && <CheckSquare size={14} className="text-white bg-transparent absolute" />}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-2 py-4">
                                                <div className="flex items-center gap-3">
                                                    <div className={`w-8 h-8 rounded bg-gradient-to-br flex items-center justify-center text-xs font-bold border ${isRejected ? 'from-red-500/20 to-orange-500/20 text-red-300 border-red-500/30' : 'from-indigo-500/20 to-purple-500/20 text-indigo-300 border-indigo-500/30'}`}>
                                                        {ref.referrer.substring(2,4).toUpperCase()}
                                                    </div>
                                                    <div>
                                                        <a href={`https://amoy.polygonscan.com/address/${ref.referrer}`} target="_blank" rel="noreferrer" className="font-bold font-mono text-white hover:text-accent-blue transition-colors text-sm">
                                                            {ref.referrer.substring(0, 6)}...{ref.referrer.slice(-4)}
                                                        </a>
                                                        <div className="text-[10px] text-gray-500 font-sans mt-0.5">Sale Action</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-2 py-4">
                                                <div className="flex items-center gap-3">
                                                    <div className={`w-8 h-8 rounded bg-gradient-to-br flex items-center justify-center text-xs font-bold border ${isRejected ? 'from-red-500/20 to-orange-500/20 text-red-300 border-red-500/30' : 'from-emerald-500/20 to-teal-500/20 text-emerald-300 border-emerald-500/30'}`}>
                                                        {ref.referee.substring(2,4).toUpperCase()}
                                                    </div>
                                                    <div>
                                                        <a href={`https://amoy.polygonscan.com/address/${ref.referee}`} target="_blank" rel="noreferrer" className="font-bold font-mono text-gray-300 hover:text-accent-blue transition-colors text-sm">
                                                            {ref.referee.substring(0, 6)}...{ref.referee.slice(-4)}
                                                        </a>
                                                        <div className="text-[10px] text-accent-gold font-sans font-bold mt-0.5">${ref.purchaseAmount} Value Bought</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-4 py-4 text-right">
                                                <div className="flex flex-col text-xs items-end gap-1">
                                                    <span className={`font-bold px-2 py-0.5 rounded border ${isRejected ? 'text-gray-500 bg-gray-500/10 border-gray-500/20' : 'text-green-400 bg-green-400/10 border-green-400/20'}`}>Ref: +{Math.floor(ref.referrerReward)} EIT</span>
                                                    <span className={`font-bold px-2 py-0.5 rounded border ${isRejected ? 'text-gray-500 bg-gray-500/10 border-gray-500/20' : 'text-accent-blue bg-accent-blue/10 border-accent-blue/20'}`}>Buy: +{Math.floor(ref.refereeBonus)} EIT</span>
                                                </div>
                                            </td>
                                            <td className="px-4 py-4">
                                                <span className={`px-2 py-1 rounded text-[10px] font-sans font-bold ${isPaid ? "bg-green-500/10 text-green-500 border border-green-500/20" : isRejected ? "bg-red-500/10 text-red-500 border border-red-500/20" : "bg-yellow-500/10 text-yellow-500 border border-yellow-500/20"}`}>
                                                    {ref.status}
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })}
                                {referrals.length === 0 && (
                                    <tr>
                                        <td colSpan="5" className="text-center py-16">
                                            <div className="flex flex-col items-center justify-center opacity-50">
                                                <Search size={48} className="text-gray-500 mb-4" />
                                                <p className="text-gray-400 font-sans font-bold">No referrals found.</p>
                                                <p className="text-gray-600 font-sans text-xs mt-1">Try adjusting your filters or search query.</p>
                                            </div>
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* PAGINATION WIDGET */}
                    {totalPages > 1 && (
                        <div className="mt-4 flex items-center justify-between border-t border-white/5 pt-4">
                            <div className="text-xs text-gray-400 font-sans font-bold tracking-widest uppercase">
                                Page <span className="text-white">{page}</span> of <span className="text-white">{totalPages}</span> — <span className="text-accent-blue">{totalItems} Total</span>
                            </div>
                            <div className="flex gap-2">
                                <button
                                    onClick={() => setPage(Math.max(1, page - 1))}
                                    disabled={page === 1}
                                    className="p-2 rounded-lg bg-black/40 border border-white/10 hover:bg-white/10 hover:border-white/20 transition disabled:opacity-30 disabled:cursor-not-allowed"
                                >
                                    <ChevronLeft size={16} />
                                </button>
                                <button
                                    onClick={() => setPage(Math.min(totalPages, page + 1))}
                                    disabled={page === totalPages}
                                    className="p-2 rounded-lg bg-black/40 border border-white/10 hover:bg-white/10 hover:border-white/20 transition disabled:opacity-30 disabled:cursor-not-allowed"
                                >
                                    <ChevronRight size={16} />
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                {/* LEADERBOARD WIDGET */}
                <div className="glass-panel p-6 border-t-4 border-t-accent-purple flex flex-col h-[524px]">
                    <div className="flex items-center gap-2 mb-6 border-b border-white/10 pb-4">
                        <Trophy size={20} className="text-accent-gold" />
                        <h3 className="font-bold font-display text-lg text-white">Referral Leaderboard</h3>
                    </div>

                    <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
                        <div className="space-y-3">
                            {leaderboard.map((lb, idx) => (
                                <div key={lb.wallet} className="bg-black/20 border border-white/5 rounded-lg p-4 flex items-center justify-between hover:bg-white/5 transition">
                                    <div className="flex items-center gap-3">
                                        <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm shadow-lg ${idx === 0 ? "bg-accent-gold text-black shadow-accent-gold/40 ring-1 ring-accent-gold/20 ring-offset-2 ring-offset-transparent" :
                                                idx === 1 ? "bg-gray-300 text-black" :
                                                    idx === 2 ? "bg-amber-700 text-white" : "bg-white/10 text-gray-400"
                                            }`}>
                                            #{idx + 1}
                                        </div>
                                        <div>
                                            <div className="font-mono text-sm text-white font-bold">{lb.wallet.substring(0, 5)}...{lb.wallet.slice(-4)}</div>
                                            <div className="text-[10px] text-gray-400 font-sans">
                                                <span className="text-emerald-400 font-bold">{lb.count} Success</span>
                                                {lb.rejected > 0 && <span className="text-red-400 font-bold ml-1">, {lb.rejected} Rejected</span>}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="text-right">
                                        <div className="text-green-400 font-bold font-mono text-sm">{Math.floor(lb.rewards).toLocaleString()}</div>
                                        <div className="text-[10px] text-gray-600 font-sans uppercase">Earned</div>
                                    </div>
                                </div>
                            ))}
                            {leaderboard.length === 0 && (
                                <div className="text-center text-gray-500 py-10">No leaderboard data.</div>
                            )}
                        </div>
                    </div>
                </div>

            </div>
        </div>
    );
};

export default ReferralPanel;
