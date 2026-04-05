import React, { useState, useEffect } from 'react';
import { ethers } from 'ethers';
import { ShieldAlert, Coins, ListPlus, XCircle, AlertTriangle, Play, RefreshCw, X, Shield, Activity, Clock, Trash2, ArrowRight } from 'lucide-react';
import CrowdsaleABI from '../EITCrowdsale.json';
import fallbackConfig from '../frontend-config.json';
import { logAdminActivity } from '../utils/logger';
import SafeProposalModal from './SafeProposalModal';
import { createSafeProposal, getSafeExecutionLabel, isSafeControlledMode } from '../utils/safeExecution';
import { MULTICHAIN_CONFIG } from '../multichain-config';

const ERC20_ABI = [
    "function balanceOf(address account) view returns (uint256)",
    "function symbol() view returns (string)"
];

const TokenProposalsPanel = ({ signer, addresses, nativeTokenSymbol, connectedChainId, setStatus, isProcessing, setIsProcessing, adminKey, showNotification }) => {
    const [proposals, setProposals] = useState([]);
    const [activeTokens, setActiveTokens] = useState([]);
    const [isLoadingData, setIsLoadingData] = useState(false);

    // Form states
    const [proposalType, setProposalType] = useState("stable"); // stable, volatile, oracle
    const [tokenAddress, setTokenAddress] = useState("");
    const [tokenDecimals, setTokenDecimals] = useState("6");
    const [oracleAddress, setOracleAddress] = useState("");

    // Danger Modal & Safe Proposal Modal
    const [dangerModal, setDangerModal] = useState({
        isOpen: false, title: "", description: "", confirmWord: "", actionType: "", proposalId: "", tokenAddr: "", onConfirm: null
    });
    const [confirmInput, setConfirmInput] = useState("");
    const [safeProposalConfig, setSafeProposalConfig] = useState({
        isOpen: false, title: "", proposals: []
    });

    const safeMode = isSafeControlledMode(addresses);
    const adminSafeAddress = addresses.ADMIN_SAFE || "";

    useEffect(() => {
        // Sync when either the signer or addresses prop updates
        if (signer && addresses?.CROWDSALE) {
            console.log("[TokenQueue] lifecycle trigger: addresses or signer updated.");
            fetchSystemState();
        }
    }, [signer, addresses?.CROWDSALE, connectedChainId]);

    const queueSafeProposal = async (title, proposals, details) => {
        setSafeProposalConfig({
            isOpen: true,
            title,
            proposals
        });
        setStatus(`${title} prepared for Safe approval`);
        if (signer) {
            await logAdminActivity(await signer.getAddress(), "CREATE_SAFE_PROPOSAL", details);
        }
    };

    const handleError = (e) => {
        console.error(e);
        const reason = e.reason || e.shortMessage || e.message || "Failed";
        if (e.code === "ACTION_REJECTED" || e.code === 4001) {
            if (showNotification) showNotification("⚠️ Transaction Cancelled", "warning");
            setStatus("⚠️ Transaction Cancelled");
        } else {
            if (showNotification) showNotification(`❌ Error: ${reason}`, "danger");
            setStatus(`❌ Error: ${reason}`);
        }
    };

    const formatTime = (seconds) => {
        if (seconds <= 0) return "Ready";
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        return `${h}h ${m}m`;
    };

    const fetchSystemState = async () => {
        if (!signer) return;
        setIsLoadingData(true);
        setStatus("Deep Investigation: Pulling proposals from blockchain...");
        
        try {
            // Priority 1: User's signer provider (MetaMask)
            // Priority 2: Public high-availability Amoy RPC Bridge
            let provider = signer.provider || new ethers.BrowserProvider(window.ethereum);
            const crdAddr = (addresses?.CROWDSALE && addresses.CROWDSALE.startsWith('0x')) ? addresses.CROWDSALE : fallbackConfig.CROWDSALE;
            const startBlock = Number(addresses?.DEPLOYMENT_BLOCK || fallbackConfig.DEPLOYMENT_BLOCK || 36134487);
            
            let latestBlock;
            try {
                latestBlock = await provider.getBlockNumber();
            } catch (e) {
                console.warn("[TokenQueue] MetaMask provider failing, switching to RPC Bridge...");
                provider = new ethers.JsonRpcProvider("https://rpc-amoy.polygon.technology");
                latestBlock = await provider.getBlockNumber();
            }
            
            console.log(`[TokenQueue] Syncing: ${crdAddr} | Range: ${startBlock} to ${latestBlock}`);
            const contract = new ethers.Contract(crdAddr, CrowdsaleABI.abi, provider);
            const filter = contract.filters.TokenProposed();
            
            // Refined chunked fetcher
            const fetchEventsInChunks = async (from, to, currentProvider) => {
                const CHUNK_SIZE = 1000;
                let allEvents = [];
                let currentFrom = from;
                
                while (currentFrom <= to) {
                    const currentTo = Math.min(currentFrom + CHUNK_SIZE, to);
                    try {
                        console.log(`[TokenQueue] Scanning ${currentFrom} -> ${currentTo}...`);
                        const chunk = await contract.queryFilter(filter, currentFrom, currentTo);
                        if (chunk.length > 0) allEvents = [...allEvents, ...chunk];
                    } catch (e) {
                        console.warn(`[TokenQueue] RPC Chunk error, trying one more time...`);
                        try {
                            const retryChunk = await contract.queryFilter(filter, currentFrom, currentTo);
                            if (retryChunk.length > 0) allEvents = [...allEvents, ...retryChunk];
                        } catch (inner) {}
                    }
                    currentFrom = currentTo + 1;
                }
                return allEvents;
            };

            let events = await fetchEventsInChunks(startBlock, latestBlock, provider);
            
            // Emergency Recovery: If primary connection returns zero, force a bridge scan
            if (events.length === 0 && provider instanceof ethers.BrowserProvider) {
                console.log("[TokenQueue] Secondary Investigations: Bridging to public RPC...");
                const bridgeProvider = new ethers.JsonRpcProvider("https://polygon-amoy.drpc.org");
                const bridgeContract = new ethers.Contract(crdAddr, CrowdsaleABI.abi, bridgeProvider);
                events = await bridgeContract.queryFilter(filter, startBlock, latestBlock);
            }

            console.log(`[TokenQueue] INVESTIGATION COMPLETE. Found ${events.length} total events.`);

            const pLoaded = [];
            for (let e of events) {
                const args = e.args;
                if (!args || !args.proposalId) continue;
                
                const pId = args.proposalId;
                const pTypeEnum = args.proposalType;
                const pTypeStr = pTypeEnum === 0n ? "Add Stablecoin" : pTypeEnum === 1n ? "Add Volatile" : "Update Oracle";
                
                try {
                    const pInfo = await contract.getProposal(pId);
                    let timeRemaining = 0n;
                    try {
                        timeRemaining = await contract.proposalTimeRemaining(pId);
                    } catch(e) {}

                    let isExecutable = false;
                    if (!pInfo.executed && !pInfo.cancelled && Date.now() >= Number(pInfo.executableAt) * 1000) {
                        isExecutable = true;
                    }

                    pLoaded.push({
                        proposalId: pId,
                        type: pTypeStr,
                        typeEnum: pTypeEnum,
                        tokenAddr: pInfo.tokenAddr,
                        decimals: pInfo.decimals,
                        oracleAddr: pInfo.oracleAddr,
                        executableAt: new Date(Number(pInfo.executableAt) * 1000).toLocaleString(),
                        timeRemainingStr: Number(timeRemaining) > 0 ? formatTime(Number(timeRemaining)) + "" : "Mature",
                        isReady: isExecutable,
                        executed: pInfo.executed,
                        cancelled: pInfo.cancelled,
                        proposedBy: args.proposedBy
                    });
                } catch (err) {
                    console.error(`[TokenQueue] Detail fetch failed for ${pId}:`, err);
                }
            }
            setProposals(pLoaded.reverse());

            // Registration Check
            const regCount = await contract.paymentTokenCount();
            console.log(`[TokenQueue] Registry confirmed: ${regCount} tokens active.`);
            const tokenSet = new Set();
            for (let i = 0; i < Number(regCount); i++) {
                try { tokenSet.add(await contract.tokenList(i)); } catch(e) {}
            }

            const tLoaded = [];
            
            // --- INJECT ALL 3 MULTI-CHAIN NATIVE TOKENS ---
            const multiNetworks = [
                { id: 80002, rpc: "https://rpc-amoy.polygon.technology", symbol: "POL", name: "Polygon" },
                { id: 84532, rpc: "https://sepolia.base.org", symbol: "ETH", name: "Base" },
                { id: 421614, rpc: "https://sepolia-rollup.arbitrum.io/rpc", symbol: "ETH", name: "Arbitrum" }
            ];

            for (const net of multiNetworks) {
                try {
                    const fallbackProvider = new ethers.JsonRpcProvider(net.rpc);
                    const netConfig = MULTICHAIN_CONFIG[net.id] || {};
                    const fallbackCrdAddr = netConfig.addresses?.CROWDSALE || ethers.ZeroAddress;
                    
                    let bal = "0";
                    if (fallbackCrdAddr !== ethers.ZeroAddress) {
                        try {
                            const rawBal = await fallbackProvider.getBalance(fallbackCrdAddr);
                            bal = parseFloat(ethers.formatEther(rawBal)).toLocaleString(undefined, { maximumFractionDigits: 4 });
                        } catch(e) {}
                    }

                    tLoaded.push({
                        address: "NATIVE_NETWORK_TOKEN",
                        accepted: true,
                        decimals: 18,
                        type: "NATIVE",
                        balance: bal,
                        symbol: `${net.symbol} (${net.name})`,
                        isCore: true // To identify as non-removable
                    });
                } catch(e) { 
                    console.warn(`Failed to fetch native for ${net.name}`, e); 
                    // Fallback injection if RPC totally fails so it still shows the UI card
                    tLoaded.push({
                        address: "NATIVE_NETWORK_TOKEN",
                        accepted: true,
                        decimals: 18,
                        type: "NATIVE",
                        balance: "0",
                        symbol: `${net.symbol} (${net.name})`,
                        isCore: true
                    });
                }
            }

            for (const tokenAddr of Array.from(tokenSet)) {
                if (!tokenAddr || tokenAddr === ethers.ZeroAddress) continue;
                
                const config = await contract.tokenRegistry(tokenAddr);
                if (config.decimals === 0) continue; // Not in registry

                const tkContract = new ethers.Contract(tokenAddr, ERC20_ABI, provider);
                let bal = "0", sym = "???";
                try {
                    sym = await tkContract.symbol();
                    
                    // UI Override for specifically deployed mock tokens on Amoy
                    if (tokenAddr.toLowerCase() === '0x3e6f4632c78ed5205e14b3669ae1acb75f2f254c') sym = 'USDC';
                    if (tokenAddr.toLowerCase() === '0x88e2fcc2b3ccf3b47e4f5344132b766e50e8a331') sym = 'USDT';

                    const crdAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
                    const rawBal = await tkContract.balanceOf(crdAddr);
                    bal = ethers.formatUnits(rawBal, config.decimals);
                } catch(e) {}
                
                tLoaded.push({
                    address: tokenAddr,
                    accepted: config.accepted,
                    decimals: config.decimals,
                    type: config.tokenType === 0n ? "STABLE" : "VOLATILE",
                    balance: parseFloat(bal).toLocaleString(undefined, { maximumFractionDigits: 4 }),
                    symbol: sym
                });
            }
            setActiveTokens(tLoaded);
            setStatus("✅ State Synced");
        } catch (error) {
            handleError(error);
        } finally {
            setIsLoadingData(false);
        }
    };

    // --- PROPOSAL CREATION (Hot Wallet / PROPOSER_ROLE) ---
    const submitProposal = async () => {
        if (!ethers.isAddress(tokenAddress)) return showNotification("Invalid Token Address", "danger");
        if (proposalType !== "stable" && !ethers.isAddress(oracleAddress)) return showNotification("Invalid Oracle Address", "danger");

        try {
            setIsProcessing(true);
            setStatus("Submitting Proposal...");
            const crdAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(crdAddr, CrowdsaleABI.abi, signer);
            
            let tx;
            if (proposalType === "stable") {
                tx = await contract.proposeStablecoin(tokenAddress, parseInt(tokenDecimals));
            } else if (proposalType === "volatile") {
                tx = await contract.proposeVolatileToken(tokenAddress, parseInt(tokenDecimals), oracleAddress);
            } else if (proposalType === "oracle") {
                tx = await contract.proposePriceFeedUpdate(tokenAddress, oracleAddress);
            }
            
            await tx.wait();
            await logAdminActivity(
                await signer.getAddress(),
                "CREATE_TOKEN_PROPOSAL",
                `Proposed ${proposalType} for token ${tokenAddress}`,
                tx.hash
            );
            if (showNotification) showNotification("✅ Proposal Submitted! 48h timelock started.", "success");
            setStatus("✅ Proposal Submitted! 48h timelock started.");
            
            // reset form
            setTokenAddress(""); setTokenDecimals("6"); setOracleAddress("");
            fetchSystemState();
        } catch (error) {
            handleError(error);
        } finally {
            setIsProcessing(false);
        }
    };

    // --- EXECUTE PROPOSAL (DEFAULT_ADMIN_ROLE / Safe) ---
    const executeProposal = async (pId) => {
        if (safeMode) {
            queueSafeProposal(
                "Execute Token Proposal",
                [
                    createSafeProposal({
                        title: "Execute Token Proposal",
                        summary: "Confirm and enact a mature token governance proposal.",
                        target: addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress,
                        abi: CrowdsaleABI.abi,
                        method: "executeTokenProposal",
                        args: [pId],
                        safeAddress: adminSafeAddress,
                        safeLabel: "Admin Safe",
                    })
                ],
                `Prepared Safe transaction to execute proposal ${pId}`
            );
            return;
        }

        try {
            setIsProcessing(true); setStatus("Executing Proposal...");
            const crdAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(crdAddr, CrowdsaleABI.abi, signer);
            const tx = await contract.executeTokenProposal(pId);
            await tx.wait();
            await logAdminActivity(
                await signer.getAddress(), "EXECUTE_PROPOSAL", `Executed token proposal ${pId}`, tx.hash
            );
            setStatus("✅ Proposal Executed.");
            fetchSystemState();
        } catch (e) { handleError(e); } finally { setIsProcessing(false); }
    };

    // --- CANCEL PROPOSAL (Any Proposer or Admin) ---
    const cancelProposal = async (pId) => {
        try {
            setIsProcessing(true); setStatus("Cancelling Proposal...");
            const crdAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(crdAddr, CrowdsaleABI.abi, signer);
            const tx = await contract.cancelProposal(pId);
            await tx.wait();
            await logAdminActivity(
                await signer.getAddress(), "CANCEL_PROPOSAL", `Cancelled token proposal ${pId}`, tx.hash
            );
            setStatus("✅ Proposal Cancelled.");
            fetchSystemState();
        } catch (e) { handleError(e); } finally { setIsProcessing(false); }
    };

    // --- DISABLE TOKEN (Emergency / IMMEDIATELY via Admin Safe) ---
    const handleDisableToken = (tokenInfo) => {
        setDangerModal({
            isOpen: true,
            title: "Disable Payment Token",
            description: `⚠️ IMMEDIATE ACTION: Disabling ${tokenInfo.symbol} (${tokenInfo.address}). This immediately stops purchases with this token. Current crowdsale balance remains safu.`,
            confirmWord: "DISABLE",
            actionType: "disable",
            tokenAddr: tokenInfo.address,
            onConfirm: async () => {
                if (safeMode) {
                    queueSafeProposal(
                        "Disable Payment Token",
                        [
                            createSafeProposal({
                                title: `Disable ${tokenInfo.symbol}`,
                                summary: `Call removePaymentToken immediately disables this token from the ICO.`,
                                target: addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress,
                                abi: CrowdsaleABI.abi,
                                method: "removePaymentToken",
                                args: [tokenInfo.address],
                                safeAddress: adminSafeAddress,
                                safeLabel: "Admin Safe",
                            })
                        ],
                        `Prepared Safe emergency proposal to disable ${tokenInfo.symbol}`
                    );
                    return;
                }
        
                try {
                    setIsProcessing(true); setStatus(`Disabling ${tokenInfo.symbol}...`);
                    const crdAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
                    const contract = new ethers.Contract(crdAddr, CrowdsaleABI.abi, signer);
                    const tx = await contract.removePaymentToken(tokenInfo.address);
                    await tx.wait();
                    await logAdminActivity(
                        await signer.getAddress(), "DISABLE_TOKEN", `Emergency disabled token ${tokenInfo.address}`, tx.hash, "CRITICAL"
                    );
                    setStatus(`✅ Token ${tokenInfo.symbol} disabled.`);
                    fetchSystemState();
                } catch (e) { handleError(e); } finally { setIsProcessing(false); }
            }
        });
    };

    const DangerModal = () => {
        if (!dangerModal.isOpen) return null;
        const isMatch = confirmInput === dangerModal.confirmWord;

        return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-sm p-4 animate-fade-in">
                <div className="bg-[#0a0a0a] border-2 border-red-600 rounded-2xl w-full max-w-md overflow-hidden shadow-[0_0_50px_rgba(220,38,38,0.3)]">
                    <div className="bg-red-600/20 p-5 border-b border-red-600/40 flex justify-between items-center relative">
                        <div className="flex items-center gap-3 text-red-500 font-bold text-lg">
                            <ShieldAlert size={28} className="animate-pulse" />
                            {dangerModal.title}
                        </div>
                        <button onClick={() => { setDangerModal({ ...dangerModal, isOpen: false }); setConfirmInput(""); }} className="text-gray-400 hover:text-white transition-colors">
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
                                className="w-full bg-black/60 border-2 border-red-500/30 rounded-xl p-4 text-white font-mono text-xl text-center focus:border-red-500 focus:outline-none transition-all"
                                placeholder={dangerModal.confirmWord}
                                value={confirmInput}
                                onChange={(e) => setConfirmInput(e.target.value)}
                                autoFocus
                            />
                        </div>

                        <div className="flex gap-4 pt-2">
                            <button onClick={() => { setDangerModal({ ...dangerModal, isOpen: false }); setConfirmInput(""); }} className="flex-1 py-4 px-4 rounded-xl border border-white/10 text-white font-bold hover:bg-white/10 transition-colors">
                                Cancel
                            </button>
                            <button disabled={!isMatch} onClick={() => { setDangerModal({ ...dangerModal, isOpen: false }); setConfirmInput(""); dangerModal.onConfirm(); }} className={`flex-1 py-4 px-4 rounded-xl font-bold flex justify-center items-center gap-2 transition-all ${isMatch ? "bg-red-600 hover:bg-red-500 text-white shadow-[0_0_20px_rgba(220,38,38,0.6)] scale-[1.02]" : "bg-red-950/50 text-red-500/50 cursor-not-allowed" }`}>
                                <ShieldAlert size={20} /> COMMAND
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        );
    };

    return (
        <div className="space-y-6 animate-fade-in relative z-10 pb-10">
            <DangerModal />
            <SafeProposalModal isOpen={safeProposalConfig.isOpen} title={safeProposalConfig.title} proposals={safeProposalConfig.proposals} onClose={() => setSafeProposalConfig({ isOpen: false, title: "", proposals: [] })} />

            {/* HEADER ALERTS */}
            <div className={`rounded-2xl border px-5 py-4 text-sm ${safeMode ? "border-accent-gold/20 bg-accent-gold/10 text-accent-gold" : "border-indigo-500/20 bg-indigo-500/10 text-indigo-400"}`}>
                <div className="flex items-center gap-3">
                    <span className="rounded-full border border-current/20 px-3 py-1 text-xs font-bold uppercase tracking-widest">
                        {getSafeExecutionLabel(addresses)}
                    </span>
                    <span>All token additions feature a mandatory 48-hour timelock. Only the Gnosis Safe can enact execution.</span>
                </div>
            </div>

            <div className="flex flex-col xl:flex-row gap-6">
                
                {/* LEFT COL: SUBMIT PROPOSALS & PENDING QUEUE */}
                <div className="flex-1 space-y-6">
                    {/* PROPOSE NEW TOKEN */}
                    <div className="glass-panel p-6 border-l-4 border-l-indigo-500">
                        <div className="flex items-center justify-between mb-6 border-b border-white/10 pb-4">
                            <div className="flex items-center gap-3">
                                <div className="bg-indigo-500/20 p-2 rounded-lg text-indigo-400 border border-indigo-500/30">
                                    <ListPlus size={24} />
                                </div>
                                <div>
                                    <h3 className="font-bold font-display text-xl text-white">Create Proposal</h3>
                                    <p className="text-xs text-gray-400">Add or modify tokens (PROPOSER_ROLE req.)</p>
                                </div>
                            </div>
                        </div>

                        <div className="space-y-5">
                            <div>
                                <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-3">Governance Action Type</label>
                                <div className="grid grid-cols-3 gap-2">
                                    {["stable", "volatile", "oracle"].map((t) => (
                                        <button
                                            key={t}
                                            onClick={() => setProposalType(t)}
                                            className={`py-2 px-3 rounded-lg text-xs font-bold uppercase transition ${proposalType === t ? "bg-indigo-500 text-white border-2 border-indigo-400 shadow-[0_0_15px_rgba(99,102,241,0.4)]" : "bg-black/40 border border-white/10 text-gray-400 hover:text-white"}`}
                                        >
                                            {t === "stable" ? "Add Stablecoin" : t === "volatile" ? "Add Volatile" : "Update Oracle"}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div>
                                <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-1">ERC-20 Token Address</label>
                                <input 
                                    className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white font-mono text-sm placeholder-gray-600 focus:outline-none focus:border-indigo-500/50 focus:bg-black/60 focus:shadow-[0_0_15px_rgba(99,102,241,0.1)] transition-all" 
                                    placeholder="0x..." 
                                    value={tokenAddress} onChange={(e) => setTokenAddress(e.target.value)} 
                                />
                            </div>

                            {proposalType !== "oracle" && (
                                <div>
                                    <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-1">Token Decimals</label>
                                    <input 
                                        type="text"
                                        className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white font-mono text-sm placeholder-gray-600 focus:outline-none focus:border-indigo-500/50 focus:bg-black/60 transition-all" 
                                        placeholder="e.g. 6 or 18" 
                                        value={tokenDecimals} onChange={(e) => setTokenDecimals(e.target.value)} 
                                    />
                                </div>
                            )}

                            {proposalType !== "stable" && (
                                <div>
                                    <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-1">Chainlink Oracle Address</label>
                                    <input 
                                        className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white font-mono text-sm placeholder-gray-600 focus:outline-none focus:border-indigo-500/50 focus:bg-black/60 transition-all" 
                                        placeholder="0x..." 
                                        value={oracleAddress} onChange={(e) => setOracleAddress(e.target.value)} 
                                    />
                                </div>
                            )}

                            <button onClick={submitProposal} disabled={isProcessing || !tokenAddress} className="w-full bg-indigo-500 border border-indigo-400 hover:brightness-110 text-white px-6 py-4 rounded-xl font-bold flex justify-center items-center gap-2 transition shadow-lg text-sm disabled:opacity-50">
                                <ShieldAlert size={18} /> 
                                {proposalType === "stable" ? "PROPOSE NEW STABLECOIN" : 
                                 proposalType === "volatile" ? "PROPOSE VOLATILE TOKEN" : 
                                 "SUBMIT ORACLE UPDATE"}
                                <span className="text-[10px] opacity-70 ml-2">(TIMELOCKED)</span>
                            </button>
                        </div>
                    </div>

                    {/* PROPOSAL QUEUE */}
                    <div className="glass-panel p-6 border border-white/5 relative">
                        <div className="flex items-center justify-between mb-4 border-b border-white/10 pb-4">
                            <div>
                                <h3 className="font-bold uppercase tracking-widest flex items-center gap-2 text-indigo-400">
                                    <Clock size={18} /> Governance Queue
                                </h3>
                                <div className="text-[9px] text-gray-500 font-mono mt-1">
                                    Target: {addresses?.CROWDSALE?.substring(0,12)}... | Block: {addresses?.DEPLOYMENT_BLOCK || "0"}
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <button 
                                    onClick={() => fetchSystemState()} 
                                    disabled={isLoadingData} 
                                    className="bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-400 px-2 py-1 rounded text-[10px] font-bold border border-indigo-500/20 transition"
                                    title="Deep scan last 50,000 blocks"
                                >
                                    Deep Sync
                                </button>
                                <button onClick={() => fetchSystemState()} disabled={isLoadingData} className="text-gray-400 hover:text-white p-2">
                                    <RefreshCw size={16} className={`${isLoadingData ? "animate-spin" : ""}`} />
                                </button>
                            </div>
                        </div>

                        <div className="space-y-4 max-h-[500px] overflow-y-auto custom-scrollbar pr-2">
                            {proposals.length === 0 ? (
                                <div className="text-center p-8 bg-black/30 rounded-xl border border-dashed border-white/10 text-gray-500 text-sm">
                                    No governance proposals tracked in recent blocks.
                                </div>
                            ) : (
                                proposals.map((p) => (
                                    <div key={p.proposalId} className={`p-4 rounded-xl border ${p.executed ? "bg-green-500/5 border-green-500/20" : p.cancelled ? "bg-red-500/5 border-red-500/20" : "bg-indigo-500/10 border-indigo-500/30"} flex flex-col gap-3 transition-colors`}>
                                        <div className="flex justify-between items-start">
                                            <div>
                                                <div className="flex items-center gap-2">
                                                    <span className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase ${p.executed ? "bg-green-500/20 text-green-400" : p.cancelled ? "bg-red-500/20 text-red-500" : "bg-indigo-500/20 text-indigo-400"}`}>
                                                        {p.executed ? "EXECUTED" : p.cancelled ? "CANCELLED" : p.isReady ? "READY" : "TIMELOCKED"}
                                                    </span>
                                                    <span className="text-sm font-bold text-white">{p.type}</span>
                                                </div>
                                                <div className="text-[10px] text-gray-500 font-mono mt-1 break-all pr-4">ID: {p.proposalId.substring(0, 15)}...</div>
                                            </div>
                                            <div className="text-right">
                                                {!p.executed && !p.cancelled && (
                                                    <div className="text-xs font-mono font-bold text-gray-300 bg-black/50 px-2 py-1 rounded inline-block">
                                                        {p.isReady ? "Ready to execute" : p.timeRemainingStr}
                                                    </div>
                                                )}
                                                <div className="text-[10px] text-gray-500 mt-1">Unlock: {p.executableAt}</div>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2 text-xs font-mono bg-black/40 p-2 rounded-lg">
                                            <div className="flex flex-col"><span className="text-gray-500">Token</span> <span className="text-gray-300 truncate" title={p.tokenAddr}>{p.tokenAddr.substring(0, 6)}...{p.tokenAddr.slice(-4)}</span></div>
                                            {(p.typeEnum === 1n || p.typeEnum === 2n) && (
                                                <div className="flex flex-col"><span className="text-gray-500">Oracle</span> <span className="text-gray-300 truncate" title={p.oracleAddr}>{p.oracleAddr.substring(0,6)}...{p.oracleAddr.slice(-4)}</span></div>
                                            )}
                                        </div>

                                        {!p.executed && !p.cancelled && (
                                            <div className="flex gap-2 mt-2 pt-2 border-t border-white/5">
                                                {p.isReady ? (
                                                    <button onClick={() => executeProposal(p.proposalId)} className="flex-1 bg-green-500/10 hover:bg-green-500 text-green-400 hover:text-white border border-green-500/30 py-2 rounded font-bold text-xs flex items-center justify-center gap-1 transition">
                                                        <Play size={14} /> Execute (Safe)
                                                    </button>
                                                ) : (
                                                    <button disabled className="flex-1 bg-white/5 text-gray-500 py-2 rounded font-bold text-xs flex items-center justify-center cursor-not-allowed">
                                                        <span>Timelocked</span>
                                                    </button>
                                                )}
                                                <button 
                                                    onClick={() => cancelProposal(p.proposalId)} 
                                                    className="bg-red-500/10 hover:bg-red-500 text-red-500 hover:text-white border border-red-500/30 px-4 py-2 rounded font-bold transition text-[11px] uppercase tracking-wider flex items-center justify-center gap-2"
                                                >
                                                    <XCircle size={14} />
                                                    <span>Cancel</span>
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>

                {/* RIGHT COL: ACTIVE TOKENS VIEW */}
                <div className="flex-1 space-y-6">
                    <div className="glass-panel p-6 border-l-4 border-l-green-400 h-full">
                        <div className="flex items-center justify-between mb-6 border-b border-white/10 pb-4">
                            <div className="flex items-center gap-3">
                                <div className="bg-green-500/20 p-2 rounded-lg text-green-400 border border-green-500/30">
                                    <Coins size={24} />
                                </div>
                                <div>
                                    <h3 className="font-bold font-display text-xl text-white">Accepted Payments</h3>
                                    <p className="text-xs text-gray-400">Live configuration and ICO balances</p>
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 gap-4">
                            {activeTokens.length === 0 ? (
                                <div className="text-sm text-gray-500 italic p-4">No tokens configured.</div>
                            ) : (
                                activeTokens.map((tk, idx) => (
                                    <div key={idx} className={`p-4 rounded-xl border ${tk.accepted ? "bg-black/30 border-white/10" : "bg-red-950/20 border-red-500/20 opacity-60"} relative overflow-hidden group transition-all`}>
                                        <div className="flex items-center justify-between mb-2">
                                            <div className="flex items-center gap-2">
                                                <div className={`w-2.5 h-2.5 rounded-full ${tk.accepted ? "bg-green-400 shadow-[0_0_8px_rgba(74,222,128,0.6)]" : "bg-red-500"}`}></div>
                                                <span className="font-display font-bold text-lg text-white">{tk.symbol}</span>
                                                <span className="text-[9px] bg-white/10 text-gray-300 px-2 py-0.5 rounded ml-2 font-mono">{tk.type}</span>
                                            </div>
                                            {tk.accepted && !tk.isCore && (
                                                <button onClick={() => handleDisableToken(tk)} className="text-gray-500 hover:text-red-500 transition-colors p-1" title="Emergency Disable">
                                                    <Trash2 size={16} />
                                                </button>
                                            )}
                                            {tk.isCore && (
                                                <span className="text-[10px] text-green-500 font-bold uppercase tracking-widest bg-green-500/10 px-2 py-0.5 rounded border border-green-500/20">Active</span>
                                            )}
                                        </div>

                                        <div className="text-xs font-mono text-gray-400 mb-3 bg-white/5 inline-block px-2 py-1 rounded select-all cursor-text">
                                            {tk.address}
                                        </div>

                                        <div className="flex items-end justify-between border-t border-white/5 pt-3">
                                            <div>
                                                <span className="block text-[10px] uppercase tracking-widest text-gray-500 mb-0.5 font-bold">Reserves in Crowdsale</span>
                                                <span className={`font-mono font-bold text-base ${tk.accepted ? "text-green-400" : "text-gray-500"}`}>
                                                    {tk.balance} <span className="text-xs opacity-50">{tk.symbol}</span>
                                                </span>
                                            </div>
                                            <div className="text-right">
                                                <span className="block text-[10px] text-gray-500">Decimals: {tk.decimals}</span>
                                            </div>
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

export default TokenProposalsPanel;
