import React, { useState, useEffect } from 'react';
import { ethers } from 'ethers';
import { Flame, ArrowRight, Lock, Trash2, AlertOctagon, History, Activity, Download } from 'lucide-react';
import ManagerABI from '../EITPlatformManager.json';
import TokenABI from '../EnsureInsuredToken.json';
import { COUNTRIES_BY_CONTINENT } from '../constants/countries';
import addresses from '../frontend-config.json';
import { logAdminActivity, API_URL } from '../utils/logger';
import SafeProposalModal from './SafeProposalModal';
import { createSafeProposal, isSafeControlledMode } from '../utils/safeExecution';

const OpsPanel = ({ signer, addresses, setStatus, isProcessing, setIsProcessing, adminKey, showNotification }) => {
    const [burnHistory, setBurnHistory] = useState([]);

    // State for Revenue Burn (25/75)
    const [burnData, setBurnData] = useState({
        revenue: "",
        rate: "0.1",
        region: "IND",
        ref: ""
    });

    // State for Strategic Burn (100%)
    const [strategicAmount, setStrategicAmount] = useState("");
    const [strategicReason, setStrategicReason] = useState("");
    const [confirmPhrase, setConfirmPhrase] = useState("");
    const [showConfirm, setShowConfirm] = useState(false);
    
    // State for Staged Batch
    const [stagedBatch, setStagedBatch] = useState(null);
    const [safeProposalConfig, setSafeProposalConfig] = useState({
        isOpen: false,
        title: "",
        proposals: []
    });
    const safeMode = isSafeControlledMode(addresses);
    const adminSafeAddress = addresses.ADMIN_SAFE || addresses.TREASURY_SAFE || "";

    useEffect(() => {
        generateBatchID(burnData.region);
    }, [burnData.region]);

    useEffect(() => {
        if (signer) {
            fetchBurnHistory();
        }
    }, [signer]);

    const fetchBurnHistory = async () => {
        try {
            const headers = adminKey ? { 'x-admin-key': adminKey } : {};
            const res = await fetch(`${API_URL}/burn-logs`, { headers });
            if (res.ok) {
                const data = await res.json();
                const formatted = (data.logs || []).map(log => ({
                    hash: log.txHash,
                    amount: Number(log.burnedAmount || 0).toLocaleString(),
                    date: new Date(log.timestamp).toLocaleString(),
                    from: log.admin,
                    batchId: log.batchRef || "N/A"
                }));
                setBurnHistory(formatted);
            }
        } catch (e) {
            console.error("Failed to fetch DB burn history", e);
        }
    };

    const exportCSV = async () => {
        const headers = ["Tx Hash", "Timestamp", "Tokens Burned", "Batch ID", "Burner"];
        const rows = burnHistory.map(b => [b.hash, b.date, b.amount, b.batchId || "N/A", b.from]);
        const csv = [headers.join(","), ...rows.map(r => r.join(","))].join("\n");
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ops_burn_history_${Date.now()}.csv`;
        a.click();
        URL.revokeObjectURL(url);

        if (signer) {
            const admin = await signer.getAddress();
            await logAdminActivity(admin, "EXPORT_DATA", "User exported Ops Burn History as CSV", "INFO", null, null, null, adminKey);
        }
    };

    const exportJSON = async () => {
        const json = JSON.stringify(burnHistory, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ops_burn_history_${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);

        if (signer) {
            const admin = await signer.getAddress();
            await logAdminActivity(admin, "EXPORT_DATA", "User exported Ops Burn History as JSON", "INFO", null, null, null, adminKey);
        }
    };

    const generateBatchID = (countryCode) => {
        const now = new Date();
        const dateStr = `${String(now.getDate()).padStart(2, '0')}${String(now.getMonth() + 1).padStart(2, '0')}${now.getFullYear()}`;
        const timeStr = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
        setBurnData(prev => ({ ...prev, ref: `${countryCode}_${dateStr}_${timeStr}` }));
    };

    const handleError = (e) => {
        console.error(e);
        const reason = e.reason || e.shortMessage || e.message || "Failed";
        if (e.code === "ACTION_REJECTED" || e.code === 4001 || (e.message && e.message.includes("user rejected"))) {
            if (showNotification) showNotification("⚠️ Transaction Cancelled", "warning");
            setStatus("⚠️ Transaction Cancelled");
        } else {
            if (showNotification) showNotification(`❌ Error: ${reason}`, "danger");
            setStatus(`❌ Error: ${reason}`);
        }
    };

    // --- 1. STAGE REVENUE BATCH ---
    const stageRevenueBatch = () => {
        const revStr = burnData.revenue.toString().replace(/,/g, '');
        const rateStr = burnData.rate.toString().replace(/,/g, '');

        if (!revStr || isNaN(revStr) || !rateStr || isNaN(rateStr)) {
            return showNotification("⚠️ Please enter valid numeric values for Revenue and Rate.", "warning");
        }

        const eitAmount = parseFloat(revStr) * parseFloat(rateStr);
        if (eitAmount <= 0) return showNotification("⚠️ Calculated EIT amount must be greater than 0.", "warning");

        setStagedBatch({
            ...burnData,
            revenue: revStr,
            rate: rateStr,
            totalEit: eitAmount,
            burnAmount: eitAmount * 0.25,
            recycleAmount: eitAmount * 0.75
        });
        
        showNotification("🔜 Batch staged. Please review and execute in the Strategic Burn panel.", "info");
        setStatus("🔜 Batch staged.");
    };

    // --- 1.5 EXECUTE STAGED BATCH (25/75) ---
    const executeStagedBatch = async () => {
        if (!stagedBatch) return;
        if (confirmPhrase !== "PERMANENT BURN") return setStatus("❌ Incorrect phrase. Type 'PERMANENT BURN'");

        if (safeMode) {
            setSafeProposalConfig({
                isOpen: true,
                title: "Revenue Settlement Batch",
                proposals: [
                    createSafeProposal({
                        title: "Process Revenue Batch",
                        summary: `Process staged revenue batch ${stagedBatch.ref} for ${stagedBatch.totalEit.toLocaleString()} EIT.`,
                        target: addresses?.MANAGER && typeof addresses.MANAGER === 'string' && addresses.MANAGER.startsWith('0x') ? addresses.MANAGER : ethers.ZeroAddress,
                        abi: ManagerABI.abi,
                        method: "processRevenueBatch",
                        args: [ethers.parseEther(stagedBatch.totalEit.toString()), stagedBatch.region, stagedBatch.ref],
                        safeAddress: adminSafeAddress,
                        safeLabel: "Admin Safe",
                    })
                ]
            });
                await logAdminActivity(
                    await signer.getAddress(),
                    "CREATE_SAFE_PROPOSAL",
                    `Prepared Safe proposal for revenue settlement batch ${stagedBatch.ref}`,
                    "INFO",
                    null, null,
                    null,
                    adminKey
                );
            setStatus("Revenue settlement batch prepared for Safe approval");
            return;
        }

        try {
            setIsProcessing(true); setStatus("Executing Staged Batch (Burn & Recycle)...");
            const managerAddr = addresses?.MANAGER && typeof addresses.MANAGER === 'string' && addresses.MANAGER.startsWith('0x') ? addresses.MANAGER : ethers.ZeroAddress;
            const contract = new ethers.Contract(managerAddr, ManagerABI.abi, signer);
            
            const tx = await contract.processRevenueBatch(ethers.parseEther(stagedBatch.totalEit.toString()), stagedBatch.region, stagedBatch.ref);
            await tx.wait();

            const adminAddress = await signer.getAddress();
            await logAdminActivity(
                adminAddress,
                "REVENUE_BURN",
                `Processed ${stagedBatch.totalEit.toLocaleString()} EIT (25% Burned) for region ${stagedBatch.region}. Ref: ${stagedBatch.ref}`,
                "CRITICAL",
                tx.hash,
                null, null,
                adminKey
            );

            // POST to dedicated burn DB table
            try {
                await fetch(`${API_URL}/burn-logs`, {
                    method: 'POST',
                    headers: { 
                        'Content-Type': 'application/json',
                        'x-admin-key': adminKey
                    },
                    body: JSON.stringify({
                        type: "REVENUE_BURN",
                        totalAmount: stagedBatch.totalEit,
                        burnedAmount: stagedBatch.burnAmount,
                        recycledAmount: stagedBatch.recycleAmount,
                        region: stagedBatch.region,
                        batchRef: stagedBatch.ref,
                        txHash: tx.hash,
                        admin: adminAddress
                    })
                });
            } catch (err) { console.error("Failed to save to burn DB", err); }

            if (showNotification) showNotification(`✅ SUCCESS! Burned ${stagedBatch.burnAmount.toLocaleString()} EIT and Recycled ${stagedBatch.recycleAmount.toLocaleString()} EIT.`, "success");
            setStatus(`✅ SUCCESS! Burned ${stagedBatch.burnAmount.toLocaleString()} EIT and Recycled ${stagedBatch.recycleAmount.toLocaleString()} EIT.`);
            setBurnData({ revenue: "", rate: "0.1", region: "IND", ref: "" }); 
            generateBatchID("IND");
            setStagedBatch(null);
            setConfirmPhrase("");
            fetchBurnHistory();
        } catch (e) { handleError(e); } finally { setIsProcessing(false); }
    };

    // --- 2. STRATEGIC BURN (100% Burn) ---
    const processStrategicBurn = async () => {
        const amtStr = strategicAmount.toString().replace(/,/g, '');
        if (!amtStr || isNaN(amtStr) || parseFloat(amtStr) <= 0) {
            return showNotification("⚠️ Please enter a valid positive amount to burn.", "warning");
        }
        if (confirmPhrase !== "PERMANENT BURN") return showNotification("❌ Incorrect confirmation phrase.", "danger");

        if (safeMode) {
            setSafeProposalConfig({
                isOpen: true,
                title: "Strategic Burn",
                proposals: [
                    createSafeProposal({
                        title: "Strategic Burn",
                        summary: `Burn ${Number(amtStr).toLocaleString()} EIT. Reason: ${strategicReason || "No reason provided"}.`,
                        target: addresses?.EIT && typeof addresses.EIT === 'string' && addresses.EIT.startsWith('0x') ? addresses.EIT : ethers.ZeroAddress,
                        abi: TokenABI.abi,
                        method: "burn",
                        args: [ethers.parseEther(amtStr)],
                        safeAddress: adminSafeAddress,
                        safeLabel: "Admin Safe",
                    })
                ]
            });
            await logAdminActivity(
                await signer.getAddress(),
                "CREATE_SAFE_PROPOSAL",
                `Prepared Safe proposal to burn ${amtStr} EIT`,
                "INFO",
                null, null,
                null,
                adminKey
            );
            showNotification("📝 Strategic burn proposal prepared for Safe approval", "info");
            setStatus("Strategic burn prepared for Safe approval");
            return;
        }

        try {
            setIsProcessing(true); setStatus("Executing Strategic Burn...");

            // Connect directly to Token Contract
            const eitAddr = addresses?.EIT && typeof addresses.EIT === 'string' && addresses.EIT.startsWith('0x') ? addresses.EIT : ethers.ZeroAddress;
            const token = new ethers.Contract(eitAddr, TokenABI.abi, signer);

            // Call the standard ERC20Burnable 'burn' function
            const amountWei = ethers.parseEther(strategicAmount);
            const tx = await token.burn(amountWei);
            await tx.wait();

            const adminAddress = await signer.getAddress();
            await logAdminActivity(
                adminAddress,
                "STRATEGIC_BURN",
                `Destroyed ${strategicAmount} EIT. Reason: ${strategicReason || "No reason provided"}`,
                "CRITICAL",
                tx.hash,
                null, null,
                adminKey
            );

            // POST to dedicated burn DB table
            try {
                await fetch(`${API_URL}/burn-logs`, {
                    method: 'POST',
                    headers: { 
                        'Content-Type': 'application/json',
                        'x-admin-key': adminKey
                    },
                    body: JSON.stringify({
                        type: "STRATEGIC_BURN",
                        totalAmount: Number(strategicAmount),
                        burnedAmount: Number(strategicAmount),
                        recycledAmount: 0,
                        reason: strategicReason || null,
                        batchRef: "STRATEGIC",
                        txHash: tx.hash,
                        admin: adminAddress
                    })
                });
            } catch (err) { console.error("Failed to save to burn DB", err); }

            if (showNotification) showNotification(`🔥🔥🔥 STRATEGIC BURN COMPLETE: ${Number(amtStr).toLocaleString()} EIT Destroyed.`, "success");
            setStatus(`🔥🔥🔥 STRATEGIC BURN COMPLETE: ${amtStr} EIT Destroyed.`);
            setStrategicAmount("");
            setStrategicReason("");
            setConfirmPhrase("");
            setShowConfirm(false);
            fetchBurnHistory();
        } catch (e) { handleError(e); } finally { setIsProcessing(false); }
    };

    return (
        <div className="space-y-8 animate-fade-in relative z-10 pb-10">
            <SafeProposalModal
                isOpen={safeProposalConfig.isOpen}
                title={safeProposalConfig.title}
                proposals={safeProposalConfig.proposals}
                onClose={() => setSafeProposalConfig({ isOpen: false, title: "", proposals: [] })}
            />

            {safeMode && (
                <div className="rounded-2xl border border-accent-gold/20 bg-accent-gold/10 px-5 py-4 text-sm text-accent-gold">
                    Burn execution is Safe-controlled in production mode. This panel stages the operation locally, then builds the final Safe payload for approval instead of sending the burn directly.
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                {/* CARD 1: REVENUE SETTLEMENT */}
                <div className="glass-panel p-10 border-t-4 border-t-accent-gold flex flex-col h-full bg-gradient-to-b from-accent-gold/5 via-transparent to-transparent">
                    <div className="flex items-center gap-4 mb-8 border-b border-white/10 pb-6">
                        <div className="bg-accent-gold/20 p-3 rounded-2xl text-accent-gold border border-accent-gold/30 shadow-[0_0_15px_rgba(255,204,64,0.1)]"><Activity size={28} /></div>
                        <div>
                            <h3 className="font-bold font-display text-2xl text-white tracking-tight">Revenue Settlement</h3>
                            <p className="text-xs text-gray-400 mt-1">Operational Flow: <span className="text-accent-gold font-bold">25% Burn</span>, <span className="text-accent-blue font-bold">75% Recycle</span>.</p>
                        </div>
                    </div>

                    <div className="space-y-8 flex-1">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                            <div className="space-y-2">
                                <label className="flex items-center gap-2 text-[10px] font-black text-gray-500 uppercase tracking-widest">
                                    Net Revenue (Fiat) <span className="text-white/20">|</span> <span className="text-gray-600 font-mono">USD/EUR</span>
                                </label>
                                <div className="relative group">
                                    <input 
                                        className="glass-input w-full p-4 pl-12 text-lg font-bold placeholder:text-gray-700" 
                                        placeholder="e.g. 500,000" 
                                        type="text" 
                                        value={burnData.revenue} 
                                        onChange={(e) => setBurnData({ ...burnData, revenue: e.target.value })} 
                                    />
                                    <div className="absolute left-4 top-1/2 -translate-y-1/2 text-accent-gold/50 group-focus-within:text-accent-gold transition-colors font-bold">$</div>
                                </div>
                            </div>
                            <div className="space-y-2">
                                <label className="flex items-center gap-2 text-[10px] font-black text-gray-500 uppercase tracking-widest">
                                    Exchange Rate <span className="text-white/20">|</span> <span className="text-gray-600 font-mono">EIT/FIAT</span>
                                </label>
                                <input 
                                    className="glass-input w-full p-4 font-mono text-center text-accent-blue" 
                                    value={burnData.rate} 
                                    onChange={(e) => setBurnData({ ...burnData, rate: e.target.value })} 
                                />
                            </div>
                        </div>

                        <div className="space-y-2">
                            <label className="flex items-center gap-2 text-[10px] font-black text-gray-500 uppercase tracking-widest">Region of Operation</label>
                            <div className="relative">
                                <select 
                                    className="glass-input w-full p-4 pl-6 appearance-none font-bold" 
                                    value={burnData.region} 
                                    onChange={(e) => setBurnData({ ...burnData, region: e.target.value })}
                                >
                                    {COUNTRIES_BY_CONTINENT.map((group) => (
                                        <optgroup key={group.continent} label={group.continent} className="bg-[#0c0c0c]">
                                            {group.countries.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                                        </optgroup>
                                    ))}
                                </select>
                                <ArrowRight className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-600 rotate-90" size={16} />
                            </div>
                        </div>

                        <div className="space-y-2">
                            <label className="flex items-center gap-2 text-[10px] font-black text-gray-500 uppercase tracking-widest">Auditable Batch Reference</label>
                            <div className="relative">
                                <input 
                                    className="w-full bg-black/40 text-gray-500 px-6 py-4 rounded-xl border border-white/5 font-mono text-xs shadow-inner tracking-widest uppercase" 
                                    value={burnData.ref} 
                                    disabled 
                                />
                                <Lock size={12} className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-700" />
                            </div>
                            <p className="text-[10px] text-gray-600 flex items-center gap-1 mt-2">
                                <AlertOctagon size={12} /> Source: <b>Company Inventory</b> (Connected Ops Wallet Balance)
                            </p>
                        </div>
                    </div>

                    <button 
                        onClick={stageRevenueBatch} 
                        disabled={isProcessing || stagedBatch !== null} 
                        className={`w-full mt-10 py-5 rounded-2xl font-black text-sm tracking-widest transition-all duration-300 flex justify-center items-center gap-3 group
                            ${stagedBatch 
                                ? "bg-white/5 text-gray-500 border border-white/5 cursor-not-allowed" 
                                : "bg-gradient-to-r from-accent-gold/90 to-accent-gold text-black hover:brightness-125 active:scale-[0.98] shadow-[0_10px_30px_rgba(255,204,64,0.2)]"}`}
                    >
                        {stagedBatch ? "BATCH STAGED - REVIEW ON RIGHT" : <>STAGE OPERATIONAL BATCH <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" /></>}
                    </button>
                </div>

                {/* CARD 2: STRATEGIC BURN */}
                <div className="glass-panel p-10 border-t-4 border-t-accent-pink flex flex-col h-full relative overflow-hidden bg-gradient-to-b from-accent-pink/5 via-transparent to-transparent shadow-[0_0_50px_rgba(255,66,103,0.05)]">
                    <div className="absolute top-0 right-0 p-4 opacity-[0.03] pointer-events-none scale-150"><Flame size={200} className="text-accent-pink" /></div>

                    <div className="flex items-center gap-4 mb-8 border-b border-white/10 pb-6 relative z-10">
                        <div className={`p-3 rounded-2xl border ${stagedBatch ? 'bg-accent-gold/20 text-accent-gold border-accent-gold/30 animate-pulse' : 'bg-accent-pink/20 text-accent-pink border-accent-pink/30'}`}>
                            {stagedBatch ? <Activity size={28} /> : <Flame size={28} className="animate-pulse" />}
                        </div>
                        <div>
                            <h3 className="font-bold font-display text-2xl text-white tracking-tight">{stagedBatch ? "Review Staged Batch" : "Strategic Burn Event"}</h3>
                            <p className="text-xs text-gray-400 mt-1">
                                {stagedBatch ? (
                                    <>Awaiting Execution: <span className="text-accent-gold font-black">25% Burn / 75% Recycle</span></>
                                ) : (
                                    <>High-Security Action: <span className="text-accent-pink font-black">100% DESTRUCTION.</span></>
                                )}
                            </p>
                        </div>
                        {stagedBatch && (
                            <button onClick={() => setStagedBatch(null)} className="absolute right-0 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white transition-colors text-xs font-bold bg-white/5 px-3 py-1.5 rounded-lg border border-white/10 flex items-center gap-2">
                                <Trash2 size={12} /> CLEAR STAGE
                            </button>
                        )}
                    </div>

                    <div className="space-y-8 flex-1 relative z-10">
                        {stagedBatch ? (
                            <div className="space-y-6 animate-fade-in">
                                <div className="p-6 bg-black/40 rounded-2xl border border-white/5 space-y-4">
                                    <div className="flex justify-between items-center text-sm">
                                        <span className="text-gray-500 font-bold uppercase tracking-widest text-[10px]">Total Batch Volume</span>
                                        <span className="text-white font-mono font-bold text-lg">{stagedBatch.totalEit.toLocaleString()} EIT</span>
                                    </div>
                                    <div className="flex justify-between items-center text-sm pt-4 border-t border-white/5">
                                        <span className="text-accent-gold font-bold uppercase tracking-widest text-[10px] flex items-center gap-2"><Flame size={12} /> To Be Burned (25%)</span>
                                        <span className="text-accent-gold font-mono font-bold">{stagedBatch.burnAmount.toLocaleString()} EIT</span>
                                    </div>
                                    <div className="flex justify-between items-center text-sm pt-4 border-t border-white/5">
                                        <span className="text-accent-blue font-bold uppercase tracking-widest text-[10px] flex items-center gap-2"><ArrowRight size={12} /> To Be Recycled (75%)</span>
                                        <span className="text-accent-blue font-mono font-bold">{stagedBatch.recycleAmount.toLocaleString()} EIT</span>
                                    </div>
                                </div>
                                <div className="space-y-2">
                                     <label className="flex items-center gap-2 text-[10px] font-black text-gray-500 uppercase tracking-widest">Auditable Batch Reference</label>
                                     <input className="w-full bg-black/20 text-gray-500 px-6 py-4 rounded-xl border border-white/5 font-mono text-xs shadow-inner tracking-widest uppercase" value={stagedBatch.ref} disabled />
                                </div>
                            </div>
                        ) : (
                            <>
                                <div className="space-y-2 animate-fade-in">
                                    <label className="flex items-center gap-2 text-[10px] font-black text-accent-pink/70 uppercase tracking-widest">Amount to Destroy (EIT)</label>
                                    <div className="relative group">
                                        <input
                                            className="w-full bg-accent-pink/5 border border-accent-pink/30 text-accent-pink px-6 py-6 rounded-2xl focus:border-accent-pink focus:ring-4 focus:ring-accent-pink/20 outline-none font-mono text-3xl font-black shadow-inner placeholder:text-accent-pink/20 transition-all"
                                            placeholder="e.g. 10,000,000"
                                            type="text"
                                            value={strategicAmount}
                                            onChange={(e) => setStrategicAmount(e.target.value)}
                                        />
                                        <div className="absolute right-6 top-1/2 -translate-y-1/2 text-accent-pink/40 font-black text-sm tracking-widest">EIT</div>
                                    </div>
                                </div>

                                <div className="space-y-2 animate-fade-in">
                                    <label className="flex items-center gap-2 text-[10px] font-black text-gray-500 uppercase tracking-widest">Burn Rationale / Documentation</label>
                                    <input
                                        className="glass-input w-full p-4 pl-6 font-semibold"
                                        placeholder="e.g. Protocol Governance Proposal #42"
                                        value={strategicReason}
                                        onChange={(e) => setStrategicReason(e.target.value)}
                                    />
                                </div>
                            </>
                        )}

                        {(strategicAmount || stagedBatch) && (
                            <div className="space-y-3 p-5 bg-red-500/10 border border-red-500/20 rounded-2xl animate-fade-in">
                                <label className="flex items-center gap-2 text-[10px] font-black text-red-500 uppercase tracking-[0.2em]">Confirm Execution</label>
                                <p className="text-[10px] text-gray-400 leading-relaxed italic mb-2">Type <b>PERMANENT BURN</b> below to authorize this {stagedBatch ? 'operational batch' : 'supply destruction'}.</p>
                                <input 
                                    className="w-full bg-black/40 border border-red-500/30 p-3 rounded-xl text-center font-black tracking-[0.3em] text-red-500 placeholder:text-red-900 focus:border-red-500 outline-none transition-all"
                                    placeholder="TYPE VERIFICATION PHRASE"
                                    value={confirmPhrase}
                                    onChange={(e) => setConfirmPhrase(e.target.value)}
                                />
                            </div>
                        )}
                    </div>

                    <button
                        onClick={stagedBatch ? executeStagedBatch : processStrategicBurn}
                        disabled={isProcessing || (!stagedBatch && !strategicAmount) || confirmPhrase !== "PERMANENT BURN"}
                        className={`w-full mt-10 py-5 rounded-2xl font-black text-sm tracking-widest transition-all duration-500 flex justify-center items-center gap-3 relative z-10 
                            ${((strategicAmount || stagedBatch) && confirmPhrase === "PERMANENT BURN") 
                                ? (stagedBatch ? "bg-accent-gold text-black shadow-[0_15px_40px_rgba(255,204,64,0.4)] hover:scale-[1.02] active:scale-[0.98]" : "bg-accent-pink text-white shadow-[0_15px_40px_rgba(255,66,103,0.4)] hover:scale-[1.02] active:scale-[0.98]") 
                                : "bg-white/5 text-gray-700 border border-white/5 cursor-not-allowed"}`}
                    >
                        <Trash2 size={20} /> {stagedBatch ? (safeMode ? "BUILD SAFE BATCH" : "EXECUTE BATCH (BURN & RECYCLE)") : (safeMode ? "BUILD SAFE BURN" : "EXECUTE SUPPLY DESTRUCTION")}
                    </button>
                    
                    <p className="text-center text-[10px] text-gray-700 mt-4 uppercase font-bold tracking-widest">
                        {stagedBatch ? 'Burned tokens are permanently destroyed. Recycled tokens are sent to the configured treasury safe.' : 'Tokens will be removed from circulation entirely'}
                    </p>
                </div>
            </div>

            {/* BURN HISTORY TABLE */}
            <div className="glass-panel p-8 border border-white/5">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
                    <h3 className="font-bold font-display text-xl text-white flex items-center gap-2">
                        <History size={22} className="text-accent-blue" /> Recent Burn Events On-Chain
                    </h3>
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

                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                        <thead className="bg-black/30 text-gray-400 uppercase font-bold border-b border-white/10">
                            <tr>
                                <th className="p-4 rounded-tl-lg">Tx Hash</th>
                                <th className="p-4">Timestamp</th>
                                <th className="p-4">Tokens Burned (EIT)</th>
                                <th className="p-4">Batch ID</th>
                                <th className="p-4 rounded-tr-lg text-right">Burner</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5 bg-black/10">
                            {burnHistory.length > 0 ? burnHistory.map((burn) => (
                                <tr key={burn.hash} className="hover:bg-white/5 transition font-mono">
                                    <td className="p-4 text-accent-blue truncate max-w-[150px]">{burn.hash.substring(0, 10)}...</td>
                                    <td className="p-4 text-gray-400">{burn.date}</td>
                                    <td className="p-4 text-accent-pink font-bold flex items-center gap-2">
                                        <Flame size={14} /> {burn.amount}
                                    </td>
                                    <td className="p-4">
                                        <span className="px-2 py-1 rounded bg-white/10 text-gray-300 text-xs tracking-widest">{burn.batchId}</span>
                                    </td>
                                    <td className="p-4 text-gray-500 text-right truncate max-w-[150px]">{burn.from.substring(0,6)}...{burn.from.slice(-4)}</td>
                                </tr>
                            )) : (
                                <tr>
                                    <td colSpan="5" className="text-center text-gray-500 py-8">
                                        No recent burn events detected on-chain.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

        </div>
    );
};

export default OpsPanel;
