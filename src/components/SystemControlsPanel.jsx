import React, { useState, useEffect } from 'react';
import { ethers } from 'ethers';
import { ShieldAlert, Key, Users, AlertTriangle, Shield, PauseCircle, Play, DownloadCloud, Activity, X } from 'lucide-react';
import CrowdsaleABI from '../EITCrowdsale.json';
import addresses from '../frontend-config.json';
import { logAdminActivity, API_URL } from '../utils/logger';
import SafeProposalModal from './SafeProposalModal';
import { createSafeProposal, getSafeExecutionLabel, isSafeControlledMode } from '../utils/safeExecution';

const DEFAULT_ADMIN_ROLE = "0x0000000000000000000000000000000000000000000000000000000000000000";
// If they have other roles, standard is to keccak256("ROLE_NAME")
const MANAGER_ROLE = ethers.id("MANAGER_ROLE");

const SystemControlsPanel = ({ signer, addresses, setStatus, isProcessing, setIsProcessing, adminKey, showNotification }) => {
    const [isPaused, setIsPaused] = useState(false);
    const [roleInput, setRoleInput] = useState("");
    const [roleSelect, setRoleSelect] = useState(MANAGER_ROLE);
    const [phaseCount, setPhaseCount] = useState(0);
    const [saleState, setSaleState] = useState(0);

    // We will just fetch a few known admins if possible, or leave it blank for manual entry
    // Since AccessControl doesn't let you easily list all members of a role without enumeration,
    // we'll provide a check and add/remove interface, plus an event log aggregator.
    const [checkedAddress, setCheckedAddress] = useState("");
    const [checkedHasRole, setCheckedHasRole] = useState(null);
    const [roleHolders, setRoleHolders] = useState({ admins: [], managers: [] });
    const [isLoadingRoles, setIsLoadingRoles] = useState(false);

    // DANGER MODAL STATE
    const [dangerModal, setDangerModal] = useState({
        isOpen: false,
        title: "",
        description: "",
        confirmWord: "",
        actionType: "",
        onConfirm: null
    });
    const [confirmInput, setConfirmInput] = useState("");
    const [safeProposalConfig, setSafeProposalConfig] = useState({
        isOpen: false,
        title: "",
        proposals: []
    });
    const [infoModal, setInfoModal] = useState({
        isOpen: false,
        title: "",
        message: ""
    });
    const safeMode = isSafeControlledMode(addresses);
    const adminSafeAddress = addresses.ADMIN_SAFE || "";

    const queueSafeProposal = async (title, proposals, details) => {
        setSafeProposalConfig({
            isOpen: true,
            title,
            proposals
        });
        setStatus(`${title} prepared for Safe approval`);
        if (signer) {
            await logAdminActivity(
                await signer.getAddress(),
                "CREATE_SAFE_PROPOSAL",
                details
            );
        }
    };

    useEffect(() => {
        if (signer) {
            fetchSystemState();
            fetchRoleHolders();
        }
    }, [signer]);

    const fetchSystemState = async () => {
        try {
            const provider = signer.provider || new ethers.BrowserProvider(window.ethereum);
            const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(crowdsaleAddr, CrowdsaleABI.abi, provider);
            const [paused, count, state] = await Promise.all([
                contract.paused(),
                contract.getPhaseCount(),
                contract.saleState()
            ]);
            setIsPaused(paused);
            setPhaseCount(Number(count));
            setSaleState(Number(state));
        } catch (error) {
            console.error(error);
        }
    };

    const handleError = (e) => {
        console.error(e);
        if (e.code === "ACTION_REJECTED" || e.code === 4001) {
            setStatus("⚠️ Transaction Cancelled");
        } else {
            setStatus("❌ Error: " + (e.reason || e.message || "Failed"));
        }
    };

    const fetchRoleHolders = async () => {
        setIsLoadingRoles(true);
        try {
            const provider = signer.provider || new ethers.BrowserProvider(window.ethereum);
            const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(crowdsaleAddr, CrowdsaleABI.abi, provider);

            // Standard OpenZeppelin AccessControl Event Signatures
            const grantFilter = contract.filters.RoleGranted();
            const revokeFilter = contract.filters.RoleRevoked();

            // Note: In production with Infura/Alchemy, querying from block 0 might fail if thousands of blocks old. 
            // For a complete audit, an indexer is better. This works for recent blocks/testnets.
            const grants = await contract.queryFilter(grantFilter, 0, 'latest');
            const revokes = await contract.queryFilter(revokeFilter, 0, 'latest');

            // Reconstruct the current active set from the event ledger
            const activeRoles = {
                [DEFAULT_ADMIN_ROLE]: new Set(),
                [MANAGER_ROLE]: new Set()
            };

            grants.forEach(event => {
                const role = event.args[0];
                const account = event.args[1];
                if (activeRoles[role]) activeRoles[role].add(account);
            });

            revokes.forEach(event => {
                const role = event.args[0];
                const account = event.args[1];
                if (activeRoles[role]) activeRoles[role].delete(account);
            });

            // Convert back to arrays for state
            setRoleHolders({
                admins: Array.from(activeRoles[DEFAULT_ADMIN_ROLE]),
                managers: Array.from(activeRoles[MANAGER_ROLE])
            });
        } catch (error) {
            console.error("Could not fetch Role events directly:", error);
            // Non-fatal, just means RPC doesn't support deep historical queries
        } finally {
            setIsLoadingRoles(false);
        }
    };

    // --- EMERGENCY ACTIONS ---
    const togglePause = (pause) => {
        // GUARD: Check if sale is active before allowing pause
        if (pause && phaseCount === 0) {
            setInfoModal({
                isOpen: true,
                title: "Sale Not Active",
                message: "You cannot pause the sale because no phases have been configured yet. Please add a phase in the Crowdsale Panel first."
            });
            return;
        }

        if (pause && saleState > 1) {
            setInfoModal({
                isOpen: true,
                title: "Sale Already Concluded",
                message: "This sale has been finalized. Pausing is no longer applicable."
            });
            return;
        }

        setDangerModal({
            isOpen: true,
            title: pause ? "Pause Smart Contract" : "Resume Smart Contract",
            description: pause
                ? "This will halt token sale activity immediately. Use the dedicated emergency ops wallet only for real incidents."
                : "This will re-enable token sale activity and normal operations.",
            confirmWord: pause ? "PAUSE" : "RESUME",
            actionType: pause ? "pause" : "resume",
            onConfirm: async () => {
                try {
                    setIsProcessing(true); setStatus(pause ? "Pausing sale via emergency wallet..." : "Resuming sale via emergency wallet...");
                    const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
                    const contract = new ethers.Contract(crowdsaleAddr, CrowdsaleABI.abi, signer);
                    const tx = pause ? await contract.pause() : await contract.unpause();
                    await tx.wait();
                    await logAdminActivity(
                        await signer.getAddress(), 
                        pause ? "PAUSE_SYSTEM" : "RESUME_SYSTEM", 
                        pause ? "Emergency paused the crowdsale using the fast pauser wallet" : "Resumed the crowdsale using the fast pauser wallet",
                        tx.hash
                    );
                    setStatus(pause ? "✅ System PAUSED" : "✅ System RESUMED");
                    fetchSystemState();
                } catch (e) { handleError(e); } finally { setIsProcessing(false); }
            }
        });
    };


    const handleEmergencyWithdraw = () => {
        if (safeMode) {
            queueSafeProposal(
                "Withdraw Unsold Tokens",
                [
                    createSafeProposal({
                        title: "Withdraw Unsold Tokens",
                        summary: "Call withdrawUnsoldTokens on the crowdsale. Unsold EIT moves to the treasury safe.",
                        target: addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress,
                        abi: CrowdsaleABI.abi,
                        method: "withdrawUnsoldTokens",
                        args: [],
                        safeAddress: adminSafeAddress,
                        safeLabel: "Admin Safe",
                    })
                ],
                "Prepared Safe proposal to withdraw unsold protocol tokens"
            );
            return;
        }

        setDangerModal({
            isOpen: true,
            title: "Withdraw Unsold Tokens",
            description: "⚠️ DANGER: This will pull all unsold protocol tokens into the configured treasury safe. Ensure the crowdsale is finalized or abandoned.",
            confirmWord: "WITHDRAW",
            actionType: "withdraw",
            onConfirm: async () => {
                try {
                    setIsProcessing(true); setStatus("Withdrawing unsold tokens...");
                    const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
                    const contract = new ethers.Contract(crowdsaleAddr, CrowdsaleABI.abi, signer);
                    const tx = await contract.withdrawUnsoldTokens();
                    await tx.wait();
                    await logAdminActivity(
                        await signer.getAddress(), 
                        "EMERGENCY_WITHDRAW", 
                        "Withdrew unsold protocol tokens to the treasury safe",
                        tx.hash
                    );
                    setStatus("✅ Unsold Tokens Withdrawn.");
                } catch (e) { handleError(e); } finally { setIsProcessing(false); }
            }
        });
    };

    const handlePurgeConsentLogs = () => {
        setDangerModal({
            isOpen: true,
            title: "Purge Old Consent Logs",
            description: "⚠️ REGULATORY ACTION: This will permanently delete all consent logs older than 7 years from the database. This action cannot be undone.",
            confirmWord: "PURGE",
            actionType: "purge",
            onConfirm: async () => {
                try {
                    setIsProcessing(true);
                    setStatus("Purging old consent logs...");
                    
                    const response = await fetch(`${API_URL}/admin/purge-old-consent-logs`, {
                        method: 'DELETE',
                        headers: {
                            'Content-Type': 'application/json',
                            'x-admin-key': adminKey
                        }
                    });

                    const data = await response.json();
                    
                    if (data.success) {
                        await logAdminActivity(
                            await signer.getAddress(),
                            "PURGE_CONSENT_LOGS",
                            `Purged ${data.purged} logs older than 7 years (cutoff: ${data.cutoff})`,
                            "CRITICAL",
                            null, null, null,
                            adminKey
                        );
                        setStatus(`✅ Successfully purged ${data.purged} old logs.`);
                    } else {
                        throw new Error(data.error || "Purge failed");
                    }
                } catch (e) {
                    handleError(e);
                } finally {
                    setIsProcessing(false);
                }
            }
        });
    };

    // --- ROLE MANAGEMENT ---
    const checkRole = async () => {
        if (!ethers.isAddress(checkedAddress)) return showNotification("Invalid Ethereum address.", "danger");
        try {
            setIsProcessing(true); setStatus("Checking Role...");
            const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(crowdsaleAddr, CrowdsaleABI.abi, signer);
            const hasRole = await contract.hasRole(roleSelect, checkedAddress);
            setCheckedHasRole(hasRole);
            setStatus(`Check complete.`);
        } catch (e) { handleError(e); } finally { setIsProcessing(false); }
    };

    const grantRole = async () => {
        if (!ethers.isAddress(roleInput)) return showNotification("Invalid Ethereum address for role grant.", "danger");
        if (safeMode) {
            const roleName = roleSelect === DEFAULT_ADMIN_ROLE ? "DEFAULT_ADMIN_ROLE" : "MANAGER_ROLE";
            queueSafeProposal(
                `Grant ${roleName}`,
                [
                    createSafeProposal({
                        title: `Grant ${roleName}`,
                        summary: `Grant ${roleName} to ${roleInput}.`,
                        target: addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress,
                        abi: CrowdsaleABI.abi,
                        method: "grantRole",
                        args: [roleSelect, roleInput],
                        safeAddress: adminSafeAddress,
                        safeLabel: "Admin Safe",
                    })
                ],
                `Prepared Safe proposal to grant ${roleName} to ${roleInput}`
            );
            return;
        }
        try {
            setIsProcessing(true); setStatus("Granting Role...");
            const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(crowdsaleAddr, CrowdsaleABI.abi, signer);
            const tx = await contract.grantRole(roleSelect, roleInput);
            await tx.wait();
            
            // Format role for readability
            const roleName = roleSelect === DEFAULT_ADMIN_ROLE ? "DEFAULT_ADMIN_ROLE" : "MANAGER_ROLE";
            await logAdminActivity(
                await signer.getAddress(), 
                "GRANT_ROLE", 
                `Granted ${roleName} to ${roleInput}`,
                tx.hash
            );
            
            setStatus("✅ Role Granted.");
            setRoleInput("");
            fetchRoleHolders(); // Refresh list
        } catch (e) { handleError(e); } finally { setIsProcessing(false); }
    };

    const revokeRole = async () => {
        if (!ethers.isAddress(roleInput)) return showNotification("Invalid Ethereum address for role revocation.", "danger");
        if (safeMode) {
            const roleName = roleSelect === DEFAULT_ADMIN_ROLE ? "DEFAULT_ADMIN_ROLE" : "MANAGER_ROLE";
            queueSafeProposal(
                `Revoke ${roleName}`,
                [
                    createSafeProposal({
                        title: `Revoke ${roleName}`,
                        summary: `Revoke ${roleName} from ${roleInput}.`,
                        target: addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress,
                        abi: CrowdsaleABI.abi,
                        method: "revokeRole",
                        args: [roleSelect, roleInput],
                        safeAddress: adminSafeAddress,
                        safeLabel: "Admin Safe",
                    })
                ],
                `Prepared Safe proposal to revoke ${roleName} from ${roleInput}`
            );
            return;
        }
        try {
            setIsProcessing(true); setStatus("Revoking Role...");
            const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(crowdsaleAddr, CrowdsaleABI.abi, signer);
            const tx = await contract.revokeRole(roleSelect, roleInput);
            await tx.wait();

            const roleName = roleSelect === DEFAULT_ADMIN_ROLE ? "DEFAULT_ADMIN_ROLE" : "MANAGER_ROLE";
            await logAdminActivity(
                await signer.getAddress(), 
                "REVOKE_ROLE", 
                `Revoked ${roleName} from ${roleInput}`,
                tx.hash
            );

            setStatus("✅ Role Revoked.");
            setRoleInput("");
            fetchRoleHolders(); // Refresh list
        } catch (e) { handleError(e); } finally { setIsProcessing(false); }
    };

    // --- DANGER MODAL COMPONENT ---
    const DangerModal = () => {
        if (!dangerModal.isOpen) return null;

        const isMatch = confirmInput === dangerModal.confirmWord;

        return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm p-4 animate-fade-in">
                <div className="bg-[#0a0a0a] border-2 border-red-600 rounded-2xl w-full max-w-md overflow-hidden shadow-[0_0_50px_rgba(220,38,38,0.3)]">
                    <div className="bg-red-600/20 p-5 border-b border-red-600/40 flex justify-between items-center relative overflow-hidden">
                        <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')] opacity-10 mix-blend-overlay pointer-events-none"></div>
                        <div className="flex items-center gap-3 text-red-500 font-bold text-lg relative z-10">
                            <ShieldAlert size={28} className="animate-pulse" />
                            {dangerModal.title}
                        </div>
                        <button
                            onClick={() => {
                                setDangerModal({ ...dangerModal, isOpen: false });
                                setConfirmInput("");
                            }}
                            className="text-gray-400 hover:text-white transition-colors relative z-10"
                        >
                            <X size={24} />
                        </button>
                    </div>

                    <div className="p-8 space-y-6">
                        <div className="bg-red-950/30 p-4 rounded-xl border border-red-500/20 flex gap-3 text-red-300">
                            <AlertTriangle size={24} className="shrink-0 text-red-500" />
                            <p className="text-sm font-medium leading-relaxed">{dangerModal.description}</p>
                        </div>

                        <div className="space-y-3">
                            <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest">
                                Type <span className="text-red-500 font-mono select-none">{dangerModal.confirmWord}</span> to confirm
                            </label>
                            <input
                                type="text"
                                className="w-full bg-black/60 border-2 border-red-500/30 rounded-xl p-4 text-white font-mono text-xl text-center focus:border-red-500 focus:outline-none focus:shadow-[0_0_20px_rgba(239,68,68,0.4)] transition-all"
                                placeholder={dangerModal.confirmWord}
                                value={confirmInput}
                                onChange={(e) => setConfirmInput(e.target.value)}
                                autoFocus
                            />
                        </div>

                        <div className="flex gap-4 pt-2">
                            <button
                                onClick={() => {
                                    setDangerModal({ ...dangerModal, isOpen: false });
                                    setConfirmInput("");
                                }}
                                className="flex-1 py-4 px-4 rounded-xl border border-white/10 text-white font-bold hover:bg-white/10 transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                disabled={!isMatch}
                                onClick={() => {
                                    setDangerModal({ ...dangerModal, isOpen: false });
                                    setConfirmInput("");
                                    dangerModal.onConfirm();
                                }}
                                className={`flex-1 py-4 px-4 rounded-xl font-bold flex justify-center items-center gap-2 transition-all duration-300 ${isMatch
                                    ? "bg-red-600 hover:bg-red-500 text-white shadow-[0_0_20px_rgba(220,38,38,0.6)] scale-[1.02]"
                                    : "bg-red-950/50 text-red-500/50 cursor-not-allowed"
                                    }`}
                            >
                                <ShieldAlert size={20} /> EXECUTE
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        );
    };

    const InfoModal = () => {
        if (!infoModal.isOpen) return null;

        return (
            <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-fade-in">
                <div className="bg-[#0f0f0f] border border-white/10 rounded-2xl w-full max-w-sm overflow-hidden shadow-[0_0_40px_rgba(255,255,255,0.05)] transform animate-scale-in">
                    <div className="p-8 text-center space-y-6">
                        <div className="flex justify-center">
                            <div className="bg-accent-blue/20 p-4 rounded-full text-accent-blue border border-accent-blue/20">
                                <AlertTriangle size={32} />
                            </div>
                        </div>
                        
                        <div className="space-y-2">
                            <h3 className="text-xl font-bold text-white font-display uppercase tracking-widest">{infoModal.title}</h3>
                            <p className="text-sm text-gray-400 leading-relaxed px-2">{infoModal.message}</p>
                        </div>

                        <button
                            onClick={() => setInfoModal({ ...infoModal, isOpen: false })}
                            className="w-full py-4 bg-gradient-to-r from-accent-blue to-accent-pink text-white font-bold rounded-xl hover:opacity-90 transition-all shadow-lg active:scale-95"
                        >
                            CLOSE
                        </button>
                    </div>
                </div>
            </div>
        );
    };

    return (
        <div className="space-y-6 animate-fade-in relative z-10 pb-10">
            <DangerModal />
            <InfoModal />
            <SafeProposalModal
                isOpen={safeProposalConfig.isOpen}
                title={safeProposalConfig.title}
                proposals={safeProposalConfig.proposals}
                onClose={() => setSafeProposalConfig({ isOpen: false, title: "", proposals: [] })}
            />

            <div className={`rounded-2xl border px-5 py-4 text-sm ${safeMode ? "border-accent-gold/20 bg-accent-gold/10 text-accent-gold" : "border-accent-blue/20 bg-accent-blue/10 text-accent-blue"}`}>
                <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded-full border border-current/20 px-3 py-1 text-xs font-bold uppercase tracking-widest">
                        {getSafeExecutionLabel(addresses)}
                    </span>
                    <span>
                        {safeMode
                            ? "Refunds, unsold withdrawals, and role changes are prepared as Safe proposals. Pause / resume remains direct for fast response."
                            : "All controls execute directly from the connected signer in this environment."}
                    </span>
                </div>
            </div>

            {/* HERDER METRICS */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">

                {/* EMERGENCY CONTROLS */}
                <div className="glass-panel p-6 border-l-4 border-l-accent-pink lg:col-span-2 shadow-2xl relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none"><ShieldAlert size={120} className="text-white" /></div>
                    <div className="flex items-center gap-3 mb-6 border-b border-white/10 pb-4 relative z-10">
                        <div className="bg-accent-pink/20 p-2 rounded-lg text-accent-pink border border-accent-pink/30"><AlertTriangle size={24} /></div>
                        <div>
                            <h3 className="font-bold font-display text-xl text-white">Emergency Controls</h3>
                            <p className="text-xs text-gray-400">Critical system overrides. Use with extreme caution.</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 relative z-10">
                        {isPaused ? (
                            <button onClick={() => togglePause(false)} disabled= {isProcessing} className="bg-green-500/20 text-green-400 border border-green-500/50 hover:bg-green-500 hover:text-white px-4 py-6 rounded-xl font-bold flex flex-col items-center justify-center gap-2 transition shadow-lg text-sm disabled:opacity-50">
                                <Play size={24} /> RESUME SMART CONTRACT
                            </button>
                        ) : (
                            <button onClick={() => togglePause(true)} disabled= {isProcessing} className="bg-accent-pink/20 text-accent-pink border border-accent-pink/50 hover:bg-accent-pink hover:text-white px-4 py-6 rounded-xl font-bold flex flex-col items-center justify-center gap-2 transition shadow-lg text-sm disabled:opacity-50">
                                <PauseCircle size={24} /> PAUSE SMART CONTRACT
                            </button>
                        )}

                        <div className="bg-blue-500/10 text-blue-400 border border-blue-500/30 px-4 py-6 rounded-xl font-bold flex flex-col items-center justify-center gap-2 shadow-lg text-[10px] text-center uppercase opacity-50">
                            <Shield size={24} /> Non-Refundable Model Active
                        </div>

                        <button onClick={handleEmergencyWithdraw} disabled={isProcessing} className="bg-accent-blue/20 text-accent-blue border border-accent-blue/50 hover:bg-accent-blue hover:text-black px-4 py-6 rounded-xl font-bold flex flex-col items-center justify-center gap-2 transition shadow-lg text-xs disabled:opacity-50 text-center uppercase">
                            <DownloadCloud size={24} /> {safeMode ? "Build Withdraw Proposal" : "Withdraw Unsold Tokens"}
                        </button>

                        <button onClick={handlePurgeConsentLogs} disabled={isProcessing} className="bg-red-950/20 text-red-500 border border-red-500/50 hover:bg-red-500 hover:text-white px-4 py-6 rounded-xl font-bold flex flex-col items-center justify-center gap-2 transition shadow-lg text-xs disabled:opacity-50 text-center uppercase">
                            <ShieldAlert size={24} /> Purge Old Consent Logs
                        </button>
                    </div>
                </div>

                {/* STATUS PANEL */}
                <div className="glass-panel p-6 border-l-4 border-l-green-400">
                    <div className="flex justify-between items-start mb-2">
                        <div className="text-gray-400 text-xs font-bold uppercase tracking-wider">Blockchain Status</div>
                        <Activity className="text-green-400 opacity-50" size={24} />
                    </div>
                    <div className="text-3xl font-display font-bold mt-4 flex items-center gap-3">
                        {isPaused ? (
                            <><div className="w-4 h-4 rounded-full bg-red-500 shadow-[0_0_15px_rgba(239,68,68,0.6)]"></div> <span className="text-red-500">PAUSED</span></>
                        ) : (
                            <><div className="w-4 h-4 rounded-full bg-green-500 animate-pulse shadow-[0_0_15px_rgba(34,197,94,0.6)]"></div> <span className="text-green-500">SECURE & LIVE</span></>
                        )}
                    </div>
                    <div className="text-[10px] text-gray-500 mt-4 font-mono leading-relaxed">
                        System monitors are active. All smart contracts are responding normally. RPC endpoints synchronized.
                    </div>
                </div>
            </div>

            {/* ROLE MANAGEMENT */}
            <div className="glass-panel p-8 border border-white/5">
                <div className="flex items-center gap-3 mb-6 border-b border-white/10 pb-4">
                    <div className="bg-accent-gold/20 p-2 rounded-lg text-accent-gold border border-accent-gold/30"><Key size={24} /></div>
                    <div>
                        <h3 className="font-bold font-display text-xl text-white">Access Control (RBAC)</h3>
                        <p className="text-xs text-gray-400">{safeMode ? "Role changes are prepared for Admin Safe approval." : "Manage Administrator and Operator roles dynamically."}</p>
                    </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">

                    {/* Grant / Revoke */}
                    <div className="space-y-5">
                        <h4 className="text-sm font-bold text-gray-400 uppercase tracking-widest mb-4">Assign / Revoke Roles</h4>
                        <div>
                            <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-2">Target Address</label>
                            <input 
                                className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white font-mono text-sm placeholder-gray-600 focus:outline-none focus:border-accent-blue/50 focus:bg-black/60 focus:shadow-[0_0_15px_rgba(59,130,246,0.1)] transition-all" 
                                placeholder="0x..." 
                                value={roleInput} 
                                onChange={(e) => setRoleInput(e.target.value)} 
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-2">Role To Modify</label>
                            <div className="relative">
                                <select 
                                    className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white text-sm font-medium appearance-none focus:outline-none focus:border-accent-blue/50 focus:bg-black/60 focus:shadow-[0_0_15px_rgba(59,130,246,0.1)] transition-all cursor-pointer pr-10" 
                                    value={roleSelect} 
                                    onChange={(e) => setRoleSelect(e.target.value)}
                                >
                                    <option value={MANAGER_ROLE} className="bg-[#0a0a0c] text-white">MANAGER_ROLE (Operations)</option>
                                    <option value={DEFAULT_ADMIN_ROLE} className="bg-[#0a0a0c] text-white">DEFAULT_ADMIN_ROLE (Superadmin)</option>
                                </select>
                                <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-gray-500">
                                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                                </div>
                            </div>
                        </div>
                        <div className="flex gap-4 pt-2">
                            <button onClick={grantRole} disabled={isProcessing || !roleInput} className="bg-green-500/10 text-green-400 border border-green-500/30 hover:bg-green-500 hover:text-white hover:shadow-[0_0_20px_rgba(34,197,94,0.3)] px-6 py-3.5 rounded-xl font-bold transition-all duration-300 flex-1 disabled:opacity-40 disabled:cursor-not-allowed text-sm">
                                {safeMode ? "Build Grant Proposal" : "Grant Role"}
                            </button>
                            <button onClick={revokeRole} disabled={isProcessing || !roleInput} className="bg-red-500/10 text-red-500 border border-red-500/30 hover:bg-red-500 hover:text-white hover:shadow-[0_0_20px_rgba(239,68,68,0.3)] px-6 py-3.5 rounded-xl font-bold transition-all duration-300 flex-1 disabled:opacity-40 disabled:cursor-not-allowed text-sm">
                                {safeMode ? "Build Revoke Proposal" : "Revoke Role"}
                            </button>
                        </div>
                    </div>

                    {/* Check Role */}
                    <div className="bg-black/30 p-6 rounded-2xl border border-white/5 shadow-inner">
                        <h4 className="text-sm font-bold text-gray-400 uppercase tracking-widest mb-5 flex items-center gap-2"><Users size={16} className="text-accent-blue" /> Verify Access</h4>
                        <div className="space-y-5">
                            <div>
                                <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-2">Wallet to Verify</label>
                                <input 
                                    className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white font-mono text-sm placeholder-gray-600 focus:outline-none focus:border-accent-blue/50 focus:bg-black/60 focus:shadow-[0_0_15px_rgba(59,130,246,0.1)] transition-all" 
                                    placeholder="0x..." 
                                    value={checkedAddress} 
                                    onChange={(e) => setCheckedAddress(e.target.value)} 
                                />
                            </div>
                            <button onClick={checkRole} disabled={isProcessing || !checkedAddress} className="w-full bg-white/5 text-white border border-white/10 hover:bg-white/10 hover:border-white/20 hover:shadow-[0_0_15px_rgba(255,255,255,0.05)] px-6 py-3.5 rounded-xl font-bold transition-all duration-300 disabled:opacity-40 disabled:cursor-not-allowed text-sm">
                                Check Privileges
                            </button>

                            {checkedHasRole !== null && (
                                <div className={`p-4 rounded-xl font-bold text-center text-sm border ${checkedHasRole ? "bg-green-500/10 text-green-400 border-green-500/20 shadow-[0_0_15px_rgba(34,197,94,0.1)]" : "bg-red-500/10 text-red-400 border-red-500/20 shadow-[0_0_15px_rgba(239,68,68,0.1)]"}`}>
                                    {checkedHasRole ? "✅ ADDRESS HAS ROLE" : "❌ ADDRESS DOES NOT HAVE ROLE"}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* ACTIVE ROLE HOLDERS (ON-CHAIN READ) */}
            <div className="glass-panel p-8 border border-white/5 relative overflow-hidden">
                <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none text-accent-gold"><Users size={150} /></div>
                <div className="flex items-center gap-3 mb-6 border-b border-white/10 pb-4 relative z-10">
                    <div className="bg-white/10 p-2 rounded-lg text-white border border-white/20"><Shield size={24} /></div>
                    <div className="flex-1">
                        <h3 className="font-bold font-display text-xl text-white">Current Governance Architecture</h3>
                        <p className="text-xs text-gray-400">Live reflection of the Smart Contract's Access Control lists.</p>
                    </div>
                    <button
                        onClick={fetchRoleHolders}
                        disabled={isLoadingRoles}
                        className="bg-black/30 text-gray-400 px-3 py-1.5 rounded-lg border border-white/10 hover:text-white transition-colors flex items-center gap-2 text-xs"
                    >
                        {isLoadingRoles ? "Syncing..." : "Sync State"}
                    </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 relative z-10">
                    {/* Admins */}
                    <div className="bg-[#111] border border-white/10 rounded-xl p-5 shadow-inner">
                        <h4 className="flex items-center justify-between text-xs font-bold text-accent-gold uppercase tracking-widest mb-4 border-b border-white/10 pb-2">
                            <span>Super Administrators</span>
                            <span className="bg-accent-gold/20 px-2 py-0.5 rounded text-[10px]">{roleHolders.admins.length} Holders</span>
                        </h4>
                        <div className="space-y-2 max-h-[200px] overflow-y-auto custom-scrollbar pr-2">
                            {roleHolders.admins.length > 0 ? (
                                roleHolders.admins.map((addr, idx) => (
                                    <div key={idx} className="bg-black/40 border border-white/5 p-3 rounded-lg font-mono text-sm text-gray-300 flex flex-col gap-2 group hover:border-accent-gold/30 transition-colors">
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-2 font-bold text-white">
                                                <div className="w-2 h-2 rounded-full bg-accent-gold animate-pulse shadow-[0_0_8px_rgba(245,158,11,0.5)]"></div>
                                                {addr}
                                            </div>
                                        </div>

                                        <div className="flex flex-col gap-1 mt-1">
                                            <div className="flex items-center gap-2 text-[10px]">
                                                <span className="text-gray-500 uppercase tracking-widest font-bold">Role:</span>
                                                <span className="bg-accent-gold/10 text-accent-gold border border-accent-gold/20 px-1.5 py-0.5 rounded">DEFAULT_ADMIN_ROLE</span>
                                            </div>
                                            <div className="flex items-baseline gap-2 text-[10px]">
                                                <span className="text-gray-500 uppercase tracking-widest font-bold">Permissions:</span>
                                                <span className="text-gray-400">Pause / Withdraw / Grant Roles</span>
                                            </div>
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <div className="text-gray-500 text-xs italic p-4 text-center border border-dashed border-white/10 rounded-lg">Syncing... (or RPC rate limited)</div>
                            )}
                        </div>
                    </div>

                    {/* Managers */}
                    <div className="bg-[#111] border border-white/10 rounded-xl p-5 shadow-inner">
                        <h4 className="flex items-center justify-between text-xs font-bold text-accent-blue uppercase tracking-widest mb-4 border-b border-white/10 pb-2">
                            <span>Operations Managers</span>
                            <span className="bg-accent-blue/20 px-2 py-0.5 rounded text-[10px]">{roleHolders.managers.length} Holders</span>
                        </h4>
                        <div className="space-y-2 max-h-[200px] overflow-y-auto custom-scrollbar pr-2">
                            {roleHolders.managers.length > 0 ? (
                                roleHolders.managers.map((addr, idx) => (
                                    <div key={idx} className="bg-black/40 border border-white/5 p-3 rounded-lg font-mono text-sm text-gray-300 flex flex-col gap-2 group hover:border-accent-blue/30 transition-colors">
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-2 font-bold text-white">
                                                <div className="w-2 h-2 rounded-full bg-accent-blue opacity-50"></div>
                                                {addr}
                                            </div>
                                        </div>

                                        <div className="flex flex-col gap-1 mt-1">
                                            <div className="flex items-center gap-2 text-[10px]">
                                                <span className="text-gray-500 uppercase tracking-widest font-bold">Role:</span>
                                                <span className="bg-accent-blue/10 text-accent-blue border border-accent-blue/20 px-1.5 py-0.5 rounded">MANAGER_ROLE</span>
                                            </div>
                                            <div className="flex items-baseline gap-2 text-[10px]">
                                                <span className="text-gray-500 uppercase tracking-widest font-bold">Permissions:</span>
                                                <span className="text-gray-400">Distribute Tokens / Management</span>
                                            </div>
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <div className="text-gray-500 text-xs italic p-4 text-center border border-dashed border-white/10 rounded-lg">No Managers configured.</div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default SystemControlsPanel;
