import React, { useState, useEffect } from 'react';
import { ethers } from 'ethers';
import { AlertTriangle, Download, Lock, TrendingUp, DollarSign, Activity, Wallet, ShieldAlert, Monitor, Landmark, Plus, CheckCircle, PauseCircle, Play, Globe, FileText, Upload, RefreshCw } from 'lucide-react';
import CrowdsaleABI from '../EITCrowdsale.json';
import TokenABI from '../EnsureInsuredToken.json';
import { multicall3, MULTICALL3_ADDRESS } from '../utils/multicall';
import { logAdminActivity, API_URL } from '../utils/logger';
import SafeProposalModal from './SafeProposalModal';
import { createSafeProposal, isSafeControlledMode } from '../utils/safeExecution';
import { getChainConfig, getEthereumProvider } from '../multichain-config';

const ORACLE_ABI = [
    "function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)",
    "function description() view returns (string)"
];
const ERC20_ABI = ["function balanceOf(address) view returns (uint256)"];

const CrowdsalePanel = ({ signer, addresses, nativeTokenSymbol: nativeTokenProp, connectedChainId, setStatus, isProcessing, setIsProcessing, adminKey, showNotification }) => {
    // --- SELF-SUFFICIENT CHAIN DETECTION ---
    // Don't trust the prop — read chain directly from the signer's own provider.
    // This guarantees the correct native token symbol regardless of App.jsx state bugs.
    const [nativeTokenSymbol, setLocalNativeToken] = useState(nativeTokenProp || "POL");

    useEffect(() => {
        const detect = async () => {
            // Method 1: Read from signer's provider (most reliable)
            if (signer?.provider) {
                try {
                    const network = await signer.provider.getNetwork();
                    const id = Number(network.chainId);
                    const config = getChainConfig(id);
                    console.log(`[CrowdsalePanel] Chain detected from signer: ${id} → ${config.nativeToken}`);
                    setLocalNativeToken(config.nativeToken);
                    return;
                } catch (e) {
                    console.warn("[CrowdsalePanel] signer.provider.getNetwork() failed", e);
                }
            }
            // Method 2: Read directly from MetaMask 
            const eth = getEthereumProvider();
            if (eth) {
                try {
                    const hexId = await eth.request({ method: 'eth_chainId' });
                    const id = Number(hexId);
                    const config = getChainConfig(id);
                    console.log(`[CrowdsalePanel] Chain detected from MetaMask: ${id} → ${config.nativeToken}`);
                    setLocalNativeToken(config.nativeToken);
                    return;
                } catch (e) {
                    console.warn("[CrowdsalePanel] eth_chainId fallback failed", e);
                }
            }
            // Method 3: Trust the prop as last resort
            if (nativeTokenProp) {
                setLocalNativeToken(nativeTokenProp);
            }
        };
        detect();
    }, [signer, nativeTokenProp]);

    // --- GLOBAL SCOPE ADDRESSES ---
    const checkAddr = (addr) => (addr && typeof addr === 'string' && addr.startsWith('0x') && addr.length === 42) ? addr : null;
    const safeCrd = checkAddr(addresses.CROWDSALE) || ethers.ZeroAddress;
    const safeEit = checkAddr(addresses.EIT) || ethers.ZeroAddress;
    const safeUsdt = checkAddr(addresses.USDT) || ethers.ZeroAddress;
    const safeUsdc = checkAddr(addresses.USDC) || ethers.ZeroAddress;

    const [saleData, setSaleData] = useState({
        currentPhase: "0",
        stateInt: 0,
        stateLabel: "LOADING...",
        isPaused: false,
        unsoldTokens: "0",
        totalRaisedUSD: "0",
        totalTokensSold: "0",
        isWhitelistEnabled: null,
        isSaleActive: null // null = loading, true = active, false = hidden
    });

    const [oracleData, setOracleData] = useState({
        address: "Loading...",
        price: "0.00",
        description: "Loading...",
        lastUpdate: "Loading..."
    });




    const [treasury, setTreasury] = useState({
        pol: "0.00",
        eth: "0.0000",
        usdt: "0.00",
        usdc: "0.00"
    });

    const [phases, setPhases] = useState([]);
    const [globalPhaseUsdMap, setGlobalPhaseUsdMap] = useState({}); // Maps e.g. "Phase 1" to its total USD raised across all chains
    const [stagedPhases, setStagedPhases] = useState(() => {
        const saved = localStorage.getItem('eit_staged_phases');
        return saved ? JSON.parse(saved) : [];
    });

    useEffect(() => {
        localStorage.setItem('eit_staged_phases', JSON.stringify(stagedPhases));
    }, [stagedPhases]);

    const [newPhaseTarget, setNewPhaseTarget] = useState("");
    const [newPhasePrice, setNewPhasePrice] = useState("");

    const [globalRaised, setGlobalRaised] = useState({
        seedUsd: 0,
        privateUsd: 0,
        publicUsd: 0 // New field for database-synced global public sale
    });
    const [isLoadingPhases, setIsLoadingPhases] = useState(false);

    // Chain-aware default bounds: POL ~$0.09 vs ETH ~$2000
    const isEthChain = nativeTokenSymbol === "ETH";
    const [minEthPrice, setMinEthPrice] = useState(isEthChain ? "1000" : "0.01"); 
    const [maxEthPrice, setMaxEthPrice] = useState(isEthChain ? "10000" : "5");

    // Update defaults when chain changes
    useEffect(() => {
        if (nativeTokenSymbol === "ETH") {
            setMinEthPrice(prev => prev === "0.01" ? "1000" : prev);
            setMaxEthPrice(prev => prev === "5" ? "10000" : prev);
        } else {
            setMinEthPrice(prev => prev === "1000" ? "0.01" : prev);
            setMaxEthPrice(prev => prev === "10000" ? "5" : prev);
        }
    }, [nativeTokenSymbol]);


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
    const safeMode = isSafeControlledMode(addresses);
    const adminSafeAddress = addresses.ADMIN_SAFE || "";

    useEffect(() => {
        let cancelled = false;
        if (signer) {
            fetchAllData(cancelled);
        }
        return () => { cancelled = true; }; 
    }, [signer, nativeTokenSymbol, connectedChainId]); // MUST include connectedChainId so it sweeps unconditionally on network change

    const fetchAllData = async (cancelled) => {
        if (!signer) return;
        try {
            setIsLoadingPhases(true);
            console.log(`[Crowdsale] Fetching data for ${nativeTokenSymbol} chain (ID: ${connectedChainId})...`);
            
            // Clear cards instantly so Admin gets immediate visual feedback of the hot-swap
            if (saleData.stateLabel !== 'LOADING...') {
                setSaleData(prev => ({ ...prev, stateLabel: "HOT SWAPPING NETWORK...", unsoldTokens: "0", totalRaisedUSD: "0" }));
            }
            const dbFetchPromise = (async () => {
                try {
                    const headers = adminKey ? { 'x-admin-key': adminKey } : {};
                    const res = await fetch(`${API_URL}/ico-status?t=${Date.now()}`, { headers });
                    if (res.ok) {
                        const settings = await res.json();
                        setSaleData(prev => ({ ...prev, isSaleActive: settings.isActive }));
                    }
                } catch (e) { console.warn("Could not fetch DB ico-status", e); }
            })();

            const eth = getEthereumProvider();
            const provider = signer.provider || new ethers.BrowserProvider(eth, "any");
            const contractInterface = new ethers.Interface(CrowdsaleABI.abi);
            const tokenInterface = new ethers.Interface(TokenABI.abi);
            const erc20Interface = new ethers.Interface(ERC20_ABI);

            // --- DEBUG: LOG ADDRESSES ---
            console.table({
                "Crowdsale Address": addresses.CROWDSALE,
                "EIT Token": addresses.EIT,
                "USDT Stable": addresses.USDT,
                "USDC Stable": addresses.USDC,
                "Owner Wallet": addresses.OWNER_ADDRESS
            });

            // Detect mismatched addresses (common error where admin puts wallet into contract field)
            if (addresses.CROWDSALE && addresses.OWNER_ADDRESS && addresses.CROWDSALE.toLowerCase() === addresses.OWNER_ADDRESS.toLowerCase()) {
                console.error("MISCONFIGURATION DETECTED: The Crowdsale address matches your Owner Wallet address! Contract interactions will fail because a wallet has no crowdsale logic.");
                showNotification?.("Misconfigured Crowdsale Address. Wallet detected instead of contract.", "danger");
            }

            if (!safeCrd || safeCrd === ethers.ZeroAddress) {
                console.error("CRITICAL: Invalid or missing Crowdsale address in config:", addresses.CROWDSALE);
                setGlobalPhaseUsdMap({});
                setPhases([]);
                setIsLoadingPhases(false);
                return;
            }

            // Verify if contract actually exists
            const code = await provider.getCode(safeCrd);
            console.log(`Contract Verification - Address: ${safeCrd}, Code Length: ${code.length}`);
            if (code === '0x' || code === '0x0') {
                console.error("CRITICAL ERROR: Crowdsale target is NOT a smart contract (EOA/Wallet)! This explains why phases are missing.");
                showNotification?.("No contract found at crowdsale address. Check config.", "danger");
            }

            // Prepare base stats
            // Prepare base stats - ONLY include calls for addresses that exist
            const baseCalls = [];
            
            // Indices mapping to keep track of results
            const callMap = {
                currentPhase: -1,
                saleState: -1,
                paused: -1,
                eitBalance: -1,
                nativeOracle: -1,
                totalRaisedUSD: -1,
                totalTokensSold: -1,
                ethBalance: -1,
                usdtBalance: -1,
                usdcBalance: -1,
                phaseCount: -1,
                whitelistEnabled: -1
            };

            const addCall = (key, target, iface, func, args = []) => {
                if (target && target !== ethers.ZeroAddress) {
                    callMap[key] = baseCalls.length;
                    baseCalls.push({
                        target,
                        encode: () => iface.encodeFunctionData(func, args),
                        decode: (data) => iface.decodeFunctionResult(func, data)
                    });
                }
            };

            addCall('currentPhase', safeCrd, contractInterface, "currentPhase");
            addCall('saleState', safeCrd, contractInterface, "saleState");
            addCall('paused', safeCrd, contractInterface, "paused");
            addCall('eitBalance', safeEit, tokenInterface, "balanceOf", [safeCrd]);
            addCall('nativeOracle', safeCrd, contractInterface, "nativeOracle");
            addCall('totalRaisedUSD', safeCrd, contractInterface, "totalRaisedUSD");
            addCall('totalTokensSold', safeCrd, contractInterface, "totalTokensSold");
            
            // Special case for ETH balance via multicall
            callMap.ethBalance = baseCalls.length;
            baseCalls.push({
                target: MULTICALL3_ADDRESS,
                encode: () => new ethers.Interface(["function getEthBalance(address addr) view returns (uint256 balance)"]).encodeFunctionData("getEthBalance", [safeCrd]),
                decode: (data) => new ethers.Interface(["function getEthBalance(address addr) view returns (uint256 balance)"]).decodeFunctionResult("getEthBalance", data)[0]
            });

            addCall('usdtBalance', safeUsdt, erc20Interface, "balanceOf", [safeCrd]);
            addCall('usdcBalance', safeUsdc, erc20Interface, "balanceOf", [safeCrd]);
            addCall('phaseCount', safeCrd, contractInterface, "getPhaseCount");
            addCall('whitelistEnabled', safeCrd, contractInterface, "whitelistEnabled");

            const baseResultsRaw = await multicall3(signer, baseCalls).catch(err => {
                console.error("Critical Multicall Failure in CrowdsalePanel:", err);
                return baseCalls.map(() => null);
            });

            const getRes = (key, defaultVal = null) => {
                const idx = callMap[key];
                if (idx === -1 || baseResultsRaw[idx] === null || baseResultsRaw[idx] === undefined) return defaultVal;
                const res = baseResultsRaw[idx];
                return Array.isArray(res) ? res[0] : res;
            };

            const currentPhaseInt = getRes('currentPhase', 0n);
            const stateInt = getRes('saleState', 0n);
            
            // Explicitly fetch paused state and phase count to avoid multicall instability on some L2s
            let isPaused = false;
            let phaseCountFromContract = 0n;
            try {
                const crowdsaleContract = new ethers.Contract(safeCrd, contractInterface, provider);
                const [pausedResult, countResult] = await Promise.all([
                    crowdsaleContract.paused(),
                    crowdsaleContract.getPhaseCount()
                ]);
                isPaused = pausedResult;
                phaseCountFromContract = countResult;
            } catch (e) {
                console.warn("Failed to fetch contract status directly:", e);
                isPaused = getRes('paused', false);
                phaseCountFromContract = getRes('phaseCount', 0n);
            }

            const unsoldTokens = getRes('eitBalance', 0n);
            const oracleAddrRaw = getRes('nativeOracle');
            const totalRaisedUSD = getRes('totalRaisedUSD', 0n);
            const totalTokensSold = getRes('totalTokensSold', 0n);
            const ethBal = getRes('ethBalance', 0n);
            const usdtBal = getRes('usdtBalance', 0n);
            const usdcBal = getRes('usdcBalance', 0n);
            let isWhitelistEnabledFromContract = getRes('whitelistEnabled', false);

            // 🛡️ DIRECT FAILSAFE: If Multicall returns false or fails, verify directly with a standalone call
            if (safeCrd !== ethers.ZeroAddress) {
                try {
                    const directContract = new ethers.Contract(safeCrd, ["function whitelistEnabled() view returns (bool)"], provider);
                    const directVal = await directContract.whitelistEnabled();
                    console.log(`[Failsafe Sync] Multicall: ${isWhitelistEnabledFromContract}, Direct: ${directVal}, Target: ${safeCrd}`);
                    isWhitelistEnabledFromContract = directVal;
                } catch (e) {
                    console.warn("[Failsafe Sync Failed] Could not verify whitelist status directly", e);
                }
            }

            // ✅ Robust oracle address validation
            let oracleAddr = null;
            try {
                if (oracleAddrRaw && typeof oracleAddrRaw === 'string' && oracleAddrRaw !== ethers.ZeroAddress) {
                    oracleAddr = ethers.getAddress(oracleAddrRaw);
                }
            } catch (e) {
                console.error("Oracle address decoding failed", e);
            }

            const currentPhaseIdx = Number(currentPhaseInt);
            // ✅ PROBE MECHANISM: If contract reports 0 or 1 but user expects more, 
            // we probe up to 10 phases to see if they exist on-chain but counter is out of sync.
            const totalPhases = Math.max(Number(phaseCountFromContract), currentPhaseIdx + 1, 10);

            console.log(`[Diagnostic] Contract: ${safeCrd}, From Contract: ${phaseCountFromContract}, Calc Total: ${totalPhases}, Current Index: ${currentPhaseIdx}`);

            console.log(`[Crowdsale Sync] Phases: ${totalPhases}, Current: ${currentPhaseIdx}, Sold: ${totalTokensSold}`);

            // ✅ State label logic
            const stateLabels = ["ACTIVE", "SOFT_CAP_REACHED", "FINALIZED"];
            let computedStateLabel = stateLabels[Number(stateInt)] || "UNKNOWN";
            if (isPaused) computedStateLabel = "PAUSED";

            // Guard: if deps changed, abort to prevent stale data overwrites
            if (cancelled) { console.log('[Crowdsale] Fetch aborted (stale).'); return; }

            setSaleData(prev => ({
                ...prev,
                currentPhase: currentPhaseIdx.toString(),
                stateInt: Number(stateInt),
                stateLabel: computedStateLabel,
                isPaused: isPaused,
                unsoldTokens: ethers.formatEther(unsoldTokens),
                totalRaisedUSD: ethers.formatUnits(totalRaisedUSD, 18),
                totalTokensSold: ethers.formatEther(totalTokensSold),
                isWhitelistEnabled: isWhitelistEnabledFromContract
            }));

            // --- FETCH DB STATUS Moved to Top for Performance ---
            await dbFetchPromise;

            // --- 2. FETCH DB DATA (PHASE STARTS & SALES LOG) ---
            let phaseStarts = {};
            let salesLog = [];
            try {
                const headers = adminKey ? { 'x-admin-key': adminKey } : {};
                const [startsRes, logRes] = await Promise.all([
                    fetch(`${API_URL}/sales/phase-starts`, { headers }),
                    fetch(`${API_URL}/sales/log`, { headers })
                ]);
                if (startsRes.ok) phaseStarts = await startsRes.json();
                if (logRes.ok) salesLog = await logRes.json();
                console.log(`[Treasury Sync] Loaded ${salesLog.length} sales records from DB.`);
            } catch (e) {
                console.warn("Failed to fetch backend data for treasury/phases", e);
            }

            // Calculate Treasury Totals and Global Raised Buckets from Logs (Historical Ledger)
            // We group by asset type across all chains and categorize by sale role.
            const treasuryTotals = { POL: 0, ETH: 0, USDT: 0, USDC: 0 };
            const categorizedRaised = { seed: 0, private: 0, public: 0 };
            
            // --- GLOBAL MULTI-CHAIN METRICS ---
            let globalTotalTokensSoldEIT = 0;
            let globalTotalRaisedUSD = 0;
            const phaseMap = {}; // Internal accumulator for the fetch block

            if (Array.isArray(salesLog)) {
                salesLog.forEach(sale => {
                    const crypto = (sale.crypto || "ETH").toUpperCase();
                    const role = (sale.role || "").toUpperCase();
                    const phaseName = sale.phase || "";
                    
                    // 1. Determine local USD value for this record
                    let recordUsd = Number(sale.amountUSD || 0);
                    if (recordUsd === 0 && sale.amount > 0) {
                        const price = Number(sale.eitPrice || (role.startsWith("SEED") ? 0.001 : role.startsWith("PRIVATE") ? 0.002 : 0.015));
                        recordUsd = Number(sale.amount) * price;
                    }

                    globalTotalTokensSoldEIT += Number(sale.amount || 0);
                    globalTotalRaisedUSD += recordUsd;

                    // Aggregate Phase-specific USD directly mapping to UI phases
                    // Case-insensitive matching + fallback for PUBLIC records without phase metadata
                    let phaseKey = phaseName;
                    if (!phaseKey && (role.includes("PUBLIC") || role.includes("ICO"))) {
                        phaseKey = "Phase 1"; // Default to Phase 1 for unmapped public-round purchases
                    }

                    if (phaseKey && phaseKey.toLowerCase().startsWith("phase")) {
                        // Normalize key to standard "Phase X" format for consistent mapping
                        const normalizedKey = phaseKey.charAt(0).toUpperCase() + phaseKey.slice(1).toLowerCase();
                        phaseMap[normalizedKey] = (phaseMap[normalizedKey] || 0) + recordUsd;
                    }

                    // 2. Aggregate Treasury (USD Value per Asset across all chains)
                    if (crypto === "POL" || crypto === "MATIC") {
                        treasuryTotals.POL += recordUsd;
                    } else if (crypto === "ETH") {
                        treasuryTotals.ETH += recordUsd;
                    } else if (crypto === "USDT") {
                        treasuryTotals.USDT += recordUsd;
                    } else if (crypto === "USDC") {
                        treasuryTotals.USDC += recordUsd;
                    }

                    // 3. Categorize into Global Raised Buckets
                    if (role.startsWith("SEED")) {
                        categorizedRaised.seed += recordUsd;
                    } else if (role.startsWith("PRIVATE")) {
                        categorizedRaised.private += recordUsd;
                    } else {
                        // Default to Public if not Seed/Private
                        categorizedRaised.public += recordUsd;
                    }
                });
            }

            setTreasury({
                pol: treasuryTotals.POL.toFixed(2),
                eth: treasuryTotals.ETH.toFixed(4), 
                usdt: treasuryTotals.USDT.toFixed(2),
                usdc: treasuryTotals.USDC.toFixed(2)
            });

            // Sync Global Raised with categorized results (Avoids double-counting)
            setGlobalRaised({
                seedUsd: categorizedRaised.seed,
                privateUsd: categorizedRaised.private,
                publicUsd: categorizedRaised.public
            });

            // 2. Fetch Oracle details and Phase iteration in a SECOND multicall batch
            let secondaryCalls = [];
            const oracleInterface = new ethers.Interface(ORACLE_ABI);

            if (oracleAddr) {
                secondaryCalls.push(
                    {
                        target: oracleAddr,
                        encode: () => oracleInterface.encodeFunctionData("latestRoundData", []),
                        decode: (data) => oracleInterface.decodeFunctionResult("latestRoundData", data)
                    },
                    {
                        target: oracleAddr,
                        encode: () => oracleInterface.encodeFunctionData("description", []),
                        decode: (data) => oracleInterface.decodeFunctionResult("description", data)[0]
                    }
                );
            }

            // ✅ FIX: loop using totalPhases (from getPhaseCount)
            const phaseQueryOffset = secondaryCalls.length;

            for (let i = 0; i < totalPhases; i++) {
                secondaryCalls.push({
                    target: safeCrd,
                    encode: () => contractInterface.encodeFunctionData("phases", [i]),
                    decode: (data) => contractInterface.decodeFunctionResult("phases", data)
                });
            }

            console.log(`Executing Secondary Batch (${secondaryCalls.length} calls)...`);
            const secondaryResults = await multicall3(signer, secondaryCalls).catch(err => {
                console.error("Secondary Multicall Failure:", err);
                return secondaryCalls.map(() => null);
            });

            // Guard: check again before setting oracle data
            if (cancelled) { console.log('[Crowdsale] Fetch aborted before oracle (stale).'); return; }

            if (oracleAddr) {
                const roundData = secondaryResults[0];
                const desc = secondaryResults[1];
                if (roundData && roundData[1] && Number(roundData[1]) > 0) {
                    const price = Number(roundData[1]) / 1e8;
                    const date = new Date(Number(roundData[3]) * 1000).toLocaleString();
                    setOracleData({
                        address: oracleAddr,
                        price: price.toFixed(2),
                        description: desc || `Chainlink ${nativeTokenSymbol}/USD`,
                        lastUpdate: date,
                        roundId: roundData[0].toString()
                    });
                } else {
                    // Fallback to CoinGecko API based on chain
                    try {
                        const cgId = nativeTokenSymbol === "ETH" ? "ethereum" : "polygon-ecosystem-token";
                        const res = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${cgId}&vs_currencies=usd`);
                        const json = await res.json();
                        const cgPrice = json?.[cgId]?.usd;
                        if (cgPrice) {
                            setOracleData({
                                address: oracleAddr,
                                price: cgPrice.toFixed(nativeTokenSymbol === "ETH" ? 2 : 4),
                                description: `CoinGecko ${nativeTokenSymbol}/USD (Fallback)`,
                                lastUpdate: new Date().toLocaleString(),
                                roundId: "API"
                            });
                        }
                    } catch (cgErr) {
                        console.warn("CoinGecko fallback failed for Crowdsale Oracle", cgErr);
                    }
                }
            } else {
                // No oracle set on contract — use CoinGecko based on chain
                try {
                    const cgId = nativeTokenSymbol === "ETH" ? "ethereum" : "polygon-ecosystem-token";
                    const res = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${cgId}&vs_currencies=usd`);
                    const json = await res.json();
                    const cgPrice = json?.[cgId]?.usd;
                    if (cgPrice) {
                        setOracleData({
                            address: "CoinGecko API",
                            price: cgPrice.toFixed(nativeTokenSymbol === "ETH" ? 2 : 4),
                            description: `CoinGecko ${nativeTokenSymbol}/USD (No on-chain oracle)`,
                            lastUpdate: new Date().toLocaleString(),
                            roundId: "API"
                        });
                    }
                } catch (cgErr) {
                    console.warn("CoinGecko fallback failed", cgErr);
                }
            }


            // 3. FETCH PHASE DATA
            let fetchedPhases = [];
            let calculatedTotalRaisedUSD = 0n;
            let calculatedTotalTokensSold = 0n;

            for (let i = 0; i < totalPhases; i++) {
                const phaseResultObj = secondaryResults[phaseQueryOffset + i];

                // Smart Filter: Stop probe only if phase is COMPLETELY empty (All 0s)
                // This prevents "No Phases Found" if the contract has gaps, but allows the 
                // loop to continue for valid multi-chain setups.
                if (!phaseResultObj || phaseResultObj.length < 4 || (phaseResultObj[0] === 0n && phaseResultObj[1] === 0n)) {
                    // Only break if we are past the contract counter
                    if (i >= Number(phaseCountFromContract)) {
                        console.log(`[Phase Sync] Reached end of contract phases at index ${i}. Stopping.`);
                        break;
                    }
                    continue; 
                }

                const p = phaseResultObj;
                const targetUSD = p[0] || 0n;
                const priceUSD = p[1] || 0n;
                const pRaisedUSD = p[2] || 0n;
                const isComplete = !!p[3];

                // --- GHOST PHASE DUPLICATE DETECTION (RELAXED) ---
                // Only treat as a "ghost" if the contract counter is actually Zero (Old Deployment)
                if (Number(phaseCountFromContract) === 0 && i > 0 && fetchedPhases.length > 0) {
                    const firstPhase = fetchedPhases[0];
                    if (ethers.formatUnits(targetUSD, 18) === firstPhase.targetUSD && 
                        ethers.formatUnits(priceUSD, 18) === firstPhase.priceUSD) {
                        console.log(`[Ghost Filter] Phase ${i} is an identical duplicate of Phase 1. Breaking.`);
                        break;
                    }
                }

                calculatedTotalRaisedUSD += pRaisedUSD;

                // Convert to EIT tokens based on price (18 decimals)
                const phaseTokensTarget = priceUSD > 0n ? (targetUSD * BigInt(1e18)) / priceUSD : 0n;
                const phaseTokensSold = priceUSD > 0n ? (pRaisedUSD * BigInt(1e18)) / priceUSD : 0n;

                calculatedTotalTokensSold += phaseTokensSold;

                const phaseLabel = `Phase ${i + 1}`;
                const startTime = phaseStarts[phaseLabel] ? new Date(phaseStarts[phaseLabel]).getTime() / 1000 : 0;

                // --- HARMONIZED GLOBAL SYNC ---
                // We prioritize the Backend Ledger (salesLog) for cumulative progress to ensure multi-chain 
                // consistency, while maintaining On-Chain reads as the authoritative backup.
                const globalPhaseRaisedUSD = phaseMap[phaseLabel] || 0;
                const displayRaisedUSD = Math.max(globalPhaseRaisedUSD, Number(ethers.formatUnits(pRaisedUSD, 18)));
                
                // Recalculate tokens sold for this phase using the exact global USD amount
                const displayTokensSold = priceUSD > 0n 
                    ? (displayRaisedUSD / Number(ethers.formatUnits(priceUSD, 18)))
                    : 0;

                console.log(`[Phase Sync ${phaseLabel}] Local: $${ethers.formatUnits(pRaisedUSD, 18)} | Global: $${displayRaisedUSD}`);

                fetchedPhases.push({
                    id: i,
                    targetUSD: ethers.formatUnits(targetUSD, 18),
                    priceUSD: ethers.formatUnits(priceUSD, 18),
                    amountRaised: displayRaisedUSD.toString(), // <-- Multi-chain global synced
                    tokensSold: displayTokensSold.toString(),
                    tokensTarget: ethers.formatUnits(phaseTokensTarget, 18),
                    isComplete,
                    startTime,
                    endTime: 0
                });
            }

            // --- FINAL GLOBAL AGGREGATION OVERRIDES ---
            // If the global Multi-Chain metric has data, it wins. Otherwise, use contract logic.
            const contractTotalRaised = totalRaisedUSD > 0n ? totalRaisedUSD : calculatedTotalRaisedUSD;
            const finalTotalRaised = globalTotalRaisedUSD > 0 
                ? ethers.parseUnits(globalTotalRaisedUSD.toFixed(18), 18)
                : contractTotalRaised;

            const contractTotalTokens = totalTokensSold > 0n ? totalTokensSold : calculatedTotalTokensSold;
            const finalTotalTokensSold = globalTotalTokensSoldEIT > 0 
                ? ethers.parseUnits(globalTotalTokensSoldEIT.toFixed(18), 18)
                : contractTotalTokens;

            setSaleData(prev => ({
                ...prev,
                currentPhase: currentPhaseIdx.toString(),
                stateInt: Number(stateInt),
                stateLabel: computedStateLabel,
                isPaused: isPaused,
                unsoldTokens: ethers.formatEther(unsoldTokens),
                totalRaisedUSD: ethers.formatUnits(finalTotalRaised, 18),
                totalTokensSold: ethers.formatEther(finalTotalTokensSold),
                isWhitelistEnabled: isWhitelistEnabledFromContract
            }));

            setPhases(fetchedPhases);

            // --- RE-SYNCHRONIZED SELF-HEALING (Final Guard) ---
            // We use the finalTotalRaised (which is the ground truth shown in header cards)
            // and compare it against the treasury breakdown.
            try {
                const finalTruthUSD = parseFloat(ethers.formatUnits(finalTotalRaised, 18)) || 0;
                const breakdownSum = treasuryTotals.POL + treasuryTotals.ETH + treasuryTotals.USDT + treasuryTotals.USDC;
                const ledgerGap = finalTruthUSD - breakdownSum;

                if (ledgerGap > 0.01) {
                    console.warn(`[Final Sync] Harmonized gap of $${ledgerGap.toLocaleString()}. Source totals: POL=$${treasuryTotals.POL}, ETH=$${treasuryTotals.ETH}, USDT=$${treasuryTotals.USDT}, USDC=$${treasuryTotals.USDC}`);
                    // Apply any remaining residue to our biggest stable bucket to keep global Raised consistent
                    treasuryTotals.USDT += ledgerGap;
                    
                    setTreasury({
                        pol: treasuryTotals.POL.toFixed(2),
                        eth: treasuryTotals.ETH.toFixed(4),
                        usdt: treasuryTotals.USDT.toFixed(2),
                        usdc: treasuryTotals.USDC.toFixed(2)
                    });
                }
                setGlobalPhaseUsdMap(phaseMap);
            } catch (syncErr) {
                console.error("[Final Sync] Failed to harmonize totals:", syncErr);
            }


        } catch (e) {
            console.error("Crowdsale Data Fetch error:", e);
            const errMsg = e.message?.substring(0, 50) || "Check RPC connection";
            if (showNotification) showNotification(`Sync Error: ${errMsg}`, "error");
        } finally {
            setIsLoadingPhases(false);
        }
    };

    const handleError = (e) => {
        console.error(e);
        if (e.code === "ACTION_REJECTED" || e.code === 4001) {
            setStatus("⚠️ Transaction Cancelled");
        } else {
            setStatus("❌ Error: " + (e.reason || e.shortMessage || "Failed"));
        }
    };

    const handleAddPhase = () => {
        // Sanitize inputs
        const targetStr = newPhaseTarget.toString().replace(/,/g, '');
        const priceStr = newPhasePrice.toString().replace(/,/g, '');

        if (!targetStr || isNaN(targetStr) || !priceStr || isNaN(priceStr)) {
            return showNotification("Please enter valid numeric values for Target USD and Price USD. Commas are allowed but will be sanitized.", "warning");
        }

        const stagedId = `staged-${Date.now()}`;
        setStagedPhases(prev => [
            ...prev,
            {
                id: stagedId,
                staged: true,
                targetUSD: targetStr,
                priceUSD: priceStr,
                amountRaised: '0',
                tokensSold: '0',

                isComplete: false,
                startTime: 0,
                endTime: 0
            }
        ]);
        showNotification("📋 Phase staged locally. Click 'Activate' to commit to blockchain.", "info");
        setStatus("📋 Phase staged locally.");
        setNewPhaseTarget(""); setNewPhasePrice("");
    };

    const handleCsvUpload = (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const text = event.target.result;
                const lines = text.split('\n');
                const newStagedPhases = [];
                let hasError = false;

                // Simple CSV parsing: assumes Target USD, Price USD
                // Skips header if it exists
                lines.forEach((line, index) => {
                    const parts = line.split(',').map(s => s.trim());
                    if (parts.length < 2) return;
                    
                    const target = parseFloat(parts[0]);
                    const price = parseFloat(parts[1]);

                    // Skip header if it's non-numeric
                    if (isNaN(target) || isNaN(price)) {
                        if (index === 0) return; // Silent skip for header
                        hasError = true;
                        return;
                    }

                    const stagedId = `staged-csv-${Date.now()}-${index}`;
                    newStagedPhases.push({
                        id: stagedId,
                        staged: true,
                        targetUSD: target.toString(),
                        priceUSD: price.toString(),
                        amountRaised: '0',
                        tokensSold: '0',

                        isComplete: false,
                        startTime: 0,
                        endTime: 0
                    });
                });

                if (hasError) {
                    setStatus("⚠️ Some rows in CSV were invalid and skipped.");
                }

                if (newStagedPhases.length > 0) {
                    // Check batch limit
                    const batchUsage = newStagedPhases.reduce((acc, p) => acc + (Number(p.targetUSD) / Number(p.priceUSD)), 0);
                    if (batchUsage > remainingToAllocate) {
                        setStatus("❌ CSV Upload failed: Total EIT in batch exceeds 15B limit.");
                        return;
                    }

                    setStagedPhases(prev => [...prev, ...newStagedPhases]);
                    setStatus(`✅ Staged ${newStagedPhases.length} phases from CSV.`);
                } else {
                    setStatus("❌ No valid phase data found in CSV.");
                }
            } catch (err) {
                console.error("CSV Parse Error", err);
                setStatus("❌ Failed to parse CSV file.");
            }
        };
        reader.readAsText(file);
        // Reset input
        e.target.value = '';
    };

    const handleActivatePhase = async () => {
        try {
            if (stagedPhases.length === 0) return;
            setIsProcessing(true);
            const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(crowdsaleAddr, CrowdsaleABI.abi, signer);

            setStatus(`Confirming ${stagedPhases.length} Phases in Wallet...`);

            const targets = stagedPhases.map(sp => ethers.parseUnits(sp.targetUSD, 18));
            const prices = stagedPhases.map(sp => ethers.parseUnits(sp.priceUSD, 18));

            const tx = await contract.addPhasesBatch(targets, prices);
            setStatus("Transaction Sent! Waiting for Network Confirmation...");
            await tx.wait();

            await logAdminActivity(
                await signer.getAddress(), 
                "ADD_PHASES", 
                `Added ${stagedPhases.length} new phases`, 
                "INFO",
                tx.hash,
                null, 
                null,
                adminKey
            );

            setStagedPhases([]);
            setStatus("✅ All Phases Activated Successfully");
            
            // AUTO-ENABLE SALE IN DB ON ACTIVATION
            try {
                await fetch(`${API_URL}/update-ico-status`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'x-admin-key': adminKey },
                    body: JSON.stringify({ isActive: true })
                });
                console.log("Sale auto-activated in database");
            } catch (e) { console.warn("Failed auto-activating sale in database", e); }

            fetchAllData();
        } catch (e) { handleError(e); } finally { setIsProcessing(false); }
    };

    const handleToggleSaleActive = async (active) => {
        try {
            setIsProcessing(true);
            setStatus(active ? "Activating Sale Globally..." : "Deactivating Sale Globally...");
            
            const response = await fetch(`${API_URL}/update-ico-status`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-admin-key': adminKey },
                body: JSON.stringify({ isActive: active })
            });

            if (response.ok) {
                setStatus(active ? "✅ Sale Activated Globally" : "✅ Sale Deactivated Globally");
                setSaleData(prev => ({ ...prev, isSaleActive: active }));
                
                await logAdminActivity(
                    await signer.getAddress(),
                    active ? "ACTIVATE_SALE" : "DEACTIVATE_SALE",
                    active ? "Activated the sale globally in the database" : "Deactivated the sale globally in the database",
                    "INFO",
                    null, null, null,
                    adminKey
                );
            } else {
                throw new Error("Failed to update sale status");
            }
        } catch (e) { handleError(e); } finally { setIsProcessing(false); }
    };

    // handleEnableClaim removed — instant delivery model, tokens sent on purchase

    const togglePause = async (pause) => {
        try {
            setIsProcessing(true); setStatus(pause ? "Pausing..." : "Unpausing...");
            const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(crowdsaleAddr, CrowdsaleABI.abi, signer);
            const tx = pause ? await contract.pause() : await contract.unpause();
            await tx.wait();
            
            await logAdminActivity(
                await signer.getAddress(), 
                pause ? "PAUSE_SALE" : "RESUME_SALE", 
                pause ? "Paused the crowdsale contract" : "Resumed the crowdsale contract", 
                "INFO",
                tx.hash,
                null, 
                null,
                adminKey
            );
            
            setStatus(pause ? "✅ Sale PAUSED" : "✅ Sale RESUMED");
            fetchAllData();
        } catch (e) { handleError(e); } finally { setIsProcessing(false); }
    };

    const handleToggleWhitelist = async (enabled) => {
        try {
            setIsProcessing(true);
            setStatus(enabled ? "Enabling KYC Enforcement..." : "Disabling KYC Enforcement...");
            
            const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(crowdsaleAddr, CrowdsaleABI.abi, signer);
            
            console.log(`[KYC Toggle] Action: ${enabled ? 'Enable KYC' : 'Disable KYC'}, Target: ${crowdsaleAddr}`);
            
            const tx = await contract.setWhitelistEnabled(enabled);
            setStatus(`Tx Sent! ${tx.hash.slice(0, 10)}... Waiting for Block Confirmation...`);
            
            const receipt = await tx.wait();
            console.log(`[KYC Toggle] Transaction Result - Status: ${receipt.status === 1 ? 'SUCCESS' : 'FAILED'}`);

            if (receipt.status === 0) {
                throw new Error("Transaction failed on-chain. Please ensure your wallet is the contract owner.");
            }

            await logAdminActivity(
                await signer.getAddress(), 
                enabled ? "WHITELIST_MODE_ENABLED" : "WHITELIST_MODE_DISABLED", 
                enabled ? "Switched to KYC Only sale mode" : "Switched to Open Sale mode (No KYC)", 
                "INFO",
                tx.hash,
                null, 
                null,
                adminKey
            );

            setStatus(enabled ? "✅ KYC Enforcement ENABLED" : "✅ KYC Enforcement DISABLED");
            
            // Optimistic update for instant UI feedback
            setSaleData(prev => ({ ...prev, isWhitelistEnabled: enabled }));
            
            // Full state refresh
            fetchAllData();
        } catch (e) { 
            console.error("[KYC Toggle Error]", e);
            handleError(e); 
        } finally { 
            setIsProcessing(false); 
        }
    };


    const handleSetOracleBounds = async () => {
        try {
            setIsProcessing(true);
            setStatus("Setting Oracle Price Bounds...");
            const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(crowdsaleAddr, CrowdsaleABI.abi, signer);
            const min = ethers.parseUnits(minEthPrice, 18);
            const max = ethers.parseUnits(maxEthPrice, 18);
            const tx = await contract.setOracleBounds(min, max);
            await tx.wait();
            await logAdminActivity(
                await signer.getAddress(), 
                "SET_ORACLE_BOUNDS", 
                `Set Oracle Bounds: $${minEthPrice} - $${maxEthPrice}`, 
                "INFO",
                tx.hash,
                null, 
                null,
                adminKey
            );
            setStatus("✅ Oracle Bounds Updated");
            fetchAllData();
        } catch (e) { handleError(e); } finally { setIsProcessing(false); }
    };

    const handleForceEndSale = async () => {
        if (safeMode) {
            setSafeProposalConfig({
                isOpen: true,
                title: "Force Finalize Sale",
                proposals: [
                    createSafeProposal({
                        title: "Force Finalize Sale",
                        summary: "Finalize the crowdsale early through the Admin Safe.",
                        target: addresses.CROWDSALE,
                        abi: CrowdsaleABI.abi,
                        method: "finalizeSale",
                        args: [],
                        safeAddress: adminSafeAddress,
                        safeLabel: "Admin Safe",
                    })
                ]
            });
            await logAdminActivity(
                await signer.getAddress(),
                "CREATE_SAFE_PROPOSAL",
                "Prepared Safe proposal to force finalize the crowdsale",
                "INFO",
                null, null,
                null,
                adminKey
            );
            setStatus("Force End Sale prepared for Safe approval");
            return;
        }

        setDangerModal({
            isOpen: true,
            title: "Force End Sale",
            description: "⚠️ DANGER: This will permanently finalize the crowdsale, halting all token purchases and advancing the state to FINALIZED. This action cannot be undone.",
            confirmWord: "END",
            actionType: "finalize",
            onConfirm: async () => {
                try {
                    setIsProcessing(true); setStatus("Finalizing Sale...");
                    const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
                    const contract = new ethers.Contract(crowdsaleAddr, CrowdsaleABI.abi, signer);
                    const tx = await contract.finalizeSale();
                    await tx.wait();
                    
                    await logAdminActivity(
                        await signer.getAddress(), 
                        "FINALIZE_SALE", 
                        "Forced the crowdsale to finalize", 
                        "CRITICAL",
                        tx.hash,
                        null, 
                        null,
                        adminKey
                    );
                    
                    setStatus("✅ Sale Finalized Subsystem Triggered");
                    fetchAllData();
                } catch (e) { handleError(e); } finally { setIsProcessing(false); }
            }
        });
    };

    // Calculate maximum supply constraints based on 15B master plan.
    const TOTAL_CROWDSALE_MAX = 15_000_000_000;
    const SEED_ALLOCATION = 1_500_000_000;
    const PRIVATE_ALLOCATION = 1_500_000_000;
    const LIQUIDITY_ALLOCATION = 2_000_000_000;
    const ICO_MAX_ALLOCATION = 10_000_000_000;

    const baseReserved = SEED_ALLOCATION + PRIVATE_ALLOCATION;

    // Sum totalTokens target across all phases to see utilization of the 10B ICO bucket
    const phasesTokenUsage = [...phases, ...stagedPhases].reduce((acc, p) => {
        const tokensTarget = Number(p.targetUSD) / Number(p.priceUSD);
        return acc + (isNaN(tokensTarget) ? 0 : tokensTarget);
    }, 0);

    // Total Allocated (Seed + Private + ICO Plan)
    // Liquidity is excluded from 'Sales' math as it's a fixed reserve for CEX.
    const totalAllocated = baseReserved + phasesTokenUsage;
    const remainingToAllocate = ICO_MAX_ALLOCATION - phasesTokenUsage;

    // Check if new phase addition is within bounds
    const isNewPhaseValid = () => {
        if (!newPhaseTarget || !newPhasePrice) return true; // Let standard validation catch empty
        const attemptToAdd = Number(newPhaseTarget) / Number(newPhasePrice);
        return attemptToAdd <= remainingToAllocate;
    };

    // Simulated Phase start/end tracking for UI demo matching implementation limitations
    const getPhaseTimes = (id) => {
        const phase = phases.find(p => p.id === id);
        if (!phase) return { start: '--', end: '--' };

        const startTs = phase.startTime;
        const start = startTs > 0
            ? new Date(startTs * 1000).toLocaleString('en-GB', {
                day: '2-digit', month: '2-digit', year: 'numeric',
                hour: '2-digit', minute: '2-digit'
            })
            : 'Not Yet Started';

        // End time: show formatted date if set on-chain, otherwise 'Phase Target'
        const endTs = phase.endTime;
        const end = endTs > 0
            ? new Date(endTs * 1000).toLocaleString('en-GB', {
                day: '2-digit', month: '2-digit', year: 'numeric',
                hour: '2-digit', minute: '2-digit'
            })
            : 'Phase Target';

        return { start, end };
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
                            <AlertTriangle size={24} />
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

    return (
        <div className="space-y-6 animate-fade-in relative z-10 pb-10">
            <DangerModal />
            <SafeProposalModal
                isOpen={safeProposalConfig.isOpen}
                title={safeProposalConfig.title}
                proposals={safeProposalConfig.proposals}
                onClose={() => setSafeProposalConfig({ isOpen: false, title: "", proposals: [] })}
            />

            {/* KYC / OPEN SALE STATUS BANNER */}
            {saleData.isWhitelistEnabled !== null && (
                saleData.isWhitelistEnabled ? (
                    <div className="bg-amber-500/10 border border-amber-500/30 p-4 rounded-xl flex items-center gap-4 animate-in fade-in slide-in-from-top-4 duration-700">
                        <div className="bg-amber-500/20 p-2 rounded-lg">
                            <ShieldAlert size={24} className="text-amber-400 animate-pulse" />
                        </div>
                        <div className="flex-1">
                            <div className="flex items-center gap-2">
                                <h4 className="text-amber-400 font-bold uppercase tracking-widest text-sm">KYC Mode Active</h4>
                                <span className="bg-amber-500 text-black text-[10px] font-black px-2 py-0.5 rounded-full animate-pulse">PROTECTED</span>
                            </div>
                            <p className="text-xs text-amber-200/60 mt-0.5">Whitelist enforcement is ON. Only pre-approved wallets can purchase tokens until switched to Open Sale.</p>
                        </div>
                    </div>
                ) : (
                    <div className="bg-green-500/10 border border-green-500/30 p-4 rounded-xl flex items-center gap-4 animate-in fade-in slide-in-from-top-4 duration-700">
                        <div className="bg-green-500/20 p-2 rounded-lg">
                            <Globe size={24} className="text-green-400 animate-pulse" />
                        </div>
                        <div className="flex-1">
                            <div className="flex items-center gap-2">
                                <h4 className="text-green-400 font-bold uppercase tracking-widest text-sm">Open Sale Active</h4>
                                <span className="bg-green-500 text-black text-[10px] font-black px-2 py-0.5 rounded-full animate-pulse">PUBLIC</span>
                            </div>
                            <p className="text-xs text-green-200/60 mt-0.5">Whitelist enforcement is OFF. Public wallets can participate in the sale without prior approval.</p>
                        </div>
                    </div>
                )
            )}

            {/* HEADER METRICS */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">

                {/* GLOBAL RAISED (NEW) */}
                <div className="glass-panel p-5 border-l-4 border-l-accent-gold flex flex-col justify-between group">
                    <div>
                        <div className="flex justify-between items-start mb-2">
                            <div className="text-gray-400 text-xs font-bold uppercase tracking-wider">Global Raised</div>
                            <Globe className="text-accent-gold opacity-50" size={20} />
                        </div>
                        <div className="text-3xl font-display font-bold text-white mb-2 tracking-tight">
                            ${((globalRaised.seedUsd || 0) + (globalRaised.privateUsd || 0) + (globalRaised.publicUsd || 0)).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                        </div>
                    </div>

                    <div className="flex flex-col gap-1.5 mt-2 font-mono text-[10px] border-t border-white/5 pt-3">
                        <div className="flex justify-between text-gray-400 items-center">
                            <span className="uppercase tracking-widest font-bold">Seed</span>
                            <span className="text-white font-bold">${(globalRaised.seedUsd || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                        </div>
                        <div className="flex justify-between text-gray-400 items-center">
                            <span className="uppercase tracking-widest font-bold">Private</span>
                            <span className="text-white font-bold">${(globalRaised.privateUsd || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                        </div>
                        <div className="flex justify-between text-gray-400 items-center">
                            <span className="uppercase tracking-widest font-bold text-accent-blue">Public Sale</span>
                            <span className="text-accent-blue font-bold">${(globalRaised.publicUsd || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                        </div>
                    </div>
                </div>

                {/* Sale State */}
                <div className="glass-panel p-5 border-l-4 border-l-accent-blue flex flex-col justify-between">
                    {/* Compute display label: only trust contract state if phases actually exist */}
                    {(() => {
                        const hasPhases = phases.length > 0;
                        const hasStaged = stagedPhases.length > 0;

                        const displayState = saleData.stateLabel === "NOT_STARTED"
                            ? (hasStaged ? "STAGED" : "NOT INITIATED")
                            : !hasPhases
                                ? (hasStaged ? "STAGED" : "NOT INITIATED")
                                : saleData.stateLabel === "ACTIVE"
                                    ? "ACTIVE"
                                    : saleData.stateLabel === "PAUSED"
                                        ? "PAUSED"
                                        : saleData.stateLabel;

                        const dotColor =
                            displayState === "ACTIVE"
                                ? "bg-green-500 animate-pulse shadow-[0_0_15px_rgba(34,197,94,0.6)]"
                                : displayState === "STAGED"
                                    ? "bg-amber-400 animate-pulse shadow-[0_0_15px_rgba(251,191,36,0.6)]"
                                    : displayState === "PAUSED"
                                        ? "bg-red-500 shadow-[0_0_15px_rgba(239,68,68,0.6)]"
                                        : "bg-gray-500";

                        const textColor =
                            displayState === "ACTIVE"
                                ? "text-green-500"
                                : displayState === "STAGED"
                                    ? "text-amber-400"
                                    : displayState === "PAUSED"
                                        ? "text-red-500"
                                        : "text-gray-400";

                        const currentPhaseLabel = hasPhases
                            ? `Phase ${Number(saleData.currentPhase) + 1}`
                            : hasStaged
                                ? `Phase 1 (Staged)`
                                : "Not Initiated";

                        return (
                            <>
                                <div className="flex justify-between items-start mb-2">
                                    <div className="text-gray-400 text-xs font-bold uppercase tracking-wider">Sale State</div>
                                    <Monitor className="text-accent-blue opacity-50" size={20} />
                                </div>
                                <div className="flex items-center gap-3">
                                    <div className={`w-4 h-4 rounded-full ${dotColor}`}></div>
                                    <span className={`text-2xl font-display font-bold ${textColor}`}>{displayState}</span>
                                </div>
                                <p className="text-xs text-gray-500 mt-2 font-mono">Current Phase: {currentPhaseLabel}</p>
                                {hasPhases && displayState === "ACTIVE" && (
                                    <div className="mt-2 text-[10px] text-gray-400 font-mono flex flex-col gap-1 border-t border-white/5 pt-2">
                                        <span>Start Time: {getPhaseTimes(Number(saleData.currentPhase)).start}</span>
                                        <span>End Time: Dynamic (Phase Target)</span>
                                    </div>
                                 )}
                                
                                {/* GLOBAL SALE STATUS TOGGLE */}
                                <div className="mt-auto pt-4 border-t border-white/5 relative z-10 mb-4">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">Global Dashboard</span>
                                        <span className={`text-[10px] font-black uppercase tracking-tighter ${saleData.isSaleActive === null ? 'text-gray-500' : (saleData.isSaleActive ? 'text-green-400' : 'text-red-400')}`}>
                                            {saleData.isSaleActive === null ? 'Syncing Status...' : (saleData.isSaleActive ? 'Visible & Active' : 'Hidden / Not Configured')}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            disabled={saleData.isSaleActive === null}
                                            onClick={() => {
                                                if (saleData.isSaleActive) {
                                                    setDangerModal({
                                                        isOpen: true,
                                                        title: "⚠ Deactivate Sale Dashboard?",
                                                        description: "This will hide the active phase details from the investor dashboard. The sale will appear as 'Not Configured' to users.",
                                                        confirmWord: "HIDE",
                                                        actionType: "sale_deactivate",
                                                        onConfirm: () => handleToggleSaleActive(false)
                                                    });
                                                } else {
                                                    handleToggleSaleActive(true);
                                                }
                                            }}
                                            className={`w-full py-2 rounded-lg text-[11px] font-black uppercase tracking-widest transition-all duration-300 border flex items-center justify-center gap-2 ${
                                                saleData.isSaleActive === null
                                                ? 'bg-gray-800 text-gray-500 border-white/5 cursor-wait'
                                                : saleData.isSaleActive 
                                                  ? 'bg-red-500/10 text-red-500 border-red-500/30 hover:bg-red-500 hover:text-white' 
                                                  : 'bg-green-500/10 text-green-400 border-green-500/30 hover:bg-green-500 hover:text-black'
                                            }`}
                                        >
                                            {saleData.isSaleActive === null ? <RefreshCw size={12} className="animate-spin" /> : (saleData.isSaleActive ? <Lock size={12} /> : <Play size={12} />)}
                                            {saleData.isSaleActive === null ? 'Syncing...' : (saleData.isSaleActive ? 'Disable Dashboard' : 'Enable Dashboard')}
                                        </button>
                                    </div>
                                </div>

                                 {/* KYC TOGGLE UI */}
                                 <div className="pt-4 border-t border-white/5 relative z-10">
                                     <div className="flex items-center justify-between mb-1">
                                         <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest flex items-center gap-1">
                                            Enforcement 
                                            <span className="text-[8px] opacity-30 font-mono lowercase">@ {safeCrd.slice(0, 8)}</span>
                                         </span>
                                         <span className={`text-[10px] font-black uppercase tracking-tighter ${saleData.isWhitelistEnabled ? 'text-amber-400' : 'text-blue-400'}`}>
                                             {saleData.isWhitelistEnabled ? 'KYC Only' : 'Open Sale'}
                                         </span>
                                     </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            onClick={() => {
                                                if (saleData.isWhitelistEnabled) {
                                                    setDangerModal({
                                                        isOpen: true,
                                                        title: "⚠ Disable KYC Enforcement?",
                                                        description: "This will transition the sale to 'Open Sale' mode. Anyone with a wallet will be able to purchase tokens without prior whitelisting.",
                                                        confirmWord: "OPEN",
                                                        actionType: "whitelist_disable",
                                                        onConfirm: () => handleToggleWhitelist(false)
                                                    });
                                                } else {
                                                    setDangerModal({
                                                        isOpen: true,
                                                        title: "🛡 Enable KYC Enforcement?",
                                                        description: "This will restrict all future purchases to wallets that have been manually added to the whitelist. Ensure your compliance database is ready.",
                                                        confirmWord: "ENFORCE",
                                                        actionType: "whitelist_enable",
                                                        onConfirm: () => handleToggleWhitelist(true)
                                                    });
                                                }
                                            }}
                                            className={`w-full py-2 rounded-lg text-[11px] font-black uppercase tracking-widest transition-all duration-300 border flex items-center justify-center gap-2 ${
                                                saleData.isWhitelistEnabled 
                                                ? 'bg-amber-500/10 text-amber-500 border-amber-500/30 hover:bg-amber-500 hover:text-black' 
                                                : 'bg-blue-500/10 text-blue-400 border-blue-500/30 hover:bg-blue-500 hover:text-white'
                                            }`}
                                        >
                                            {saleData.isWhitelistEnabled ? <Lock size={12} /> : <Globe size={12} />}
                                            {saleData.isWhitelistEnabled ? 'Switch to Open' : 'Switch to KYC'}
                                        </button>
                                    </div>
                                </div>
                            </>
                        );
                    })()}
                </div>

                {/* Oracle Monitor — Chain-Aware */}
                <div className="glass-panel p-5 border-l-4 border-l-accent-purple flex flex-col justify-between">
                    <div className="flex justify-between items-start mb-2">
                        <div className="text-gray-400 text-xs font-bold uppercase tracking-wider">Oracle Monitor</div>
                        <div className="flex items-center gap-1.5">
                            <span className={`text-[8px] font-black uppercase px-1.5 py-0.5 rounded-sm border ${nativeTokenSymbol === 'POL' ? 'text-purple-400 border-purple-500/30 bg-purple-500/10' : 'text-blue-400 border-blue-500/30 bg-blue-500/10'}`}>
                                {nativeTokenSymbol === 'POL' ? 'Polygon' : connectedChainId === 84532 || connectedChainId === 8453 ? 'Base' : 'Arbitrum'}
                            </span>
                            <Activity className="text-accent-purple opacity-50" size={16} />
                        </div>
                    </div>
                    <div className="text-2xl font-display font-bold text-white">${oracleData.price} <span className="text-sm font-sans text-gray-500 font-normal">/ {nativeTokenSymbol}</span></div>
                    <div className="mt-2 text-[10px] text-gray-400 font-mono flex flex-col gap-1">
                        <span className="truncate">Source: {oracleData.description || `${nativeTokenSymbol}/USD`}</span>
                        <span className="truncate">Feed: {oracleData.address?.startsWith('0x') ? `${oracleData.address?.slice(0, 10)}...` : oracleData.address}</span>
                        <span>Round: {oracleData.roundId}</span>
                        <span>Updated: {oracleData.lastUpdate}</span>
                    </div>
                </div>

                {/* Treasury Dashboard */}
                <div className="glass-panel p-5 border-l-4 border-l-green-500 flex flex-col justify-between">
                    <div className="flex justify-between items-start mb-2">
                        <div className="text-gray-400 text-xs font-bold uppercase tracking-wider">Phase Wise Sales</div>
                        <Landmark className="text-green-500 opacity-50" size={20} />
                    </div>

                    <div className="mb-3 pb-3 border-b border-white/10 flex justify-between">
                        <div className="flex flex-col">
                            <span className="text-xs font-bold text-white">${((globalRaised.seedUsd || 0) + (globalRaised.privateUsd || 0) + (globalRaised.publicUsd || 0)).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                            <span className="text-[8px] text-gray-500 font-bold uppercase tracking-widest">Total Raised (Global)</span>
                        </div>
                        <div className="flex flex-col text-right">
                            <span className="text-xs font-bold text-accent-blue">{Number(saleData.totalTokensSold).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                            <span className="text-[8px] text-gray-500 font-bold uppercase tracking-widest">Tokens Sold</span>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2.5">
                        {/* POL Row */}
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <div className="w-5 h-5 flex items-center justify-center relative">
                                    <Activity className="absolute inset-0 text-purple-900/20 w-full h-full" />
                                    <img
                                        src="https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/svg/color/matic.svg"
                                        alt=""
                                        className="w-5 h-5 object-contain relative z-10"
                                        onError={(e) => { e.target.style.opacity = '0'; }}
                                    />
                                </div>
                                <span className="text-[11px] text-purple-400 font-bold uppercase tracking-widest">POL</span>
                            </div>
                            <span 
                                className="text-sm font-bold text-white font-mono"
                                title={`$${Number(treasury.pol).toLocaleString()}`}
                            >
                                ${Number(treasury.pol).toLocaleString()}
                            </span>
                        </div>

                        {/* ETH Row */}
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <div className="w-5 h-5 flex items-center justify-center relative">
                                    <Activity className="absolute inset-0 text-blue-900/20 w-full h-full" />
                                    <img
                                        src="https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/svg/color/eth.svg"
                                        alt=""
                                        className="w-5 h-5 object-contain relative z-10"
                                        onError={(e) => { e.target.style.opacity = '0'; }}
                                    />
                                </div>
                                <span className="text-[11px] text-blue-400 font-bold uppercase tracking-widest">ETH</span>
                            </div>
                            <span 
                                className="text-sm font-bold text-white font-mono"
                                title={`$${Number(treasury.eth).toLocaleString()}`}
                            >
                                ${Number(treasury.eth).toLocaleString()}
                            </span>
                        </div>

                        {/* USDT Row */}
                        <div className="flex items-center justify-between border-t border-white/5 pt-2">
                            <div className="flex items-center gap-2">
                                <div className="w-5 h-5 flex items-center justify-center relative">
                                    <DollarSign className="absolute inset-0 text-green-900/20 w-full h-full" />
                                    <img
                                        src="https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/svg/color/usdt.svg"
                                        alt=""
                                        className="w-5 h-5 object-contain relative z-10"
                                        onError={(e) => { e.target.style.opacity = '0'; }}
                                    />
                                </div>
                                <span className="text-[11px] text-green-400 font-bold uppercase tracking-widest">USDT</span>
                            </div>
                            <span
                                className="text-sm font-bold text-white font-mono tracking-tighter"
                                title={`$${Number(treasury.usdt).toLocaleString()}`}
                            >
                                ${Number(treasury.usdt).toLocaleString()}
                            </span>
                        </div>

                        {/* USDC Row */}
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <div className="w-5 h-5 flex items-center justify-center relative">
                                    <DollarSign className="absolute inset-0 text-blue-900/20 w-full h-full" />
                                    <img
                                        src="https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/svg/color/usdc.svg"
                                        alt=""
                                        className="w-5 h-5 object-contain relative z-10"
                                        onError={(e) => { e.target.style.opacity = '0'; }}
                                    />
                                </div>
                                <span className="text-[11px] text-accent-blue font-bold uppercase tracking-widest">USDC</span>
                            </div>
                            <span
                                className="text-sm font-bold text-white font-mono tracking-tighter"
                                title={`$${Number(treasury.usdc).toLocaleString()}`}
                            >
                                ${Number(treasury.usdc).toLocaleString()}
                            </span>
                        </div>
                    </div>
                </div>
            </div>

            {/* ALLOCATION TRACKER */}
            <div className="glass-panel p-6 border-l-4 border-l-accent-gold">
                <div className="flex justify-between items-center mb-6">
                    <div>
                        <h3 className="font-bold font-display text-white text-lg">Total Crowdsale Allocation: 15B EIT</h3>
                        <p className="text-xs text-gray-400 font-mono mt-1">
                            Planned: <span className="text-white">{(totalAllocated / 1_000_000_000).toFixed(2)}B</span> &nbsp;|&nbsp; 
                            Live Sold: <span className="text-emerald-400">{(Number(saleData.totalTokensSold || 0) / 1e6).toFixed(1)}M</span> &nbsp;|&nbsp; 
                            Reserved for Listing: <span className="text-white">2B</span>
                        </p>
                    </div>
                    <div className="text-right">
                        <span className={`text-2xl font-bold ${(phasesTokenUsage > ICO_MAX_ALLOCATION) ? 'text-red-500 animate-pulse' : 'text-accent-gold'}`}>
                            {((Number(saleData.totalTokensSold || 0) / TOTAL_CROWDSALE_MAX) * 100).toFixed(2)}%
                        </span>
                        <span className="text-xs text-gray-500 block uppercase tracking-widest leading-none">
                            {((Number(saleData.totalTokensSold || 0) / TOTAL_CROWDSALE_MAX) * 100) > 0 ? "Global Progress" : "Utilized"}
                        </span>
                    </div>
                </div>

                {/* Build segment config array */}
                {(() => {
                    const SEED_TARGET_USD = 1_500_000;   // $1.5M
                    const PRIVATE_TARGET_USD = 3_000_000; // $3M

                    // Seed raised (from vesting HR data)
                    const seedRaisedUsd = globalRaised.seedUsd || 0;
                    const seedPct = Math.min((seedRaisedUsd / SEED_TARGET_USD) * 100, 100);

                    // Private raised (from vesting HR data)
                    const privateRaisedUsd = globalRaised.privateUsd || 0;
                    const privatePct = Math.min((privateRaisedUsd / PRIVATE_TARGET_USD) * 100, 100);

                    // Segments config
                    const segments = [
                        {
                            key: 'seed',
                            label: 'Seed',
                            targetLabel: '$1.5M',
                            eitAlloc: SEED_ALLOCATION,
                            widthPct: (SEED_ALLOCATION / TOTAL_CROWDSALE_MAX) * 100,
                            raisedUsd: seedRaisedUsd,
                            pct: seedPct,
                            barColor: 'from-violet-600 via-purple-500 to-fuchsia-500',
                            borderColor: 'border-fuchsia-500/50',
                            textColor: 'text-fuchsia-300',
                            glowColor: 'shadow-[0_0_20px_rgba(192,38,211,0.6)]',
                            accentColor: '#d946ef'
                        },
                        {
                            key: 'private',
                            label: 'Private',
                            targetLabel: '$3M',
                            eitAlloc: PRIVATE_ALLOCATION,
                            widthPct: (PRIVATE_ALLOCATION / TOTAL_CROWDSALE_MAX) * 100,
                            raisedUsd: privateRaisedUsd,
                            pct: privatePct,
                            barColor: 'from-sky-500 via-blue-500 to-blue-600',
                            borderColor: 'border-sky-500/50',
                            textColor: 'text-sky-300',
                            glowColor: 'shadow-[0_0_20px_rgba(14,165,233,0.6)]',
                            accentColor: '#0ea5e9'
                        },
                        // Combine contract phases with "Virtual" phases from global mapping if contract is empty
                        ...(() => {
                            const phaseColors = [
                                { bar: 'from-emerald-500 via-green-500 to-green-600', border: 'border-emerald-500/50', text: 'text-emerald-300', glow: 'shadow-[0_0_20px_rgba(16,185,129,0.6)]', accent: '#10b981' },
                                { bar: 'from-amber-400 via-yellow-500 to-orange-500', border: 'border-amber-500/50', text: 'text-amber-300', glow: 'shadow-[0_0_20px_rgba(245,158,11,0.6)]', accent: '#f59e0b' },
                                { bar: 'from-rose-500 via-pink-500 to-red-600', border: 'border-rose-500/50', text: 'text-rose-300', glow: 'shadow-[0_0_20px_rgba(244,63,94,0.6)]', accent: '#f43f5e' }
                            ];

                            // Case A: On-Chain Phases exist
                            if (phases.length > 0) {
                                return phases.map((p, i) => {
                                    const targetUSD = Number(p.targetUSD) || 0;
                                    const priceUSD = Number(p.priceUSD) || 1;
                                    const eitAlloc = targetUSD / priceUSD;
                                    const widthPct = (eitAlloc / TOTAL_CROWDSALE_MAX) * 100;
                                    const raisedUsd = Number(p.amountRaised) || 0;
                                    const phasePct = targetUSD > 0 ? Math.min((raisedUsd / targetUSD) * 100, 100) : 0;
                                    const c = phaseColors[i % phaseColors.length] || phaseColors[0];
                                    return {
                                        key: `phase-${i}`,
                                        label: `Phase ${i + 1}`,
                                        targetLabel: `$${(targetUSD / 1_000_000).toFixed(1)}M`,
                                        eitAlloc, widthPct, targetUSD, raisedUsd, pct: phasePct,
                                        barColor: c.bar, borderColor: c.border, textColor: c.text, glowColor: c.glow, accentColor: c.accent
                                    };
                                });
                            }

                            // Case B: No On-Chain Phases (Spoke Network) - Show "Master Template" Phase 1-3
                            return [0, 1, 2].map(i => {
                                const label = `Phase ${i + 1}`;
                                const targetUSD = 5000000; // Standard $5M Phase template
                                const priceUSD = 0.01 + (i * 0.005);
                                const eitAlloc = targetUSD / priceUSD;
                                const widthPct = (eitAlloc / TOTAL_CROWDSALE_MAX) * 100;
                                const raisedUsd = globalPhaseUsdMap[label] || 0;
                                const phasePct = Math.min((raisedUsd / targetUSD) * 100, 100);
                                const c = phaseColors[i % phaseColors.length];
                                return {
                                    key: `v-phase-${i}`,
                                    label: `${label} (Global)`,
                                    targetLabel: `$15M Hub`,
                                    eitAlloc, widthPct, targetUSD, raisedUsd, pct: phasePct,
                                    barColor: c.bar, borderColor: c.border, textColor: c.text, glowColor: c.glow, accentColor: c.accent
                                };
                            });
                        })(),
                        {
                            key: 'liquidity',
                            label: 'Liquidity',
                            targetLabel: '2B EIT (CEX)',
                            eitAlloc: LIQUIDITY_ALLOCATION,
                            widthPct: (LIQUIDITY_ALLOCATION / TOTAL_CROWDSALE_MAX) * 100,
                            targetUSD: 0,
                            raisedUsd: 0,
                            pct: 0,
                            barColor: 'from-slate-700 via-slate-800 to-black',
                            borderColor: 'border-slate-500/30',
                            textColor: 'text-slate-400',
                            glowColor: 'shadow-none',
                            accentColor: '#334155',
                            isReserved: true
                        }
                    ].filter(s => s.widthPct > 0);

                    const usedPct = segments.reduce((sum, s) => sum + s.widthPct, 0);
                    const remainingPct = Math.max(0, 100 - usedPct);

                    const fmtUsd = (v) => {
                        if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
                        if (v >= 1_000) return `$${(v / 1_000).toFixed(1)}k`;
                        return `$${v.toFixed(0)}`;
                    };

                    return (
                        <div>
                            {/* TOP LABELS */}
                            <div className="flex mb-2" style={{ width: '100%' }}>
                                {segments.map(s => (
                                    <div key={s.key + '-top'} className="flex flex-col items-center px-0.5" style={{ width: `${s.widthPct}%`, minWidth: 0 }}>
                                        <span className={`text-[9px] font-bold uppercase tracking-widest truncate w-full text-center ${s.textColor}`}>{s.label}</span>
                                        <span className="text-[8px] text-gray-500 font-mono truncate w-full text-center">{s.targetLabel}</span>
                                    </div>
                                ))}
                                 {remainingPct > 0.5 && (
                                    <div className="flex flex-col items-center px-0.5" style={{ width: `${remainingPct}%`, minWidth: 0 }}>
                                        <span className="text-[9px] font-bold uppercase tracking-widest text-gray-500 w-full text-center truncate">Unallocated</span>
                                        <span className="text-[10px] text-gray-600 font-mono w-full text-center">{(remainingToAllocate / 1_000_000_000).toFixed(2)}B EIT</span>
                                    </div>
                                )}
                            </div>

                            {/* PROGRESS BAR */}
                            <div className="w-full h-10 bg-black/50 rounded-full overflow-hidden flex border border-white/10 relative">
                                {segments.map((s, idx) => (
                                    <div
                                        key={s.key}
                                        className={`h-full relative flex items-center justify-center overflow-hidden transition-all duration-500 ${idx > 0 ? 'border-l border-black/40' : ''}`}
                                        style={{ width: `${s.widthPct}%`, minWidth: 0 }}
                                    >
                                        {/* Deep dark background for empty space of the segment */}
                                        <div className="absolute inset-0 bg-black/80"></div>

                                        {/* Subtle colored tint for context */}
                                        <div className={`absolute inset-0 bg-gradient-to-r ${s.barColor} opacity-[0.08]`}></div>

                                        {/* Bright live fill */}
                                        <div
                                            className={`absolute left-0 top-0 h-full bg-gradient-to-r ${s.barColor} ${s.glowColor} transition-all duration-1000 ease-out flex items-center overflow-hidden`}
                                            style={{ width: `${s.pct}%` }}
                                        >
                                            {/* Glossy Overlay Shine */}
                                            <div className="absolute inset-0 bg-gradient-to-b from-white/20 via-transparent to-black/20 pointer-events-none"></div>

                                            {/* Live Pulse/Wave Animation (only if actually raised) */}
                                            {s.pct > 0 && !s.isReserved && (
                                                <div className="absolute inset-0 opacity-40 animate-pulse pointer-events-none bg-gradient-to-r from-transparent via-white/10 to-transparent"></div>
                                            )}
                                        </div>

                                        {/* Progress Handle (Inner Glow at the edge of the fill) */}
                                        {s.pct > 0 && s.pct < 100 && !s.isReserved && (
                                            <div
                                                className="absolute top-0 bottom-0 w-1.5 z-10 transition-all duration-1000"
                                                style={{ left: `calc(${s.pct}% - 3px)`, backgroundColor: s.accentColor, boxShadow: `0 0 15px ${s.accentColor}` }}
                                            ></div>
                                        )}

                                        {/* Center % text with high contrast */}
                                        <div className="relative z-20 flex flex-col items-center leading-none">
                                            <span className={`text-[10px] font-black tracking-widest ${s.pct > 30 ? 'text-white' : s.textColor} drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]`}>
                                                {s.isReserved ? "100%" : s.pct > 0 && s.pct < 0.1 ? "<0.1%" : s.pct.toFixed(1) + "%"}
                                            </span>
                                        </div>

                                        {/* Hover details */}
                                        <div className="absolute inset-0 z-30 opacity-0 hover:opacity-100 transition-all duration-300 flex flex-col items-center justify-center bg-black/85 backdrop-blur-sm pointer-events-none p-1 text-center scale-95 group-hover:scale-100">
                                            <span className="text-[7px] font-black text-white tracking-[0.2em] uppercase mb-0.5 border-b border-white/20 pb-0.5">{s.label}</span>
                                            <span className={`text-[9px] font-mono font-bold leading-none ${s.textColor}`}>{fmtUsd(s.raisedUsd)} / {s.targetLabel || fmtUsd(s.targetUSD)}</span>
                                            <span className="text-[7px] text-gray-400 mt-0.5">{(s.eitAlloc / 1_000_000_000).toFixed(2)}B EIT</span>
                                        </div>
                                    </div>
                                ))}
                                {/* Future / unallocated empty tail */}
                                {remainingPct > 0.5 && (
                                    <div
                                        className="h-full bg-white/5 border-l border-white/10"
                                        style={{ width: `${remainingPct}%` }}
                                    ></div>
                                )}
                            </div>

                            {/* BOTTOM LABELS */}
                            <div className="flex mt-2" style={{ width: '100%' }}>
                                {segments.map(s => (
                                    <div key={s.key + '-bot'} className="flex flex-col items-center px-0.5" style={{ width: `${s.widthPct}%`, minWidth: 0 }}>
                                        <span className="text-[8px] text-gray-400 font-mono truncate w-full text-center">{fmtUsd(s.raisedUsd)}</span>
                                        <span className={`text-[8px] font-bold truncate w-full text-center ${s.pct >= 100 ? 'text-green-400' : s.textColor}`}>
                                            {s.pct.toFixed(1)}%
                                        </span>
                                    </div>
                                ))}
                                {remainingPct > 0.5 && (
                                    <div className="flex flex-col items-center" style={{ width: `${remainingPct}%`, minWidth: 0 }}>
                                        <span className="text-[8px] text-gray-700 font-mono text-center w-full">$0</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })()}
            </div>

            {/* PHASE MANAGEMENT TABLE */}
            <div className="glass-panel p-6 border border-white/5">
                <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-6 gap-4">
                    <h3 className="text-xl font-display font-bold text-white flex items-center gap-2">
                        <TrendingUp size={22} className="text-accent-gold" /> Phase Management
                    </h3>
                    <div className="flex flex-wrap gap-2">
                        <input
                            type="text"
                            placeholder="Target USD"
                            className="glass-input w-36 px-4 py-2"
                            value={newPhaseTarget}
                            onChange={(e) => setNewPhaseTarget(e.target.value)}
                        />
                        <input
                            type="text"
                            placeholder="Price USD"
                            className="glass-input w-36 px-4 py-2"
                            value={newPhasePrice}
                            onChange={(e) => setNewPhasePrice(e.target.value)}
                        />
                        <div className="flex gap-2">
                            <button
                                onClick={fetchAllData}
                                disabled={isProcessing || isLoadingPhases}
                                className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition border bg-white/5 text-gray-400 border-white/10 hover:bg-white/10 hover:text-white ${isLoadingPhases ? 'animate-pulse' : ''}`}
                                title="Force Refresh Data"
                            >
                                <RefreshCw size={16} className={isLoadingPhases ? 'animate-spin' : ''} />
                            </button>
                            <input
                                type="file"
                                id="csvUpload"
                                accept=".csv"
                                className="hidden"
                                onChange={handleCsvUpload}
                            />
                            <button
                                onClick={() => document.getElementById('csvUpload').click()}
                                disabled= {isProcessing}
                                className="px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition border bg-white/5 text-gray-400 border-white/10 hover:bg-white/10 hover:text-white"
                                title="Upload CSV (Target USD, Price USD)"
                            >
                                <Upload size={16} /> CSV
                            </button>
                            <button
                                onClick={handleAddPhase}
                                disabled={isProcessing || !isNewPhaseValid()}
                                className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition border ${!isNewPhaseValid() ? 'bg-red-500/20 text-red-500 border-red-500/50 cursor-not-allowed' : 'bg-accent-blue/20 text-accent-blue border-accent-blue/50 hover:bg-accent-blue hover:text-black'}`}
                            >
                                <Plus size={16} /> Add Phase
                            </button>
                        </div>
                    </div>
                    {!isNewPhaseValid() && (
                        <p className="text-xs text-red-500 w-full text-right mt-2 w-full absolute mt-12 mb-0 font-bold">Error: Exceeds 15B Limit</p>
                    )}
                </div>

                <div className="overflow-x-auto -mx-4 md:mx-0">
                    <table className="w-full text-left text-sm min-w-[1100px]">
                        <thead className="text-xs text-gray-400 uppercase bg-black/30 font-bold border-b border-white/10">
                            <tr>
                                <th className="p-4 rounded-tl-lg">Phase</th>
                                <th className="p-4">Price</th>
                                <th className="p-4">Target USD</th>
                                <th className="p-4">Raised USD</th>
                                <th className="p-4">Tokens Sold</th>
                                <th className="p-4">Start</th>
                                <th className="p-4">End</th>
                                <th className="p-4">Delivery</th>
                                <th className="p-4">Status</th>
                                <th className="p-4 rounded-tr-lg">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5 bg-black/10">
                            {[...phases, ...stagedPhases].map((p, idx) => {
                                const isStaged = !!p.staged;
                                const isActive = !isStaged && Number(saleData.currentPhase) === p.id && saleData.stateLabel === "ACTIVE";
                                const displayIndex = isStaged ? phases.length + stagedPhases.indexOf(p) + 1 : p.id + 1;
                                return (
                                    <tr key={p.id} className={`hover:bg-white/5 transition font-mono ${isActive ? "bg-accent-gold/5" : isStaged ? "bg-amber-500/5 border-l-2 border-amber-400/30" : ""}`}>
                                        <td className="p-4">
                                            <div className="flex items-center gap-2 text-white">
                                                {isActive && <div className="w-2 h-2 rounded-full bg-accent-gold animate-pulse shadow-[0_0_8px_rgba(255,204,64,0.6)]"></div>}
                                                {isStaged && <div className="w-2 h-2 rounded-full bg-amber-400 animate-pulse"></div>}
                                                Phase {displayIndex}
                                            </div>
                                        </td>
                                        <td className="p-4 text-gray-300 font-bold text-base">${p.priceUSD}</td>
                                        <td className="p-4 text-gray-300 hover:text-white transition">${Number(p.targetUSD).toLocaleString()}</td>
                                        <td className="p-4 text-gray-300 hover:text-white transition">${Number(p.amountRaised).toLocaleString()}</td>
                                        <td className="p-4 text-accent-blue font-bold">
                                            {Number(p.priceUSD) > 0
                                                ? (Number(p.amountRaised) / Number(p.priceUSD)).toLocaleString(undefined, { maximumFractionDigits: 0 })
                                                : 0}
                                        </td>

                                        {/* START */}
                                        <td className="p-4 font-mono text-[11px]">
                                            {p.startTime > 0
                                                ? <span className="text-gray-300">{new Date(p.startTime * 1000).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                                                : <span className="text-gray-600 italic">—</span>}
                                        </td>

                                        {/* END */}
                                        <td className="p-4 font-mono text-[11px]">
                                            {p.endTime > 0
                                                ? <span className="text-gray-300">{new Date(p.endTime * 1000).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                                                : p.startTime > 0
                                                    ? <span className="text-green-400 font-bold text-[10px] uppercase tracking-wider bg-green-400/10 px-2 py-0.5 rounded">Active</span>
                                                    : <span className="text-gray-600 italic">—</span>}
                                        </td>

                                        {/* DELIVERY */}
                                        <td className="p-4">
                                            <div className="flex flex-col gap-1">
                                                <span className="text-cyan-400 font-sans text-xs bg-cyan-400/10 px-2 py-1 border border-cyan-400/20 rounded-md w-fit flex items-center gap-1">⚡ Instant</span>
                                                <span className="text-[10px] text-gray-400 mt-1 whitespace-nowrap">Tokens sent on purchase</span>
                                            </div>
                                        </td>

                                        {/* STATUS */}
                                        <td className="p-4">
                                            {isStaged ? (
                                                idx === 0 ? (
                                                    <span className="text-amber-400 font-sans text-xs bg-amber-400/10 px-2 py-1 border border-amber-400/20 rounded-md w-fit animate-pulse">Staged</span>
                                                ) : (
                                                    <span className="text-gray-500 font-sans text-xs bg-gray-500/10 px-2 py-1 border border-gray-500/20 rounded-md w-fit">Configured</span>
                                                )
                                            ) : p.isComplete ? (
                                                <span className="text-blue-400 font-sans text-xs bg-blue-400/10 px-2 py-1 border border-blue-400/20 rounded-md w-fit">Completed</span>
                                            ) : isActive ? (
                                                <span className="text-green-400 font-sans text-xs bg-green-400/10 px-2 py-1 border border-green-400/20 rounded-md w-fit">Active</span>
                                            ) : p.id === Number(saleData.currentPhase) && saleData.stateLabel === "PAUSED" ? (
                                                <span className="text-yellow-400 font-sans text-xs bg-yellow-400/10 px-2 py-1 border border-yellow-400/20 rounded-md w-fit">Paused</span>
                                            ) : (
                                                <span className="text-gray-500 font-sans text-xs bg-gray-500/10 px-2 py-1 border border-gray-500/20 rounded-md w-fit">Configured</span>
                                            )}
                                        </td>

                                        {/* ACTION */}
                                        <td className="p-4">
                                            <div className="flex flex-col gap-2">
                                                {isStaged ? (
                                                    <>
                                                        {idx === 0 ? (
                                                            <button
                                                                onClick={() => {
                                                                    const totalTarget = stagedPhases.reduce((sum, p) => sum + Number(p.targetUSD || 0), 0);
                                                                    setDangerModal({
                                                                        isOpen: true,
                                                                        title: "⚠ Activate Crowdsale?",
                                                                        description: `This will permanently initialize all phases on-chain.\n\nPhases: ${stagedPhases.length}\nTotal Target: $${totalTarget.toLocaleString()}`,
                                                                        confirmWord: "ACTIVATE",
                                                                        actionType: "activate",
                                                                        onConfirm: handleActivatePhase
                                                                    });
                                                                }}
                                                                disabled= {isProcessing}
                                                                className="text-xs font-sans font-bold bg-accent-purple/20 text-accent-purple hover:bg-accent-purple hover:text-white px-3 py-1.5 rounded transition border border-accent-purple/50 w-full flex justify-center items-center gap-1"
                                                            >
                                                                <Play size={14} /> Activate
                                                            </button>
                                                        ) : (
                                                            <div className="text-xs font-sans font-bold text-gray-500 text-center py-1.5 border border-transparent">
                                                                Auto
                                                            </div>
                                                        )}
                                                        <button
                                                            onClick={() => setStagedPhases(prev => prev.filter(sp => sp.id !== p.id))}
                                                            className="text-xs font-sans font-bold bg-red-500/20 text-red-400 hover:bg-red-500 hover:text-white px-3 py-1.5 rounded transition border border-red-500/50 w-full"
                                                        >
                                                            Remove
                                                        </button>
                                                    </>
                                                ) : p.isComplete ? (
                                                    <button disabled className="text-xs font-sans font-bold bg-gray-500/10 text-gray-500 px-3 py-1.5 rounded border border-gray-500/20 cursor-not-allowed w-full">
                                                        Completed
                                                    </button>
                                                ) : (
                                                    <>
                                                        {/* Current On-Chain Phase gets Pause/Advance, others get Auto label */}
                                                        {p.id === Number(saleData.currentPhase) ? (
                                                            <>
                                                                {saleData.stateLabel === "PAUSED" ? (
                                                                    <button
                                                                        onClick={() => togglePause(false)}
                                                                        className="text-xs font-sans font-bold px-3 py-1.5 rounded transition border w-full flex justify-center items-center gap-1 bg-green-500/20 text-green-400 hover:bg-green-500 hover:text-white border-green-500/50"
                                                                    >
                                                                        <Play size={14} /> Resume Sale
                                                                    </button>
                                                                ) : (
                                                                    <button
                                                                        onClick={() => togglePause(true)}
                                                                        className="text-xs font-sans font-bold px-3 py-1.5 rounded transition border flex justify-center items-center gap-1 bg-yellow-500/20 text-yellow-500 hover:bg-yellow-500 hover:text-black border-yellow-500/50 w-full"
                                                                    >
                                                                        <PauseCircle size={14} /> Pause Phase
                                                                    </button>
                                                                )}
                                                                <button
                                                                    onClick={() => {
                                                                        setDangerModal({
                                                                            isOpen: true,
                                                                            title: "Force Advance Phase",
                                                                            description: `Are you sure you want to manually force advance Phase ${p.id + 1}?`,
                                                                            confirmWord: "ADVANCE",
                                                                            actionType: "advance",
                                                                            onConfirm: async () => {
                                                                                try {
                                                                                    console.warn("Hook up advancePhase() or similar contract override here.");
                                                                                } catch (e) { console.error(e); }
                                                                            }
                                                                        });
                                                                    }}
                                                                    className="text-xs font-sans font-bold px-3 py-1.5 rounded transition border w-full flex justify-center items-center gap-1 bg-red-500/20 text-red-500 hover:bg-red-500 hover:text-white border-red-500/50"
                                                                >
                                                                    <Activity size={14} /> Force Advance
                                                                </button>
                                                            </>
                                                        ) : (
                                                            <div className="text-xs font-sans font-bold text-gray-500 text-center py-1.5 border border-transparent">
                                                                Auto
                                                            </div>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}

                            {(phases.length === 0 && stagedPhases.length === 0) && (
                                <tr>
                                    <td colSpan="10" className="p-12 text-center text-gray-500">
                                        {isLoadingPhases ? (
                                            <div className="flex flex-col items-center gap-4">
                                                <RefreshCw size={32} className="animate-spin text-accent-blue" />
                                                <span className="font-bold text-accent-blue uppercase tracking-widest text-xs">Syncing On-Chain Phases...</span>
                                            </div>
                                        ) : !signer ? (
                                            <div className="flex flex-col items-center gap-2">
                                                <Wallet size={32} className="text-gray-600 mb-2" />
                                                <span className="font-bold">Wallet Disconnected</span>
                                                <span className="text-xs opacity-60">Connect wallet to load on-chain phases.</span>
                                            </div>
                                        ) : (
                                            <div className="flex flex-col items-center gap-2">
                                                <Monitor size={32} className="text-gray-600 mb-2" />
                                                <span className="font-bold">No Phases Found</span>
                                                <span className="text-xs opacity-60 italic">Stage phases locally or use CSV upload to begin.</span>
                                            </div>
                                        )}
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table >
                </div >
            </div >

            {/* ORACLE BOUNDS CONFIGURATION — Chain-Aware */}
            <div className="glass-panel p-6 border border-white/5">
                <div className="flex items-center justify-between mb-5 border-b border-white/10 pb-2">
                    <h3 className="font-bold text-lg text-accent-purple flex items-center gap-2">
                        <Activity size={20} /> Oracle Price Sanity Bounds
                    </h3>
                    <span className={`text-[9px] font-black uppercase px-2 py-1 rounded border ${nativeTokenSymbol === 'POL' ? 'text-purple-400 border-purple-500/30 bg-purple-500/10' : 'text-blue-400 border-blue-500/30 bg-blue-500/10'}`}>
                        {nativeTokenSymbol}/USD
                    </span>
                </div>

                {/* Current Oracle Price Reference */}
                <div className="mb-5 p-3 rounded-lg bg-white/[0.03] border border-white/5 flex items-center justify-between">
                    <div className="text-[10px] text-gray-400 font-mono">
                        Current {nativeTokenSymbol} Price:
                    </div>
                    <div className="text-sm font-bold text-white">
                        ${oracleData.price} <span className="text-gray-500 font-normal">/ {nativeTokenSymbol}</span>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-end">
                    <div className="space-y-2">
                        <label className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">Min {nativeTokenSymbol} Price (USD)</label>
                        <input 
                            type="number" 
                            step={nativeTokenSymbol === 'POL' ? '0.01' : '100'}
                            className="glass-input w-full px-4 py-3" 
                            value={minEthPrice}
                            onChange={(e) => setMinEthPrice(e.target.value)}
                            placeholder={nativeTokenSymbol === 'POL' ? 'e.g. 0.01' : 'e.g. 1000'}
                        />
                    </div>
                    <div className="space-y-2">
                        <label className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">Max {nativeTokenSymbol} Price (USD)</label>
                        <input 
                            type="number" 
                            step={nativeTokenSymbol === 'POL' ? '0.01' : '100'}
                            className="glass-input w-full px-4 py-3" 
                            value={maxEthPrice}
                            onChange={(e) => setMaxEthPrice(e.target.value)}
                            placeholder={nativeTokenSymbol === 'POL' ? 'e.g. 5.00' : 'e.g. 10000'}
                        />
                    </div>
                    <button 
                        onClick={() => {
                            setDangerModal({
                                isOpen: true,
                                title: `Update ${nativeTokenSymbol} Oracle Bounds`,
                                description: `This will update the ${nativeTokenSymbol} price sanity check range to $${minEthPrice} - $${maxEthPrice}. If the current ${nativeTokenSymbol} price falls outside this range, the sale will be temporarily blocked for safety.`,
                                confirmWord: "UPDATE",
                                actionType: "oracle_bounds",
                                onConfirm: handleSetOracleBounds
                            });
                        }}
                        disabled={isProcessing}
                        className="bg-accent-purple/20 text-accent-purple border border-accent-purple/50 hover:bg-accent-purple hover:text-white px-6 py-3 rounded-xl font-bold transition flex items-center justify-center gap-2"
                    >
                        <Activity size={18} /> Update Bounds
                    </button>
                </div>
                <p className="mt-4 text-[10px] text-gray-400 font-mono italic">
                    Note: These bounds prevent "flash crash" or "false pump" oracle data from executing trades at unfair prices.
                    {nativeTokenSymbol === 'POL' 
                        ? ' POL typical range: $0.01 – $5.00.' 
                        : ' ETH typical range: $1,000 – $10,000.'
                    }
                </p>
            </div>

            {/* EMERGENCY CONTROLS */}
            < div className="glass-panel p-6 border border-white/5 bg-gradient-to-r from-card to-black/20" >
                <h3 className="font-bold mb-5 text-lg border-b border-white/10 pb-2 text-accent-pink flex items-center gap-2">
                    <ShieldAlert size={20} /> Quick Actions & Emergency
                </h3>
                <div className="flex flex-wrap gap-4">

                    <button onClick={handleForceEndSale} disabled= {isProcessing} className="bg-red-600/20 text-red-500 border border-red-500/50 hover:bg-red-600 hover:text-white px-6 py-3 rounded-xl font-bold flex items-center gap-2 transition flex-1 justify-center shadow-lg group">
                        <ShieldAlert size={18} className="group-hover:animate-ping" /> Force End Sale
                    </button>
                </div>
                <div className="mt-4 flex items-center gap-2 text-xs font-mono bg-black/40 p-3 rounded-lg border border-white/5">
                    <span className="text-gray-500">System Refund Status:</span>
                    {/* Infer refund status loosely from if the sale was abandoned / logic permits */}
                    <span className="text-white font-bold">Protocol Milestone Released Only</span>
                </div>
            </div >

        </div >
    );
};

export default CrowdsalePanel;
