import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { ethers } from 'ethers';
import TokenABI from '../EnsureInsuredToken.json';
import CrowdsaleABI from '../EITCrowdsale.json';
import VaultABI from '../EITVestingVault.json';
import addresses from '../frontend-config.json';
import { API_URL } from '../utils/logger';
import { fetchEventsInChunks } from '../utils/blockchainSync';
import { MULTICHAIN_CONFIG } from '../multichain-config';

const AdminDataContext = createContext();

export const useAdminData = () => useContext(AdminDataContext);

export const AdminDataProvider = ({ children, signer, adminKey, chainId }) => {
    const [globalState, setGlobalState] = useState({
        isInitialLoad: true,
        isRefreshing: false,
        lastUpdated: null,

        networkStats: {
            rpcStatus: "Loading...",
            connectedChainId: null,
            chain: "Polygon Amoy",
            chainId: "80002",
            delay: "--",
            activeNode: "Connecting...",
            block: "...",
            gas: "..."
        },

        pauserBalances: {
            polygon: { balance: "0", status: "Checking" },
            base: { balance: "0", status: "Checking" },
            arbitrum: { balance: "0", status: "Checking" }
        },

        oracleStats: {
            polygon: { price: "--", updatedAt: "--", staleness: 0, status: "Checking", label: "POL/USD (Amoy)" },
            base: { price: "--", updatedAt: "--", staleness: 0, status: "Checking", label: "ETH/USD (Base)" },
            arbitrum: { price: "--", updatedAt: "--", staleness: 0, status: "Checking", label: "ETH/USD (Arb)" }
        },

        icoStats: {
            totalRaisedUsd: "0",
            totalSold: "0",
            softCapStatus: "Pending",
            currentPhase: "Loading...",
            active: "NOT STARTED",
            hardCapProgress: { raised: "0", target: "0" },
            softCapProgress: { raised: "0", target: "0" },
            investorCount: 0,
            hasStaged: false,
            endDate: null,
            stageConfigured: false,
            startTime: "Not Set",
            endTime: "Not Set",
            seedSold: "0",
            privateSold: "0",
            tokensSold: "0",
            isWhitelistEnabled: null
        },

        roleAllocations: {
            Seed: { count: 0, amount: 0, usd: 0 },
            Private: { count: 0, amount: 0, usd: 0 },
            Public: { count: 0, amount: 0, usd: 0 },
            Team: { count: 0, amount: 0, usd: 0 },
            Partner: { count: 0, amount: 0, usd: 0 },
            Advisor: { count: 0, amount: 0, usd: 0 },
            Founder: { count: 0, amount: 0, usd: 0 }
        },

        tokenomicsUsage: {
            ico: 0,
            inventory: 0,
            founders: 0,
            team: 0,
            partners: 0,
            rewards: 0
        },

        chartData: [],
        events: [],
        vestingData: [],
        salesLog: [],
        
        tokenMatrix: { proposals: [], activeTokens: [], isLoaded: false },

        statusMessage: "Initializing Global Data..."
    });

    const isMounted = useRef(true);
    useEffect(() => { return () => { isMounted.current = false; }; }, []);

    const fetchGlobalData = async (isBackground = false) => {
        if (!signer) return;
        
        try {
            if (!isBackground) {
                setGlobalState(prev => ({ ...prev, isRefreshing: true }));
            }

            console.log("[AdminData] fetchGlobalData started");
            const provider = signer.provider || new ethers.BrowserProvider(window.ethereum);
            console.log("[AdminData] Provider established");
            
            const withTimeout = (prom, ms, fallback) => Promise.race([prom.catch((e) => { console.log("Promise rejected:", e); return fallback; }), new Promise(r => setTimeout(() => { console.log(`Timeout hit after ${ms}ms`); r(fallback); }, ms))]);

            // 1. Sync basic network stats
            console.log("[AdminData] 1. Syncing Network Stats...");
            const start = performance.now();
            let network = { name: "Unknown" }, block = { number: 0 }, feeData = {};
            let delay = "--";
            try {
                [network, block] = await Promise.all([
                    withTimeout(provider.getNetwork(), 4000, { name: "Unknown", chainId: 0 }),
                    withTimeout(provider.getBlock('latest'), 4000, { number: 0 })
                ]);
                console.log("[AdminData] Network Stats ok:", network, block);
                delay = ((performance.now() - start) / 1000).toFixed(2);
                
                if (isMounted.current) {
                    setGlobalState(prev => ({
                        ...prev,
                        networkStats: {
                            rpcStatus: "Connected",
                            connectedChainId: Number(network.chainId),
                            chain: addresses.CHAIN_NAME || "Polygon Amoy",
                            delay: delay + "s",
                            activeNode: "MetaMask",
                            block: block.number.toString(),
                            gas: "N/A"
                        }
                    }));
                }
            } catch (e) {
                console.warn("Network stats fetch failed", e);
            }
            
            // 2. API DB Data
            console.log("[AdminData] 2. Syncing API DB...");
            const headers = adminKey ? { 'x-admin-key': adminKey } : {};
            let backendData = { salesLog: [], vestingList: [], phaseStarts: {}, icoStatus: {}, burnSummary: null, referralStats: null };
            let apiSignal = null;
            try { apiSignal = AbortSignal.timeout(6000); } catch (e) {} // Fallback for older browsers
            
            try {
                console.log("[AdminData] Dispatching API requests...");
                const reqOpts = { headers, ...(apiSignal ? { signal: apiSignal } : {}) };
                const endpoints = [
                    fetch(`${API_URL}/sales/log`, reqOpts).catch(() => ({ ok: false })),
                    fetch(`${API_URL}/vesting/list`, reqOpts).catch(() => ({ ok: false })),
                    fetch(`${API_URL}/ico-status`, reqOpts).catch(() => ({ ok: false })),
                    fetch(`${API_URL}/burn-summary`, reqOpts).catch(() => ({ ok: false })),
                    fetch(`${API_URL}/referral-stats?limit=10000`, reqOpts).catch(() => ({ ok: false }))
                ];
                const responses = await Promise.allSettled(endpoints);
                if (responses[0].status === 'fulfilled' && responses[0].value.ok) {
                    const data = await responses[0].value.json().catch(() => ({}));
                    backendData.salesLog = Array.isArray(data) ? data : (data.data || []);
                }
                if (responses[1].status === 'fulfilled' && responses[1].value.ok) {
                    const data = await responses[1].value.json().catch(() => ({}));
                    backendData.vestingList = Array.isArray(data) ? data : (data.data || []);
                }
                if (responses[2].status === 'fulfilled' && responses[2].value.ok) {
                    const iData = await responses[2].value.json().catch(() => ({}));
                    backendData.icoStatus = iData;
                    backendData.phaseStarts = iData?.dynamicPhases || {};
                }
                if (responses[3].status === 'fulfilled' && responses[3].value.ok) {
                    backendData.burnSummary = await responses[3].value.json().catch(() => null);
                }
                if (responses[4].status === 'fulfilled' && responses[4].value.ok) {
                    backendData.referralStats = await responses[4].value.json().catch(() => ({}));
                }
            } catch (e) {
                console.warn("[AdminData] Backend API error", e);
            }

            // 3. Oracles
            console.log("[AdminData] 3. Syncing Oracles...");
            let updatedOracleStats = { ...globalState.oracleStats };
            try {
                let cgTimeout = null;
                try { cgTimeout = AbortSignal.timeout(3000); } catch(e) {}
                const cgRes = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=polygon-ecosystem-token&vs_currencies=usd", { signal: cgTimeout }).catch(() => ({ ok: false }));
                if (cgRes && cgRes.ok) {
                    const cgJson = await cgRes.json().catch(() => ({}));
                    const polPrice = cgJson?.["polygon-ecosystem-token"]?.usd;
                    if (polPrice) {
                        updatedOracleStats.polygon = {
                            ...updatedOracleStats.polygon,
                            price: polPrice.toFixed(4),
                            updatedAt: "Just now",
                            status: "Healthy"
                        };
                        console.log("[AdminData] Setting Oracle Updates");
                        if (isMounted.current) setGlobalState(p => ({ ...p, oracleStats: updatedOracleStats }));
                    }
                }
            } catch (e) {}

            // 4. Contract Data
            console.log("[AdminData] 4. Fetching Contract Data...");
            const safeCrd = addresses.CROWDSALE;
            let crowdsale = null;
            let resRaised = 0n, resSold = 0n, resState = 0, resPaused = false, resKyEnabled = false, hc = 0n, sc = 0n, pIndex = 0n;

            try {
                if (safeCrd && safeCrd !== ethers.ZeroAddress && safeCrd.length === 42) {
                    console.log("[AdminData] Instantiating crowdsale contract");
                    crowdsale = new ethers.Contract(safeCrd, CrowdsaleABI.abi, provider);
                    [resRaised, resSold, resState, resPaused, resKyEnabled, hc, sc, pIndex] = await Promise.all([
                        withTimeout(crowdsale.totalRaisedUSD(), 5000, 0n),
                        withTimeout(crowdsale.totalTokensSold(), 5000, 0n),
                        withTimeout(crowdsale.saleState(), 5000, 0),
                        withTimeout(crowdsale.paused(), 5000, false),
                        withTimeout(crowdsale.whitelistEnabled(), 5000, false),
                        withTimeout(crowdsale.HARD_CAP(), 5000, 0n),
                        withTimeout(crowdsale.SOFT_CAP(), 5000, 0n),
                        withTimeout(crowdsale.currentPhase(), 5000, 0n)
                    ]);
                }
            } catch (e) {
                console.warn("Contract global sync failed completely", e);
            }

            let phaseTargetUsd = "0";
            let currentPhaseLabel = "Phase 1";
            let hasPhases = false;
            try {
                if (crowdsale) {
                    const phaseStruct = await crowdsale.phases(pIndex);
                    phaseTargetUsd = ethers.formatUnits(phaseStruct.targetUSD, 18);
                    currentPhaseLabel = `Phase ${Number(pIndex) + 1}`;
                    hasPhases = true;
                }
            } catch (e) {
                console.warn("[AdminData] Contract global sync error", e);
            }

            // 5. Calculations (Role Allocations, Tokenomics, Charts)
            console.log("[AdminData] 5. Calculations...");
            // --- Role Allocations ---
            const allocMap = { SEED: new Map(), PRIVATE: new Map(), PUBLIC: new Map(), TEAM: new Map(), PARTNER: new Map(), ADVISOR: new Map(), FOUNDER: new Map() };
            const addRoleAlloc = (role, txHash, amount, usd) => {
                const r = (role || '').toUpperCase();
                let key = null;
                if (r.includes('SEED')) key = 'SEED';
                else if (r.includes('PRIVATE')) key = 'PRIVATE';
                else if (r.includes('PUBLIC') || r.includes('ICO')) key = 'PUBLIC';
                else if (r.includes('FOUNDER')) key = 'FOUNDER';
                else if (r.includes('TEAM') || r.includes('CORE')) key = 'TEAM';
                else if (r.includes('PARTNER') || r.includes('STRATEGIC')) key = 'PARTNER';
                else if (r.includes('ADVISOR')) key = 'ADVISOR';

                const parsedAmount = Number(amount) || 0;
                let parsedUsd = Number(usd) || 0;
                if (parsedUsd === 0) {
                    if (key === 'SEED') parsedUsd = parsedAmount * 0.001;
                    else if (key === 'PRIVATE') parsedUsd = parsedAmount * 0.002;
                    else if (key === 'PUBLIC') parsedUsd = parsedAmount * 0.005;
                }

                if (key && txHash) {
                    const current = allocMap[key].get(txHash) || { amount: 0, usd: 0 };
                    allocMap[key].set(txHash, { amount: Math.max(current.amount, parsedAmount), usd: Math.max(current.usd, parsedUsd) });
                } else if (key) {
                    allocMap[key].set(Math.random().toString(), { amount: parsedAmount, usd: parsedUsd });
                }
            };
            (backendData.salesLog || []).forEach(s => addRoleAlloc(s.role, s.txHash, s.amount, s.amountUSD));
            (backendData.vestingList || []).forEach(v => { if (!v.isRevoked) addRoleAlloc(v.role || v.category, v.txHash, v.amount, v.amountUSD); });

            const summarize = (map) => {
                const values = Array.from(map.values());
                return { count: values.length, amount: values.reduce((sum, v) => sum + v.amount, 0), usd: values.reduce((sum, v) => sum + v.usd, 0) };
            };

            // --- Tokenomics Usage ---
            let usage = { ico: 0, inventory: 0, founders: 0, team: 0, partners: 0, rewards: 0 };
            usage.ico = (backendData.salesLog || []).reduce((sum, sale) => sum + Number(sale.amount || 0), 0);
            usage.inventory = backendData.burnSummary?.totalBurned || 0;
            (backendData.vestingList || []).forEach(v => {
                if (v.isRevoked) return;
                const allocated = Number(v.amount || 0);
                if (v.role === 'FOUNDER') usage.founders += allocated;
                if (v.role === 'TEAM' || v.role === 'ADVISOR') usage.team += allocated;
                if (v.role === 'PARTNER') usage.partners += allocated;
            });
            if (backendData.referralStats) {
                const allRefs = backendData.referralStats.data || [];
                usage.rewards = allRefs.reduce((sum, ref) => ref.status === 'PAID' ? sum + Number(ref.referrerReward || 0) + Number(ref.refereeBonus || 0) : sum, 0);
            }

            // --- Chart Data ---
            const dailyData = {};
            const uniqueInvestors = new Set();
            let cumulativeInvestors = 0;
            (backendData.salesLog || []).forEach(sale => {
                const dateVal = sale.timestamp || sale.createdAt || sale.date;
                if (!dateVal) return;
                const dateObj = new Date(dateVal);
                const dayKey = dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                const purchaser = sale.address?.toLowerCase();
                if (!dailyData[dayKey]) dailyData[dayKey] = { date: dayKey, tokensSold: 0, newInvestorsFoundToday: 0 };
                dailyData[dayKey].tokensSold += Number(sale.amount || 0);
                if (purchaser && !uniqueInvestors.has(purchaser)) {
                    uniqueInvestors.add(purchaser);
                    dailyData[dayKey].newInvestorsFoundToday += 1;
                }
            });
            const sortedKeys = Object.keys(dailyData).sort((a, b) => new Date(a + ', 2026') - new Date(b + ', 2026'));
            const finalChartData = sortedKeys.map(key => {
                const dayInfo = dailyData[key];
                cumulativeInvestors += dayInfo.newInvestorsFoundToday;
                return { name: dayInfo.date, tokensSold: Math.round(dayInfo.tokensSold), cumulativeInvestors };
            });

            // 6. Update Final State
            console.log("[AdminData] 6. Updating Final State!");
            if (isMounted.current) {
                setGlobalState(prev => ({
                    ...prev,
                    isInitialLoad: false,
                    isRefreshing: false,
                    lastUpdated: new Date(),
                    statusMessage: "SYSTEM SECURE & READY",
                    // networkStats already updated incrementally
                    oracleStats: updatedOracleStats,
                    salesLog: backendData.salesLog,
                    vestingData: backendData.vestingList,
                    tokenomicsUsage: usage,
                    chartData: finalChartData.length > 0 ? finalChartData : [{ name: "Day 1", tokensSold: 0, cumulativeInvestors: 0 }],
                    roleAllocations: {
                        Seed: summarize(allocMap.SEED),
                        Private: summarize(allocMap.PRIVATE),
                        Public: summarize(allocMap.PUBLIC),
                        Team: summarize(allocMap.TEAM),
                        Partner: summarize(allocMap.PARTNER),
                        Advisor: summarize(allocMap.ADVISOR),
                        Founder: summarize(allocMap.FOUNDER)
                    },
                    icoStats: {
                        totalRaisedUsd: (usage.ico * 0.005).toString(), // Fallback estimation
                        totalSold: usage.ico.toString(),
                        softCapStatus: Number(resState) >= 1 ? "Reached" : "Pending",
                        currentPhase: hasPhases ? currentPhaseLabel : "Not Initialized",
                        active: resPaused ? "PAUSED" : (hasPhases ? "ACTIVE" : "NOT STARTED"),
                        hardCapProgress: { raised: (usage.ico * 0.005).toString(), target: ethers.formatUnits(hc, 18) },
                        softCapProgress: { raised: (usage.ico * 0.005).toString(), target: ethers.formatUnits(sc, 18) },
                        investorCount: uniqueInvestors.size,
                        stageConfigured: hasPhases,
                        isWhitelistEnabled: resKyEnabled
                    }
                }));
            }

            // Background event sync (Once per mount or on demand)
            if (!isBackground && isMounted.current && crowdsale) {
                const startBlock = Number(addresses?.DEPLOYMENT_BLOCK || 36134487);
                const bridgeProvider = new ethers.JsonRpcProvider("https://polygon-amoy.drpc.org");
                const bridgeContract = new ethers.Contract(safeCrd, CrowdsaleABI.abi, bridgeProvider);
                fetchEventsInChunks(crowdsale.filters.TokensPurchased(), startBlock, block.number, crowdsale, bridgeContract, (msg) => {
                    if (isMounted.current) setGlobalState(p => ({ ...p, statusMessage: msg }));
                }).then(evts => {
                    if (isMounted.current) setGlobalState(p => ({ ...p, events: evts, statusMessage: "SYSTEM SECURE & READY" }));
                });
            }

        } catch (e) {
            console.error("Global Data Sync Error:", e);
            if (isMounted.current) setGlobalState(prev => ({ ...prev, isRefreshing: false }));
        }
    };

    const fetchTokenMatrixData = async (isBackground = false) => {
        if (!signer) return;
        try {
            console.log("[AdminData] Synching Token Matrix...");
            const provider = signer.provider || new ethers.BrowserProvider(window.ethereum);
            const crdAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const startBlock = Number(addresses?.DEPLOYMENT_BLOCK || 36134487);
            
            let latestBlock;
            try { latestBlock = await provider.getBlockNumber(); } catch (e) { latestBlock = startBlock + 10000; }

            const contract = new ethers.Contract(crdAddr, CrowdsaleABI.abi, provider);
            const bridgeProvider = new ethers.JsonRpcProvider("https://polygon-amoy.drpc.org");
            const bridgeContract = new ethers.Contract(crdAddr, CrowdsaleABI.abi, bridgeProvider);

            const filter = contract.filters.TokenProposed();
            let events = await fetchEventsInChunks(filter, startBlock, latestBlock, contract, bridgeContract, () => {});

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
                    try { timeRemaining = await contract.proposalTimeRemaining(pId); } catch(e) {}
                    
                    let isExecutable = false;
                    if (!pInfo.executed && !pInfo.cancelled && Date.now() >= Number(pInfo.executableAt) * 1000) {
                        isExecutable = true;
                    }

                    const formatTime = (seconds) => {
                        if (seconds <= 0) return "Ready";
                        const h = Math.floor(seconds / 3600);
                        const m = Math.floor((seconds % 3600) / 60);
                        return `${h}h ${m}m`;
                    };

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
                } catch (err) {}
            }

            const regCount = await contract.paymentTokenCount().catch(() => 0n);
            const tokenSet = new Set();
            for (let i = 0; i < Number(regCount); i++) {
                try { tokenSet.add(await contract.tokenList(i)); } catch(e) {}
            }

            const tLoaded = [];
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
                    tLoaded.push({ address: "NATIVE_NETWORK_TOKEN", accepted: true, decimals: 18, type: "NATIVE", balance: bal, symbol: `${net.symbol} (${net.name})`, isCore: true });
                } catch(e) {
                    tLoaded.push({ address: "NATIVE_NETWORK_TOKEN", accepted: true, decimals: 18, type: "NATIVE", balance: "0", symbol: `${net.symbol} (${net.name})`, isCore: true });
                }
            }

            const ERC20_ABI = ["function balanceOf(address account) view returns (uint256)", "function symbol() view returns (string)"];
            for (const tokenAddr of Array.from(tokenSet)) {
                if (!tokenAddr || tokenAddr === ethers.ZeroAddress) continue;
                try {
                    const config = await contract.tokenRegistry(tokenAddr);
                    if (config.decimals === 0n || config.decimals === 0) continue; 
                    const tkContract = new ethers.Contract(tokenAddr, ERC20_ABI, provider);
                    let bal = "0", sym = "???";
                    try {
                        sym = await tkContract.symbol();
                        if (tokenAddr.toLowerCase() === '0x3e6f4632c78ed5205e14b3669ae1acb75f2f254c') sym = 'USDC';
                        if (tokenAddr.toLowerCase() === '0x88e2fcc2b3ccf3b47e4f5344132b766e50e8a331') sym = 'USDT';
                        const rawBal = await tkContract.balanceOf(crdAddr);
                        bal = ethers.formatUnits(rawBal, config.decimals);
                    } catch(e) {}
                    tLoaded.push({ address: tokenAddr, accepted: config.accepted, decimals: Number(config.decimals), type: config.tokenType === 0n ? "STABLE" : "VOLATILE", balance: parseFloat(bal).toLocaleString(undefined, { maximumFractionDigits: 4 }), symbol: sym });
                } catch (e) {}
            }

            if (isMounted.current) {
                setGlobalState(prev => ({
                    ...prev,
                    tokenMatrix: { proposals: pLoaded.reverse(), activeTokens: tLoaded, isLoaded: true }
                }));
            }
        } catch (error) {
             console.error("[AdminData] Global Matrix Sync Error", error);
        }
    };

    useEffect(() => {
        if (!signer) return;
        fetchGlobalData(false);
        fetchTokenMatrixData(false);
        const interval = setInterval(() => {
            fetchGlobalData(true);
            fetchTokenMatrixData(true);
        }, 60000);
        return () => clearInterval(interval);
    }, [signer, chainId, adminKey]);

    return (
        <AdminDataContext.Provider value={{ globalState, fetchGlobalData, fetchTokenMatrixData }}>
            {children}
        </AdminDataContext.Provider>
    );
};
