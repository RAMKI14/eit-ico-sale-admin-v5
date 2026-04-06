import React, { useState, useEffect, useRef } from 'react';
import { Database, Users, ShoppingBag, Globe, Gift, Activity, ArrowUpRight, Zap, Target, Copy, TrendingUp, Wallet, RefreshCw, Layers, Lock, CheckCircle2 } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar, Legend } from 'recharts';
import { ethers } from 'ethers';
import TokenABI from '../EnsureInsuredToken.json';
import CrowdsaleABI from '../EITCrowdsale.json';
import { API_URL } from '../utils/logger';
import { MULTICHAIN_CONFIG } from '../multichain-config';

// --- HELPER: Number Formatter ---
const formatCompact = (val) => {
    if (!val || val === "0") return "0";
    const cleanStr = String(val).replace(/,/g, '');
    const num = parseFloat(cleanStr);
    if (isNaN(num)) return "0";
    if (num >= 1_000_000_000) return (num / 1_000_000_000).toFixed(2).replace(/\.00$/, '') + 'B';
    if (num >= 1_000_000) return (num / 1_000_000).toFixed(2).replace(/\.00$/, '') + 'M';
    if (num >= 1_000) return (num / 1_000).toFixed(2).replace(/\.00$/, '') + 'k';
    return Number(num).toLocaleString(undefined, { maximumFractionDigits: 2 });
};

const clampPercentage = (value) => Math.max(0, Math.min(value, 100));

const formatProgressLabel = (raised, target) => {
    const numericRaised = parseFloat(raised) || 0;
    const numericTarget = parseFloat(target) || 0;

    if (numericTarget <= 0) return "0.00";

    const pct = (numericRaised / numericTarget) * 100;
    if (pct === 0) return "0.00";
    if (pct < 0.01) return "<0.01";
    if (pct < 0.1) return pct.toFixed(3);
    return pct.toFixed(2);
};

const getSegmentStyle = (percentage) => {
    const safePercentage = clampPercentage(percentage);

    if (safePercentage <= 0) {
        return { width: '0%' };
    }

    return {
        width: `${safePercentage}%`,
        minWidth: '8px',
    };
};

const stateLabels = ["ACTIVE", "SOFT_CAP_REACHED", "FINALIZED", "REFUNDING"];

// --- SUB-COMPONENT: Token Distribution Card ---
const DistributionCard = ({ title, value, sub, theme, icon: Icon, percentage, used }) => {
    const themes = {
        blue: {
            border: "border-blue-500/30",
            glow: "group-hover:shadow-[0_0_15px_rgba(59,130,246,0.3)]",
            text: "text-blue-400",
            iconBg: "bg-blue-500/10",
            fill: "bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.4)]"
        },
        green: {
            border: "border-green-500/30",
            glow: "group-hover:shadow-[0_0_15px_rgba(34,197,94,0.3)]",
            text: "text-green-400",
            iconBg: "bg-green-500/10",
            fill: "bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.4)]"
        },
        purple: {
            border: "border-purple-500/30",
            glow: "group-hover:shadow-[0_0_15px_rgba(168,85,247,0.3)]",
            text: "text-purple-400",
            iconBg: "bg-purple-500/10",
            fill: "bg-purple-500 shadow-[0_0_8px_rgba(168,85,247,0.4)]"
        },
        pink: {
            border: "border-pink-500/30",
            glow: "group-hover:shadow-[0_0_15px_rgba(236,72,153,0.3)]",
            text: "text-pink-400",
            iconBg: "bg-pink-500/10",
            fill: "bg-pink-500 shadow-[0_0_8px_rgba(236,72,153,0.4)]"
        },
        slate: {
            border: "border-slate-400/30",
            glow: "group-hover:shadow-[0_0_15px_rgba(148,163,184,0.3)]",
            text: "text-slate-300",
            iconBg: "bg-slate-500/10",
            fill: "bg-slate-400 shadow-[0_0_8px_rgba(148,163,184,0.2)]"
        }
    };

    const currentTheme = themes[theme] || themes.slate;

    // Keep the numeric percentage for progress width and derive a readable label separately.
    const getUsedPercentageValue = () => {
        if (used === undefined || !value) return null;
        const u = parseFloat(used);
        const v = parseFloat(value);
        if (isNaN(u) || isNaN(v) || v === 0) return 0;
        return (u / v) * 100;
    };

    const usedPctLabel = (() => {
        if (used === undefined || value === undefined) return '0.00';
        const numValue = parseFloat(value) || 0;
        const numUsed = parseFloat(used) || 0;
        if (numValue <= 0) return '0.00';

        const usedPctValue = (numUsed / numValue) * 100;
        if (usedPctValue === 0) return '0.00';
        if (usedPctValue < 0.01) return '<0.01';
        if (usedPctValue < 0.1) return usedPctValue.toFixed(3);
        return usedPctValue.toFixed(2);
    })();

    const numericValue = parseFloat(value) || 0;
    const numericUsed = parseFloat(used) || 0;
    const availableAmount = used !== undefined ? Math.max(0, numericValue - numericUsed) : numericValue;

    const compactVal = formatCompact(value);
    const usedPctValue = parseFloat(usedPctLabel.replace('<', '')) || 0;

    return (
        <div className={`group glass-card p-5 flex flex-col justify-between h-full transition-all duration-300 hover:-translate-y-1 relative overflow-hidden`}>
            {/* Background Gradient Mesh */}
            <div className={`absolute -right-10 -top-10 w-24 h-24 rounded-full blur-3xl opacity-20 ${currentTheme.iconBg}`}></div>

            <div>
                <div className="flex justify-between items-start mb-3">
                    <div className="text-gray-400 text-[11px] font-semibold uppercase tracking-wider">{title}</div>
                    {Icon && (
                        <div className={`p-2 rounded-xl ${currentTheme.iconBg} ${currentTheme.text}`}>
                             <Icon size={24} />
                        </div>
                    )}
                </div>

                <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <div className={`text-2xl md:text-3xl font-semibold ${currentTheme.text} tracking-tight shrink-0 text-ellipsis overflow-hidden`}>{compactVal}</div>
                    {percentage && (
                        <div className={`text-[10px] md:text-xs font-bold mb-1 ${currentTheme.text} shrink-0`}>
                            {percentage}%
                        </div>
                    )}
                </div>

                <div className="text-[10px] font-mono text-gray-400 bg-black/20 p-1 rounded inline-block border border-white/5">
                    {availableAmount.toLocaleString(undefined, { maximumFractionDigits: 0 })} EIT
                </div>

                {used !== undefined && (
                    <div className="mt-3 pt-3 border-t border-white/10">
                        <div className="flex justify-between items-center text-[10px] uppercase font-bold tracking-widest text-gray-500 mb-1">
                            <span>Used / Released</span>
                            <span className={currentTheme.text}>{usedPctLabel}%</span>
                        </div>
                        <div className="w-full bg-white/5 rounded-full h-1.5 overflow-hidden border border-white/5">
                            <div
                                className={`h-full ${currentTheme.fill} rounded-full transition-all duration-1000 ease-out`}
                                style={{
                                    width: `${Math.min(usedPctValue ?? 0, 100)}%`,
                                    minWidth: (usedPctValue > 0) ? '3px' : '0px'
                                }}
                            />
                        </div>
                        <div className={`text-[11px] font-mono mt-1.5 text-amber-400 font-bold`}>
                            {formatCompact(used.toString())} <span className="text-gray-500 font-sans text-[10px] font-normal">/ {formatCompact(value)} EIT</span>
                        </div>
                    </div>
                )}
            </div>

            <div className={`text-xs font-semibold mt-5 pt-3 border-t border-white/5 text-gray-400`}>
                {sub}
            </div>
        </div>
    );
};


// --- SUB-COMPONENT: Address Row ---
const AddressRow = ({ label, addr }) => {
    const [copied, setCopied] = useState(false);

    const handleCopy = (val) => {
        if (!val) return;
        navigator.clipboard.writeText(val);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <div className="flex justify-between items-center bg-white/5 p-3 rounded-xl border border-white/5 group hover:bg-white/10 transition-all duration-300">
            <div className="flex flex-col gap-0.5 max-w-[70%]">
                <span className="text-[10px] text-gray-500 uppercase font-black tracking-tighter">{label}</span>
                <span className="text-gray-300 truncate font-bold text-[11px]">{addr || 'Not Set'}</span>
            </div>
            <button
                onClick={() => handleCopy(addr)}
                className={`p-2 rounded-lg transition-all duration-300 ${copied ? 'bg-green-500/20 text-green-400 border border-green-500/30' : 'bg-white/5 text-gray-400 hover:text-white border border-transparent'}`}
            >
                {copied ? <CheckCircle2 size={14} /> : <Copy size={14} />}
            </button>
        </div>
    );
};

// --- MAIN COMPONENT ---
const DashboardPanel = ({ stats, adminKey, account, addresses, connectedChainId }) => {
    // Local State for network & live ICO stats (mocked/fetched)
    const [pauserBalances, setPauserBalances] = useState({
        polygon: { balance: "0", status: "Checking" },
        base: { balance: "0", status: "Checking" },
        arbitrum: { balance: "0", status: "Checking" }
    });
    const [networkStats, setNetworkStats] = useState({
        rpcStatus: "Loading...",
        connectedChainId: connectedChainId || null,
        chain: connectedChainId === 84532 ? "Base Sepolia" : connectedChainId === 421614 ? "Arbitrum Sepolia" : "Polygon Amoy",
        chainId: connectedChainId?.toString() || "80002",
        block: "...",
        gas: "...",
        delay: "--",
        activeNode: "Connecting...",
        primaryRpc: "",
        backupRpc: ""
    });

    const [oracleStats, setOracleStats] = useState({
        polygon: { price: "--", updatedAt: "--", staleness: 0, status: "Checking", label: "POL/USD (Amoy)" },
        base: { price: "--", updatedAt: "--", staleness: 0, status: "Checking", label: "ETH/USD (Base)" },
        arbitrum: { price: "--", updatedAt: "--", staleness: 0, status: "Checking", label: "ETH/USD (Arb)" }
    });

    const [networkStatus, setNetworkStatus] = useState({}); // { chainId: 'online' | 'offline' }
    const [icoStats, setIcoStats] = useState({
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
        seedRaisedUsd: "0",
        privateRaisedUsd: "0",
        isWhitelistEnabled: null
    });

    const [chartData, setChartData] = useState([]);
    const [isLoadingCharts, setIsLoadingCharts] = useState(true);

    // Live Usage tracking for Tokenomics Row
    const [tokenomicsUsage, setTokenomicsUsage] = useState({
        ico: 0,
        inventory: 0,
        founders: 0,
        team: 0,
        partners: 0,
        rewards: 0
    });

    const [roleAllocations, setRoleAllocations] = useState({
        Seed: { count: 0, amount: 0, usd: 0 },
        Private: { count: 0, amount: 0, usd: 0 },
        Public: { count: 0, amount: 0, usd: 0 },
        Team: { count: 0, amount: 0, usd: 0 },
        Partner: { count: 0, amount: 0, usd: 0 },
        Advisor: { count: 0, amount: 0, usd: 0 },
        Founder: { count: 0, amount: 0, usd: 0 }
    });

    // PERF FIX: Throttle refs — heavy backend data refreshes every 60s, not every 12s
    const lastBackendFetchRef = useRef(0);
    const cachedBackendRef = useRef(null);
    const isMounted = useRef(true);

    // --- NEW: NETWORK SWITCHER ---
    const [isSwitching, setIsSwitching] = useState(false);
    const handleSwitchNetwork = async () => {
        if (!window.ethereum) return;
        setIsSwitching(true);
        const targetChainHex = "0x13882"; // 80002
        try {
            await window.ethereum.request({
                method: 'wallet_switchEthereumChain',
                params: [{ chainId: targetChainHex }],
            });
        } catch (switchError) {
            // This error code indicates that the chain has not been added to MetaMask.
            if (switchError.code === 4902) {
                try {
                    await window.ethereum.request({
                        method: 'wallet_addEthereumChain',
                        params: [
                            {
                                chainId: targetChainHex,
                                chainName: 'Polygon Amoy Testnet',
                                rpcUrls: ['https://rpc-amoy.polygon.technology'],
                                nativeCurrency: {
                                    name: 'POL',
                                    symbol: 'POL',
                                    decimals: 18,
                                },
                                blockExplorerUrls: ['https://amoy.polygonscan.com'],
                            },
                        ],
                    });
                } catch (addError) {
                    console.error("Failed to add network", addError);
                }
            }
            console.error("Failed to switch network", switchError);
        } finally {
            setIsSwitching(false);
            // The chainChanged listener in App.jsx will trigger a reload, but we'll pulse check anyway
            fetchNetworkData();
        }
    };

    // ... (time logic remains the same)

    const calculateTimeLeft = (endDate) => {
        if (!endDate) return null;
        const difference = new Date(endDate) - new Date();
        if (difference <= 0) return "Ended";

        const days = Math.floor(difference / (1000 * 60 * 60 * 24));
        const hours = Math.floor((difference / (1000 * 60 * 60)) % 24);
        return `${days}d ${hours}h`;
    };

    const [timeLeft, setTimeLeft] = useState(null);

    useEffect(() => {
        if (icoStats.endDate && icoStats.endDate !== "Ended") {
            const timer = setInterval(() => {
                setTimeLeft(calculateTimeLeft(icoStats.endDate));
            }, 60000);
            setTimeLeft(calculateTimeLeft(icoStats.endDate));
            return () => clearInterval(timer);
        }
    }, [icoStats.endDate]);

    // Data aggregation for Recharts
    // Data aggregation for Recharts via Database log (Instant)
    const fetchChartData = (backendData) => {
        setIsLoadingCharts(true);
        try {
            const salesLog = backendData?.salesLog || [];

            // Aggregate by Day
            const dailyData = {};
            const uniqueInvestors = new Set();
            let cumulativeInvestors = 0;

            for (const sale of salesLog) {
                const dateVal = sale.timestamp || sale.createdAt || sale.date;
                if (!dateVal) continue;

                const dateObj = new Date(dateVal);
                if (isNaN(dateObj.getTime())) continue;

                const dayKey = dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

                const purchaser = sale.address?.toLowerCase();
                const amountSold = Number(sale.amount || 0);

                if (!dailyData[dayKey]) {
                    dailyData[dayKey] = {
                        date: dayKey,
                        tokensSold: 0,
                        newInvestorsFoundToday: 0
                    };
                }

                dailyData[dayKey].tokensSold += amountSold;

                if (purchaser && !uniqueInvestors.has(purchaser)) {
                    uniqueInvestors.add(purchaser);
                    dailyData[dayKey].newInvestorsFoundToday += 1;
                }
            }

            // Convert to ordered array and calculate cumulative
            const sortedKeys = Object.keys(dailyData).sort((a, b) => new Date(a + ', 2026') - new Date(b + ', 2026')); // naive sort for demo

            const finalChartData = sortedKeys.map(key => {
                const dayInfo = dailyData[key];
                cumulativeInvestors += dayInfo.newInvestorsFoundToday;
                return {
                    name: dayInfo.date,
                    tokensSold: Math.round(dayInfo.tokensSold),
                    cumulativeInvestors: cumulativeInvestors
                };
            });

            // If empty (no events), provide some visually pleasing mock data so the charts render
            if (finalChartData.length === 0) {
                setChartData([
                    { name: "Day 1", tokensSold: 0, cumulativeInvestors: 0 }
                ]);
            } else {
                setChartData(finalChartData);
            }

        } catch (error) {
            console.warn("Could not parse chart data", error);
            setChartData([]);
        } finally {
            setIsLoadingCharts(false);
        }
    };

    // Fetch Tokenomics Usage Stats (Sales, Burns, Vesting, Referrals)
    // PERF FIX: Accepts pre-fetched parsed data to avoid duplicate API calls.
    const fetchTokenomicsUsage = async (provider, backendData) => {
        try {
            let usage = { ico: 0, inventory: 0, founders: 0, team: 0, partners: 0, rewards: 0 };

            const salesData = backendData?.salesLog;
            const burnData = backendData?.burnSummary;
            const vestingData = backendData?.vestingList;
            const referralData = backendData?.referralStats;

            // 1. Crowdsale Allocation Usage
            if (Array.isArray(salesData)) {
                usage.ico = salesData.reduce((sum, sale) => sum + Number(sale.amount || 0), 0);
            }

            // 2. Company Inventory (Burn Events)
            if (burnData) {
                usage.inventory = burnData.totalBurned || 0;
            } else {
                console.warn("DB burn-summary unreachable, attempting on-chain fallback...");
                try {
                    const eitAddr = addresses.EIT && typeof addresses.EIT === 'string' && addresses.EIT.startsWith('0x') ? addresses.EIT : null;
                    if (!eitAddr) {
                        console.warn("EIT address missing from config, skipping on-chain burn fallback.");
                        return;
                    }
                    const eitContract = new ethers.Contract(eitAddr, TokenABI.abi, provider);
                    const filter = eitContract.filters.Transfer(null, ethers.ZeroAddress);
                    const blockNum = await provider.getBlockNumber();
                    const fromBlock = blockNum - 100000 > 0 ? blockNum - 100000 : 0;
                    const events = await eitContract.queryFilter(filter, fromBlock);
                    let onChainBurned = 0;
                    for (const e of events) {
                        onChainBurned += Number(ethers.formatEther(e.args.value));
                    }
                    usage.inventory = onChainBurned;
                } catch (chainErr) {
                    console.error("Fallback on-chain burn query failed", chainErr);
                }
            }

            // 3. Vesting (Founders, Team, Partners)
            if (Array.isArray(vestingData)) {
                vestingData.forEach(v => {
                    if (v.isRevoked) return;
                    const allocated = Number(v.amount || 0);
                    if (v.role === 'FOUNDER') usage.founders += allocated;
                    if (v.role === 'TEAM' || v.role === 'ADVISOR') usage.team += allocated;
                    if (v.role === 'PARTNER') usage.partners += allocated;
                });
            }

            // 4. Rewards (Referrals)
            if (referralData) {
                const allRefs = referralData.data || [];
                usage.rewards = allRefs.reduce((sum, ref) => {
                    if (ref.status !== 'PAID') return sum;
                    return sum + Number(ref.referrerReward || 0) + Number(ref.refereeBonus || 0);
                }, 0);
            }

            setTokenomicsUsage(usage);
        } catch (error) {
            console.error("Error fetching tokenomics usage:", error);
        }
    };

    // Simulate fetching dynamic block/gas and Live ICO data on mount
    // --- HYBRID ORACLE FETCHER: CoinGecko (POL) + Chainlink On-Chain (ETH) ---
    const fetchMultiChainOracles = async () => {
        // --- 1. POL/USD via CoinGecko API (Chainlink Amoy feed is DEAD - confirmed reverts) ---
        (async () => {
            try {
                const res = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=polygon-ecosystem-token&vs_currencies=usd");
                const json = await res.json();
                const price = json?.["polygon-ecosystem-token"]?.usd;
                if (price) {
                    setOracleStats(prev => ({
                        ...prev,
                        polygon: {
                            ...prev.polygon,
                            price: price.toFixed(4),
                            updatedAt: "Just now",
                            staleness: 0,
                            status: "Healthy",
                            label: "POL/USD (Amoy)",
                            source: "CoinGecko"
                        }
                    }));
                } else {
                    throw new Error("No price in response");
                }
            } catch(e) {
                console.warn("CoinGecko POL/USD fallback failed:", e);
                setOracleStats(prev => ({
                    ...prev,
                    polygon: { ...prev.polygon, status: "Error" }
                }));
            }
        })();

        // --- 2. ETH/USD via Chainlink On-Chain (Base Sepolia + Arb Sepolia — Confirmed Working) ---
        const chainlinkFeeds = [
            { 
                key: 'base', 
                rpcs: ["https://sepolia.base.org", "https://base-sepolia-rpc.publicnode.com"], 
                addr: "0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1",
                label: "ETH/USD (Base)"
            },
            { 
                key: 'arbitrum', 
                rpcs: ["https://sepolia-rollup.arbitrum.io/rpc", "https://arbitrum-sepolia-rpc.publicnode.com"], 
                addr: "0xd30e2101a97dcbAeBCBC04F14C3f624E67A35165",
                label: "ETH/USD (Arb)"
            }
        ];

        chainlinkFeeds.forEach(async (cfg) => {
            const oracleAbi = ["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)"];
            
            for (const rpcUrl of cfg.rpcs) {
                try {
                    const net = cfg.key === 'base' ? ethers.Network.from(84532) : ethers.Network.from(421614);
                    const provider = new ethers.JsonRpcProvider(rpcUrl, net, { staticNetwork: net });
                    const oracleContract = new ethers.Contract(cfg.addr, oracleAbi, provider);

                    const roundData = await Promise.race([
                        oracleContract.latestRoundData(),
                        new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 5000))
                    ]);

                    const price = (Number(roundData[1]) / 1e8).toFixed(2);
                    const updatedAtStamp = Number(roundData[3]);
                    const timeDiffSecs = Math.floor(Date.now() / 1000) - updatedAtStamp;

                    let timeLabel = "--";
                    if (timeDiffSecs < 60) timeLabel = `${timeDiffSecs}s ago`;
                    else if (timeDiffSecs < 3600) timeLabel = `${Math.floor(timeDiffSecs / 60)}m ago`;
                    else timeLabel = `${Math.floor(timeDiffSecs / 3600)}h ago`;

                    let health = "Healthy";
                    if (timeDiffSecs > 3600) health = "Stale";
                    if (timeDiffSecs > 86400) health = "Critical";

                    setOracleStats(prev => ({
                        ...prev,
                        [cfg.key]: {
                            ...prev[cfg.key],
                            price,
                            updatedAt: timeLabel,
                            staleness: timeDiffSecs,
                            status: health,
                            label: cfg.label
                        }
                    }));
                    return; // Success, stop trying next RPC
                } catch (e) {
                    continue; // Try next RPC
                }
            }
            // All RPCs failed
            setOracleStats(prev => ({
                ...prev,
                [cfg.key]: { ...prev[cfg.key], status: "Error" }
            }));
        });
    };

    const checkNetworkHealth = async () => {
        const statusUpdate = {};
        await Promise.all(Object.entries(MULTICHAIN_CONFIG).map(async ([id, cfg]) => {
            try {
                const tempProvider = new ethers.JsonRpcProvider(cfg.rpc);
                await tempProvider.getNetwork();
                statusUpdate[id] = 'online';
            } catch (e) {
                statusUpdate[id] = 'offline';
            }
        }));
        if (isMounted.current) setNetworkStatus(statusUpdate);
    };


    useEffect(() => {
        const timer = setInterval(() => {
            fetchNetworkData();
        }, 12000);
        
        // Oracle lifecycle is independent and slower (60s) to save RPC credits
        const oracleTimer = setInterval(() => {
            fetchMultiChainOracles();
        }, 60000);

        const healthTimer = setInterval(() => {
            checkNetworkHealth();
        }, 30000);

        fetchNetworkData();
        fetchMultiChainOracles();
        checkNetworkHealth();
        
        return () => {
            isMounted.current = false;
            clearInterval(timer);
            clearInterval(oracleTimer);
            clearInterval(healthTimer);
        };
    }, [adminKey, account, connectedChainId, addresses]);

    const fetchNetworkData = async () => {
        if (!isMounted.current) return;

        const rpcNodes = [
            { name: "PublicNode", url: "https://rpc-amoy.polygon.technology" },
            { name: "Ankr", url: "https://rpc.ankr.com/polygon_amoy" },
            { name: "Alchemy (Demo)", url: "https://polygon-amoy.g.alchemy.com/v2/demo" }
        ];

            let activeProviderName = "Unknown";
            let provider = null;
            let success = false;

            // 1. Prioritize MetaMask (Fastest, Local, Admin is already logged in)
            if (window.ethereum) {
                try {
                    provider = new ethers.BrowserProvider(window.ethereum);
                    await provider.getNetwork(); // Quick pulse check
                    activeProviderName = "MetaMask";
                    success = true;
                } catch (e) {
                    console.warn("MetaMask provider unresponsive, falling back to public RPCs", e);
                }
            }

            // 2. Fallback to public RPCs only if MetaMask fails/not present
            if (!success) {
                for (let i = 0; i < rpcNodes.length; i++) {
                    try {
                        const rpc = rpcNodes[i];
                        const tempProvider = new ethers.JsonRpcProvider(rpc.url);
                        await tempProvider.getBlockNumber(); // Test connection

                        provider = tempProvider;
                        activeProviderName = rpc.name;
                        success = true;
                        break;
                    } catch (err) {
                        console.warn(`RPC ${rpcNodes[i].name} failed, trying next...`);
                    }
                }
            }

            if (!success || !provider) {
                if (isMounted) setNetworkStats(prev => ({ ...prev, rpcStatus: "Disconnected", activeNode: "None" }));
                return;
            }

            try {
                const block = await provider.getBlock('latest');
                const feeData = await provider.getFeeData();
                const network = await provider.getNetwork();

                let connectedChainId = network.chainId.toString();
                if (window.ethereum) {
                    try {
                        connectedChainId = parseInt(await window.ethereum.request({ method: 'eth_chainId' }), 16).toString();
                    } catch (e) { }
                }

                if (isMounted) {
                    const currentLocalTime = Math.floor(Date.now() / 1000);
                    const delaySecs = Math.max(0, currentLocalTime - block.timestamp).toFixed(1);

                    setNetworkStats(prev => ({
                        ...prev,
                        rpcStatus: "Connected",
                        connectedChainId: connectedChainId,
                        block: block.number.toString(),
                        gas: feeData.gasPrice ? (ethers.formatUnits(feeData.gasPrice, 'gwei')).substring(0, 4) + ' gwei' : "N/A",
                        timestamp: block.timestamp,
                        delay: `${delaySecs}s`,
                        activeNode: activeProviderName || "Unknown",
                        primaryRpc: rpcNodes[0].name,
                        backupRpc: rpcNodes[1].name
                    }));
                }

                // --- NEW: FETCH CROSS-CHAIN BALANCES FOR PAUSER TANK ---
                if (account && isMounted) {
                    const checkChainBalance = async (rpcUrl) => {
                        try {
                            const tempProvider = new ethers.JsonRpcProvider(rpcUrl);
                            const bal = await tempProvider.getBalance(account);
                            return ethers.formatEther(bal);
                        } catch (e) {
                            return "0";
                        }
                    };

                    const [polyBal, baseBal, arbBal] = await Promise.all([
                        checkChainBalance("https://rpc-amoy.polygon.technology"),
                        checkChainBalance("https://sepolia.base.org"),
                        checkChainBalance("https://sepolia-rollup.arbitrum.io/rpc")
                    ]);

                    const getStatus = (bal) => parseFloat(bal) > 0.01 ? "Healthy" : "Low Gas";

                    setPauserBalances({
                        polygon: { balance: polyBal, status: getStatus(polyBal) },
                        base: { balance: baseBal, status: getStatus(baseBal) },
                        arbitrum: { balance: arbBal, status: getStatus(arbBal) }
                    });
                }

                // --- PERF FIX 5: 60s THROTTLE FOR HEAVY DATA ---
                const now = Date.now();
                const shouldFetchHeavy = (now - lastBackendFetchRef.current > 60000) || !cachedBackendRef.current;

                let backendData = cachedBackendRef.current || {};

                if (shouldFetchHeavy) {
                    try {
                        const headers = adminKey ? { 'x-admin-key': adminKey } : {};

                        // --- PERF FIX 2+3: Fetch ALL backend data concurrently ONCE ---
                        const [icoRes, salesRes, burnRes, vestRes, phaseStartsRes, refRes] = await Promise.all([
                            fetch(`${API_URL}/ico-status?t=${Date.now()}`, { headers }).catch(() => null),
                            fetch(`${API_URL}/sales/log`, { headers }).catch(() => null),
                            fetch(`${API_URL}/burn-summary`, { headers }).catch(() => null),
                            fetch(`${API_URL}/vesting/list`, { headers }).catch(() => null),
                            fetch(`${API_URL}/sales/phase-starts`, { headers }).catch(() => null),
                            fetch(`${API_URL}/referral-stats?limit=10000`, { headers }).catch(() => null)
                        ]);

                        backendData = {
                            icoStatus: icoRes?.ok ? await icoRes.json().catch(() => null) : null,
                            salesLog: salesRes?.ok ? await salesRes.json().catch(() => null) : null,
                            burnSummary: burnRes?.ok ? await burnRes.json().catch(() => null) : null,
                            vestingList: vestRes?.ok ? await vestRes.json().catch(() => null) : null,
                            phaseStarts: phaseStartsRes?.ok ? await phaseStartsRes.json().catch(() => null) : null,
                            referralStats: refRes?.ok ? await refRes.json().catch(() => null) : null
                        };

                        cachedBackendRef.current = backendData;
                        lastBackendFetchRef.current = now;
                    } catch (err) {
                        console.warn("Failed to fetch backend data", err);
                        backendData = cachedBackendRef.current || backendData;
                    }
                }

                if (provider && isMounted) {
                    if (chartData.length === 0 || shouldFetchHeavy) {
                        fetchChartData(backendData);
                    }
                    if (shouldFetchHeavy) {
                        fetchTokenomicsUsage(provider, backendData);
                    }
                }

                if (provider && isMounted) {
                    const checkAddr = (addr) => (addr && typeof addr === 'string' && addr.startsWith('0x') && addr.length === 42) ? addr : null;
                    const safeAddr = (addr) => checkAddr(addr) || ethers.ZeroAddress;
                    const safeCrd = checkAddr(addresses.CROWDSALE);

                    if (safeCrd) {
                        try {
                            // --- DEBUG: LOG ADDRESSES ---
                            console.table({
                                "Context": "Dashboard Panel Sync",
                                "Crowdsale": addresses.CROWDSALE,
                                "Owner": addresses.OWNER_ADDRESS
                            });

                            if (addresses.CROWDSALE && addresses.OWNER_ADDRESS && addresses.CROWDSALE.toLowerCase() === addresses.OWNER_ADDRESS.toLowerCase()) {
                                console.error("DASHBOARD MISCONFIGURATION: Crowdsale matches Owner Wallet. Sync will fail.");
                            }

                            const crowdsale = new ethers.Contract(safeCrd, CrowdsaleABI.abi, provider);

                            // Batch concurrent crowdsale reads
                            const [resRaised, resSold, resState, resPaused, resKyEnabled, hc, sc, pIndex, rawOracleAddr] = await Promise.all([
                                crowdsale.totalRaisedUSD().catch(() => 0n),
                                crowdsale.totalTokensSold().catch(() => 0n),
                                crowdsale.saleState().catch(() => 0),
                                crowdsale.paused().catch(() => false),
                                crowdsale.whitelistEnabled().catch(() => false),
                                crowdsale.HARD_CAP().catch(() => 0n),
                                crowdsale.SOFT_CAP().catch(() => 0n),
                                crowdsale.currentPhase().catch(() => 0n),
                                (crowdsale.nativeOracle ? crowdsale.nativeOracle() : Promise.resolve(ethers.ZeroAddress)).catch(() => ethers.ZeroAddress)
                            ]);

                            // Safe Oracle Address check to prevent "bad address checksum" (value="0")
                            const oracleAddr = checkAddr(rawOracleAddr);

                        let hardCapUsd = hc && hc !== 0n ? ethers.formatUnits(hc, 18) : "0";
                        let softCapUsd = sc && sc !== 0n ? ethers.formatUnits(sc, 18) : "0";

                        // --- PERF FIX 6: Implement Multi-RPC Failover for Oracle Price Feeds ---
                        let phaseTargetUsd = "0";
                        let currentPhaseLabel = "Phase 1";
                        let hasPhases = false;

                        let oracleHealth = "Checking";
                        let oraclePrice = "--";
                        let oracleStaleness = 0;
                        let oracleUpdatedAt = "--";

                        try {
                            const phaseStruct = await crowdsale.phases(pIndex);
                            phaseTargetUsd = ethers.formatUnits(phaseStruct.targetUSD, 18);
                            currentPhaseLabel = `Phase ${Number(pIndex) + 1}`;
                            hasPhases = true;
                        } catch (e) {
                            hasPhases = false;
                        }

                        // --- ORACLE FETCHING DECOUPLED TO INDEPENDENT FUNCTION (SEE BELOW) ---

                        // --- PERF FIX 4: Use backend totals directly for Global Raised calculation ---
                        let totalSold = 0;
                        let totalRaised = 0;
                        let polygonRaised = 0;
                        let baseArbRaised = 0;
                        let stableRaised = 0;
                        let seedSold = 0;
                        let privateSold = 0;
                        let publicSold = 0;
                        let totalUnique = 0;

                        if (backendData.salesLog && Array.isArray(backendData.salesLog)) {
                            const allAddresses = backendData.salesLog.map(s => s.address?.toLowerCase()).filter(Boolean);
                            totalUnique = new Set(allAddresses).size;

                            backendData.salesLog.forEach(sale => {
                                const amt = Number(sale.amount || 0);
                                const role = (sale.role || "").toUpperCase();
                                
                                // 1. Determine local USD value for this record
                                // Use amountUSD for accurate total value tracking, fallback to EIT * price if needed
                                let usd = Number(sale.amountUSD || 0);
                                if (!usd || usd === 0) {
                                    const price = Number(sale.eitPrice || (role.startsWith("SEED") ? 0.001 : role.startsWith("PRIVATE") ? 0.002 : 0.015));
                                    usd = amt * price;
                                }

                                totalSold += amt;
                                totalRaised += usd;

                                // Track chain-specific contributions for the Global Heatmap
                                const crypto = (sale.crypto || "ETH").toUpperCase();
                                if (crypto === "POL" || crypto === "MATIC") polygonRaised += usd;
                                else if (crypto === "ETH") baseArbRaised += usd;
                                else stableRaised += usd; // USDT/USDC across all chains

                                if (role.startsWith('SEED')) {
                                    seedSold += amt;
                                } else if (role.startsWith('PRIVATE')) {
                                    privateSold += amt;
                                } else {
                                    publicSold += amt;
                                }
                            });
                        } else {
                            // Fallback to minimal on-chain + static logic if backend is unreachable
                            if (backendData.vestingList && Array.isArray(backendData.vestingList)) {
                                backendData.vestingList.forEach(entry => {
                                    const role = (entry.role || "").toUpperCase();
                                    const amt = Number(entry.amount || 0);
                                    if (role.startsWith('SEED')) {
                                        seedSold += amt;
                                        polygonRaised += (amt * 0.001); // Seed assumed Polygon for legacy
                                    }
                                    if (role.startsWith('PRIVATE')) {
                                        privateSold += amt;
                                        polygonRaised += (amt * 0.002); // Private assumed Polygon for legacy
                                    }
                                });
                            }
                            totalSold = Number(ethers.formatEther(resSold)) + seedSold + privateSold;
                            totalRaised = Number(ethers.formatUnits(resRaised, 18)) + (seedSold * 0.001) + (privateSold * 0.002);
                        }

                        // Aggregate Roles safely across both endpoints, deduplicating via txHash if identical allocation hits both DB tables.
                        const allocMap = {
                            SEED: new Map(), PRIVATE: new Map(), PUBLIC: new Map(),
                            TEAM: new Map(), PARTNER: new Map(), ADVISOR: new Map(), FOUNDER: new Map()
                        };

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
                                allocMap[key].set(txHash, {
                                    amount: Math.max(current.amount, parsedAmount),
                                    usd: Math.max(current.usd, parsedUsd)
                                });
                            } else if (key) {
                                // For entries without txHash, use a unique key to ensure they are counted
                                allocMap[key].set(`${key}-${Math.random()}`, { amount: parsedAmount, usd: parsedUsd });
                            }
                        };

                        if (backendData.salesLog && Array.isArray(backendData.salesLog)) {
                            backendData.salesLog.forEach(s => {
                                const r = (s.role || '').toUpperCase();
                                // Seed, Private, and Public roles are exclusively sourced from the Sales Log
                                if (r.includes('SEED') || r.includes('PRIVATE') || r.includes('PUBLIC') || r.includes('ICO')) {
                                    addRoleAlloc(s.role, s.txHash, s.amount, s.amountUSD);
                                }
                            });
                        }
                        if (backendData.vestingList && Array.isArray(backendData.vestingList)) {
                            backendData.vestingList.forEach(v => {
                                if (v.isRevoked) return;
                                const r = (v.role || v.category || '').toUpperCase();
                                // Team, Partner, Advisor, and Founder roles are exclusively sourced from Vesting Allocations
                                if (r.includes('FOUNDER') || r.includes('TEAM') || r.includes('CORE') || 
                                    r.includes('PARTNER') || r.includes('STRATEGIC') || r.includes('ADVISOR')) {
                                    addRoleAlloc(v.role || v.category, v.txHash, v.amount, v.amountUSD);
                                }
                            });
                        }

                        const summarize = (map) => {
                            const values = Array.from(map.values());
                            return {
                                count: values.length,
                                amount: values.reduce((sum, v) => sum + v.amount, 0),
                                usd: values.reduce((sum, v) => sum + v.usd, 0)
                            };
                        };

                        if (isMounted) {
                            setRoleAllocations({
                                Seed: summarize(allocMap.SEED),
                                Private: summarize(allocMap.PRIVATE),
                                Public: summarize(allocMap.PUBLIC),
                                Team: summarize(allocMap.TEAM),
                                Partner: summarize(allocMap.PARTNER),
                                Advisor: summarize(allocMap.ADVISOR),
                                Founder: summarize(allocMap.FOUNDER)
                            });
                        }

                        let fallbackStartTime = "Not Yet Started";
                        let dynamicStartTime = fallbackStartTime;
                        if (currentPhaseLabel && backendData.phaseStarts && backendData.phaseStarts[currentPhaseLabel]) {
                            dynamicStartTime = new Date(backendData.phaseStarts[currentPhaseLabel]).toLocaleString('en-GB', {
                                day: '2-digit', month: '2-digit', year: 'numeric',
                                hour: '2-digit', minute: '2-digit'
                            });
                        }

                        const savedStaged = localStorage.getItem('eit_staged_phases');
                        const hasStaged = savedStaged ? JSON.parse(savedStaged).length > 0 : false;

                        let endDt = backendData.icoStatus?.phaseEndDate || null;

                        if (isMounted) {
                            setIcoStats(prev => ({
                                ...prev,
                                seedSold: seedSold.toString(),
                                privateSold: privateSold.toString(),
                                tokensSold: publicSold.toString(),
                                totalSold: totalSold.toString(),
                                totalRaisedUsd: totalRaised.toString(),
                                polygonRaisedUsd: polygonRaised,
                                baseArbRaisedUsd: baseArbRaised,
                                stableRaisedUsd: stableRaised,
                                startTime: dynamicStartTime,
                                softCapStatus: Number(resState) >= 1 ? "Reached" : "Pending",
                                currentPhase: hasPhases ? currentPhaseLabel : (hasStaged ? "Phase 1 (Staged)" : "Not Initialized"),
                                active: resPaused ? "PAUSED" : (hasPhases ? (stateLabels[Number(resState)] || "UNKNOWN") : (hasStaged ? "STAGED" : "NOT STARTED")),
                                hardCapProgress: {
                                    raised: totalRaised.toString(),
                                    target: hardCapUsd !== "0" && hardCapUsd !== "0.0" ? hardCapUsd : phaseTargetUsd
                                },
                                softCapProgress: {
                                    raised: totalRaised.toString(),
                                    target: softCapUsd
                                },
                                investorCount: totalUnique > 0 ? totalUnique : prev.investorCount,
                                hasStaged: hasStaged,
                                endDate: hasPhases ? endDt : null,
                                stageConfigured: hasPhases || hasStaged,
                                endTime: "Dynamic (Phase Target)",
                                isWhitelistEnabled: resKyEnabled
                            }));
                        }
                    } catch (e) {
                        console.warn("Could not read crowdsale contract yet", e);
                    }
                }
            }
        } catch (e) {
            console.error("RPC Error", e);
            if (isMounted.current) {
                setNetworkStats(prev => ({ ...prev, rpcStatus: "Fallback Mode", activeNode: "Failover" }));
            }
        }
    };

    // Helper: calculate percentage of total supply if total supply is > 0
    const calcPct = (val) => {
        const total = parseFloat(stats.totalSupply) || 0;
        const v = parseFloat(val) || 0;
        if (total === 0) return 0;
        return ((v / total) * 100).toFixed(1);
    }

    const totalRaisedUsdValue = parseFloat(icoStats.totalRaisedUsd) || 0;
    const softCapTargetValue = parseFloat(icoStats.softCapProgress.target) || 0;
    const hardCapTargetValue = parseFloat(icoStats.hardCapProgress.target) || 0;
    const softCapPctLabel = formatProgressLabel(totalRaisedUsdValue, softCapTargetValue);
    const hardCapPctLabel = formatProgressLabel(totalRaisedUsdValue, hardCapTargetValue);
    const softCapSegments = [
        {
            label: "Phase 1 ($5M)",
            fillClass: "bg-gradient-to-r from-rose-950 via-red-800 to-orange-600 shadow-[0_0_18px_rgba(234,88,12,0.45)]",
            width: clampPercentage((totalRaisedUsdValue / 5000000) * 100),
        },
        {
            label: "Phase 2 ($5M)",
            fillClass: "bg-gradient-to-r from-amber-950 via-yellow-700 to-amber-400 shadow-[0_0_18px_rgba(251,191,36,0.4)]",
            width: clampPercentage(((totalRaisedUsdValue - 5000000) / 5000000) * 100),
        },
        {
            label: "Phase 3 ($5M)",
            fillClass: "bg-gradient-to-r from-emerald-950 via-teal-700 to-cyan-400 shadow-[0_0_18px_rgba(34,211,238,0.4)]",
            width: clampPercentage(((totalRaisedUsdValue - 10000000) / 5000000) * 100),
        }
    ];

    return (
        <div className="space-y-6 animate-fade-in relative z-10 pb-10">

            {/* Mismatch Warning */}
            {networkStats.connectedChainId && networkStats.connectedChainId !== networkStats.chainId && (
                <div className="bg-red-500/10 border border-red-500/30 text-red-200 p-5 rounded-2xl flex flex-col md:flex-row items-center justify-between gap-4 backdrop-blur-md shadow-[0_0_20px_rgba(239,68,68,0.15)] animate-pulse-subtle">
                    <div className="flex items-center gap-4">
                        <div className="p-3 bg-red-500/20 rounded-xl">
                            <Target className="text-red-400" />
                        </div>
                        <div>
                            <div className="font-black uppercase tracking-widest text-[11px] text-red-400 mb-0.5">Network Mismatch Detected</div>
                            <div className="text-sm font-medium">Wallet is connected to <span className="font-mono text-white bg-white/10 px-1.5 py-0.5 rounded">ID {networkStats.connectedChainId}</span>. Admin panel expects <span className="text-red-300 font-bold">{networkStats.chain} ({networkStats.chainId})</span>.</div>
                        </div>
                    </div>
                    <button
                        onClick={handleSwitchNetwork}
                        disabled={isSwitching}
                        className="w-full md:w-auto px-6 py-2.5 bg-red-500 hover:bg-red-600 disabled:bg-red-800 text-white font-black text-[10px] uppercase tracking-[0.2em] rounded-xl transition-all shadow-lg shadow-red-500/20 flex items-center justify-center gap-2"
                    >
                        {isSwitching ? <RefreshCw className="animate-spin" size={14} /> : <Zap size={14} />}
                        {isSwitching ? "Switching..." : "Switch to Polygon Amoy"}
                    </button>
                </div>
            )}

            {/* MULTI-CHAIN CAPACITY ALERTS */}
            <div className="space-y-2">
                {/* 80% Utilization Pulse Alert */}
                {(totalRaisedUsdValue > 80000000) && (
                    <div className="bg-orange-500/10 border border-orange-500/50 text-orange-200 p-4 rounded-lg flex items-center gap-3 animate-pulse">
                        <TrendingUp className="text-orange-400" />
                        <div>
                            <div className="font-bold">🔥 High Liquidity Alert: 80% Global Cap Reached</div>
                            <div className="text-sm">Warning: Global utilization across chains exceeds 80%. Prepare for automatic pause triggers if velocity spikes. Monitor Spoke chain balances closely.</div>
                        </div>
                    </div>
                )}

                {/* Pauser Gas Tank Alert */}
                <div className="bg-amber-500/10 border border-amber-500/30 text-amber-200 p-4 rounded-lg flex justify-between items-center group">
                    <div className="flex items-center gap-3">
                        <Zap className="text-amber-400" />
                        <div>
                            <div className="font-bold">🛡️ Network Sec Guard (Pauser Tank)</div>
                            <div className="text-sm">The Global Cap Watcher requires native gas (MATIC/ETH) to enforce the $100M auto-pause. Ensure the daemon wallet is funded.</div>
                        </div>
                    </div>
                    <div className="text-right font-mono text-xs text-amber-400">
                        <div>Polygon: <span className={pauserBalances.polygon.status === "Healthy" ? "text-green-400" : (pauserBalances.polygon.status === "Checking" ? "text-gray-500" : "text-red-400")}>
                            {pauserBalances.polygon.status === "Checking" ? "Checking..." : (pauserBalances.polygon.status === "Healthy" ? "Healthy" : `Low Gas (${pauserBalances.polygon.balance.substring(0, 5)})`)}
                        </span></div>
                        <div>Base: <span className={pauserBalances.base.status === "Healthy" ? "text-green-400" : (pauserBalances.base.status === "Checking" ? "text-gray-500" : "text-red-400")}>
                            {pauserBalances.base.status === "Checking" ? "Checking..." : (pauserBalances.base.status === "Healthy" ? "Healthy" : `Low Gas (${pauserBalances.base.balance.substring(0, 5)})`)}
                        </span></div>
                        <div>Arbitrum: <span className={pauserBalances.arbitrum.status === "Healthy" ? "text-green-400" : (pauserBalances.arbitrum.status === "Checking" ? "text-gray-500" : "text-red-400 animate-pulse")}>
                            {pauserBalances.arbitrum.status === "Checking" ? "Checking..." : (pauserBalances.arbitrum.status === "Healthy" ? "Healthy" : `Low Gas (${pauserBalances.arbitrum.balance.substring(0, 5)})`)}
                        </span></div>
                    </div>
                </div>
            </div>

            {/* ROW 1: CRITICAL NETWORK STATUS PANEL & RPC FAILOVER */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

                {/* NETWORK MONITORING CARD */}
                <div className="glass-panel p-6 border-l-4 border-accent-blue flex flex-col justify-between">
                    <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-2">
                            <Globe className="text-accent-blue" size={20} />
                            <h3 className="font-bold text-gray-300 uppercase tracking-widest text-xs">Network Monitoring</h3>
                        </div>
                        <div className={`px-2 py-1 rounded text-[10px] font-bold ${networkStats.rpcStatus === "Connected" ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-500 animate-pulse"}`}>
                            {networkStats.rpcStatus}
                        </div>
                    </div>

                    <div className="space-y-3 font-mono text-sm">
                        <div className="flex justify-between items-center text-gray-400">
                            <span>Chain:</span>
                            <span className="text-white font-bold">{networkStats.chain}</span>
                        </div>
                        <div className="flex items-center gap-2 justify-between">
                            <span className="text-gray-400">Delay:</span>
                            <span className={
                                parseFloat(networkStats.delay) < 3.0 ? "text-green-400 font-bold" :
                                    parseFloat(networkStats.delay) <= 10.0 ? "text-yellow-400 font-bold" :
                                        "text-red-500 font-bold animate-pulse"
                            }>{networkStats.delay}</span>
                            {parseFloat(networkStats.delay) > 10.0 && (
                                <span className="ml-2 text-red-400 text-[10px] animate-pulse">
                                    (High Latency)
                                </span>
                            )}
                        </div>
                        <div className="flex justify-between items-center text-gray-400 pt-2 border-t border-white/5">
                            <span>Active Node:</span>
                            <span className={networkStats.rpcStatus === "Connected" ? "text-green-400 ml-2 font-bold" : "text-yellow-400 ml-2 font-bold"}>
                                {networkStats.activeNode}
                            </span>
                        </div>
                    </div>
                </div>

                {/* ORACLE HEALTH CARD */}
                <div className="glass-panel p-6 border-l-4 border-accent-purple flex flex-col justify-between group h-full">
                    <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-2">
                            <Database className="text-accent-purple" size={20} />
                            <h3 className="font-bold text-gray-300 uppercase tracking-widest text-xs">Oracle Health</h3>
                        </div>
                        <div className="flex items-center gap-1.5 font-mono text-[9px] text-gray-500 uppercase tracking-tighter">
                           <Globe size={10} /> Multi-Chain
                        </div>
                    </div>

                    <div className="flex flex-col gap-3.5">
                        {Object.entries(oracleStats).map(([key, data]) => (
                            <div key={key} className="flex flex-col gap-1.5 pb-2.5 border-b border-white/5 last:border-0 last:pb-0">
                                <div className="flex justify-between items-center">
                                    <span className="text-[10px] uppercase font-bold tracking-wider text-gray-500">{data.label}</span>
                                    <div className={`px-1.5 py-0.5 rounded-[4px] text-[9px] font-black uppercase ${
                                        data.status === "Healthy" ? "bg-green-500/10 text-green-400 border border-green-500/20" :
                                        data.status === "Stale" ? "bg-yellow-500/10 text-yellow-500 border border-yellow-500/20" :
                                        data.status === "Error" ? "bg-red-500/10 text-red-400 border border-red-500/20 animate-pulse" :
                                        "bg-gray-500/10 text-gray-400"
                                    }`}>
                                        {data.status}
                                    </div>
                                </div>
                                <div className="flex justify-between items-end">
                                    <div className="flex flex-col">
                                        <span className="text-xl font-bold text-white tracking-tighter">${data.price}</span>
                                    </div>
                                    <div className="flex flex-col items-end">
                                        <span className="text-[9px] text-gray-500 uppercase font-bold tracking-widest mb-0.5">Updated</span>
                                        <span className={`text-[10px] font-mono font-bold ${
                                            data.staleness < 3600 ? "text-green-500/70" :
                                            data.staleness < 86400 ? "text-yellow-500/70" : "text-red-500/70"
                                        }`}>{data.updatedAt}</span>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* CURRENT STAGE CONFIGURATION CARD */}
                <div className="glass-panel p-6 border-l-4 border-accent-pink flex flex-col justify-between">
                    <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-2">
                            <Zap className="text-accent-pink" size={20} />
                            <h3 className="font-bold text-gray-300 uppercase tracking-widest text-xs">Current Stage</h3>
                        </div>
                        <div className={`px-2 py-1 rounded text-[10px] font-bold ${icoStats.active === "ACTIVE" ? "bg-green-500 text-white shadow-[0_0_10px_rgba(34,197,94,0.5)]" : icoStats.active === "PAUSED" ? "bg-red-500/20 text-red-500 animate-pulse border border-red-500/50" : icoStats.hasStaged ? "bg-amber-500/20 text-amber-400 animate-pulse border border-amber-400/30" : (icoStats.currentPhase !== "Not Initialized" ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-500 animate-pulse")}`}>
                            {icoStats.active === "ACTIVE" ? "Active" : icoStats.active === "PAUSED" ? "Paused" : (icoStats.hasStaged ? "Staged" : (icoStats.currentPhase !== "Not Initialized" ? "Configured" : "Not Configured"))}
                        </div>
                    </div>

                    <div className="space-y-3 font-mono text-sm">
                        <div className="flex justify-between items-center text-gray-400">
                            <span>Phase ID:</span>
                            <span className="text-white font-bold">{icoStats.currentPhase}</span>
                        </div>
                        <div className="flex flex-col gap-1 pt-2 border-t border-white/5">
                            <div className="flex justify-between text-xs">
                                <span className="text-gray-500">Start:</span>
                                <span className={icoStats.startTime !== "Not Yet Started" ? "text-gray-300" : "text-amber-400/50"}>{icoStats.startTime}</span>
                            </div>
                            <div className="flex justify-between text-xs">
                                <span className="text-gray-500">End:</span>
                                <span className={icoStats.endTime !== "Dynamic (Phase Target)" ? "text-gray-300" : "text-amber-400/50"}>{icoStats.endTime}</span>
                            </div>
                        </div>
                    </div>
                </div>

            </div>

            {/* CONTRACT ADDRESSES MINI-PANEL */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-4 font-mono">
                <AddressRow label="Token Contract" addr={addresses.EIT} />
                <AddressRow label="ICO Contract" addr={addresses.CROWDSALE} />
                <AddressRow label="Vesting Contract" addr={addresses.VESTING_VAULT} />
                <AddressRow label="Manager Contract" addr={addresses.MANAGER || addresses.DISTRIBUTOR} />
            </div>

            {/* ROW 2: LIVE ICO STATS */}
            <div className="flex items-center justify-between mt-8 mb-4 border-b border-white/10 pb-2">
                <h3 className="text-lg font-semibold text-white">Live ICO Overview</h3>
                {icoStats.isWhitelistEnabled !== null && (
                    icoStats.isWhitelistEnabled ? (
                        <div className="flex items-center gap-2.5 animate-pulse">
                            <div className="w-2.5 h-2.5 bg-amber-500 rounded-full shadow-[0_0_12px_rgba(245,158,11,0.9)] border border-amber-400/50"></div>
                            <span className="text-[12px] font-black text-amber-500 uppercase tracking-[0.25em] drop-shadow-[0_0_10px_rgba(245,158,11,0.6)]">
                                KYC Mode Active
                            </span>
                        </div>
                    ) : (
                        <div className="flex items-center gap-2.5 animate-pulse">
                            <div className="w-2.5 h-2.5 bg-green-500 rounded-full shadow-[0_0_12px_rgba(34,197,94,0.9)] border border-green-400/50"></div>
                            <span className="text-[12px] font-black text-green-500 uppercase tracking-[0.25em] drop-shadow-[0_0_10px_rgba(34,197,94,0.6)]">
                                Open Sale Active
                            </span>
                        </div>
                    )
                )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">

                {/* Panel 1: Raised & Progress */}
                <div className="glass-card p-4 flex flex-col justify-between">
                    <div>
                        <div className="flex justify-between items-start mb-1">
                            <div className="text-gray-400 text-[10px] font-semibold uppercase tracking-wider">Global Raised (USD)</div>
                            <Globe size={20} className="text-accent-gold opacity-50 transition-transform group-hover:scale-110" />
                        </div>
                        <div className="text-2xl font-semibold text-white">${formatCompact(icoStats.totalRaisedUsd)}</div>
                    </div>
                    {/* Progress Bars */}
                    <div className="mt-3 space-y-3">
                        {/* Soft Cap Progress Bar (Segmented 15M total: 3 x 5M) */}
                        <div>
                            <div className="flex justify-between text-[10px] text-gray-400 mb-1 font-mono">
                                <span>Soft Cap</span>
                                <span>${formatCompact(icoStats.totalRaisedUsd)} / ${formatCompact(icoStats.softCapProgress.target)} ({softCapPctLabel}%)</span>
                            </div>

                            {/* Segmented Bar Container */}
                            <div className="w-full h-3 rounded-full overflow-hidden border border-white/10 bg-black/70 shadow-[inset_0_1px_3px_rgba(0,0,0,0.8)] flex p-[2px]">
                                {softCapSegments.map((segment, index) => (
                                    <div
                                        key={segment.label}
                                        className={`h-full w-1/3 bg-slate-950/90 relative overflow-hidden ${index === 0 ? 'rounded-l-full' : ''} ${index === softCapSegments.length - 1 ? 'rounded-r-full' : ''} ${index > 0 ? 'border-l border-black/70' : ''}`}
                                    >
                                        <div
                                            className={`h-full rounded-full transition-all duration-700 ease-out ${segment.fillClass}`}
                                            style={getSegmentStyle(segment.width)}
                                        ></div>
                                        {index < softCapSegments.length - 1 ? (
                                            <div className="absolute inset-y-0 right-0 w-[1px] bg-white/20 shadow-[0_0_4px_rgba(255,255,255,0.1)]" />
                                        ) : null}
                                    </div>
                                ))}
                            </div>

                            {/* Segment Labels */}
                            <div className="grid grid-cols-3 gap-2 text-[8px] text-gray-500 mt-1 px-1 font-mono uppercase tracking-[0.18em]">
                                {softCapSegments.map((segment) => (
                                    <span key={segment.label} className="text-center">
                                        {segment.label}
                                    </span>
                                ))}
                            </div>
                        </div>
                        {/* Hard Cap Multi-Chain Heatmap */}
                        <div className="mt-4 pt-1">
                            <div className="flex justify-between text-[10px] text-gray-400 mb-1 font-mono">
                                <span className="text-white font-semibold flex items-center gap-1"><Globe size={10} className="text-accent-blue" /> Global Cap (Multi-Chain)</span>
                                <span>${formatCompact(icoStats.totalRaisedUsd)} / $100M ({hardCapPctLabel}%)</span>
                            </div>
                            
                            {/* Segmented Bar Container with real multi-chain attribution */}
                            <div className="w-full h-3.5 rounded-full overflow-hidden border border-white/20 bg-black/80 shadow-[inset_0_1px_4px_rgba(0,0,0,0.9)] flex p-[2px]">
                                {/* Polygon Segment (70% Allocation) - Shows POL sales + half of stables as heuristic */}
                                <div className="h-full w-[70%] bg-purple-950/40 relative overflow-hidden rounded-l-full border-r border-black/80 group">
                                    <div
                                        className="absolute inset-0 bg-gradient-to-r from-purple-900 via-fuchsia-600 to-purple-500 transition-all duration-700 ease-out shadow-[0_0_15px_rgba(168,85,247,0.5)]"
                                        style={{ width: `${clampPercentage(((icoStats.polygonRaisedUsd + (icoStats.stableRaisedUsd * 0.5)) / 70000000) * 100)}%` }}
                                    ></div>
                                </div>
                                {/* Base/Arb Segment (30% Allocation Combined) - Shows ETH sales + half of stables */}
                                <div className="h-full w-[30%] bg-blue-950/40 relative overflow-hidden rounded-r-full group">
                                    <div
                                        className="absolute inset-0 bg-gradient-to-r from-blue-900 via-blue-600 to-cyan-500 transition-all duration-700 ease-out shadow-[0_0_15px_rgba(59,130,246,0.5)]"
                                        style={{ width: `${clampPercentage(((icoStats.baseArbRaisedUsd + (icoStats.stableRaisedUsd * 0.5)) / 30000000) * 100)}%` }}
                                    ></div>
                                </div>
                            </div>
                            
                            {/* Heatmap Legend */}
                            <div className="flex justify-between items-center text-[8px] text-gray-400 mt-1.5 px-2 font-mono uppercase tracking-widest text-center">
                                <div className="flex justify-center items-center gap-1">
                                    <span className="w-1.5 h-1.5 rounded-full bg-fuchsia-500"></span> Polygon ($70M)
                                </div>
                                <div className="flex justify-center items-center gap-1">
                                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span> Base
                                </div>
                                <div className="flex justify-center items-center gap-1">
                                    <span className="w-1.5 h-1.5 rounded-full bg-sky-400"></span> Arbitrum
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Panel 2: Tokens & Investors */}
                <div className="glass-card p-4 flex flex-col justify-between min-h-[160px]">
                    <div>
                        <div className="flex justify-between items-start mb-1">
                            <div className="text-gray-400 text-[10px] font-semibold uppercase tracking-wider">Global Tokens Sold</div>
                            <Activity size={20} className="text-accent-blue opacity-50 transition-transform group-hover:scale-110" />
                        </div>
                        <div className="text-2xl font-semibold text-white">
                            {formatCompact(icoStats.totalSold || 0)}
                        </div>

                        {/* Round Breakdown */}
                        <div className="mt-4 grid grid-cols-2 gap-y-2 gap-x-4">
                            <div className="flex flex-col">
                                <span className="text-[9px] text-gray-500 uppercase font-bold tracking-tighter">Seed</span>
                                <span className="text-xs font-mono text-white">
                                    {formatCompact(icoStats.seedSold)}<span className="text-gray-600">/1.5B</span>
                                </span>
                            </div>
                            <div className="flex flex-col">
                                <span className="text-[9px] text-gray-500 uppercase font-bold tracking-tighter">Private</span>
                                <span className="text-xs font-mono text-white">
                                    {formatCompact(icoStats.privateSold)}<span className="text-gray-600">/1.5B</span>
                                </span>
                            </div>
                            <div className="flex flex-col">
                                <span className="text-[9px] text-gray-500 uppercase font-bold tracking-tighter">Crowd</span>
                                <span className="text-xs font-mono text-white">
                                    {formatCompact(icoStats.tokensSold)}<span className="text-gray-600">/10B</span>
                                </span>
                            </div>
                            <div className="flex flex-col">
                                <span className="text-[9px] text-gray-500 uppercase font-bold tracking-tighter">Listing</span>
                                <span className="text-xs font-mono text-white">
                                    2B
                                </span>
                            </div>
                        </div>
                    </div>
                    <div className="mt-3 pt-3 border-t border-white/5 flex justify-between items-center">
                        <span className="text-gray-400 text-[10px] font-semibold uppercase tracking-wider">Global Investors</span>
                        <div className="flex items-center gap-1.5 text-accent-pink bg-accent-pink/10 px-2 py-0.5 rounded border border-accent-pink/20 font-mono text-xs">
                            <Users size={16} />
                            {icoStats.investorCount}
                        </div>
                    </div>
                </div>

                {/* Panel 3: Sale Stage & Time */}
                <div className="glass-card p-4 flex flex-col justify-between relative overflow-hidden group">
                    <div>
                        <div className="text-[10px] font-semibold uppercase tracking-wider mb-2 flex justify-between items-center border-b border-white/5 pb-2">
                            <span className="flex items-center gap-1.5 text-gray-500"><Globe size={12} className="text-accent-blue" /> Network Pulse</span>
                            <div className="flex gap-2.5">
                                {Object.entries(MULTICHAIN_CONFIG).map(([id, cfg]) => {
                                    const status = networkStatus[id];
                                    const isConnectedNet = Number(id) === Number(connectedChainId);
                                    
                                    return (
                                        <div key={id} className="flex items-center gap-1 group/net cursor-help relative" title={`${cfg.name}: ${status || (isConnectedNet ? 'Online' : 'Checking...')}`}>
                                            <div className={`w-2 h-2 rounded-full transition-all duration-500 ${
                                                (status === 'online' || isConnectedNet) ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.7)] animate-pulse' : 
                                                status === 'offline' ? 'bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.9)]' : 
                                                'bg-gray-700 shadow-[0_0_5px_rgba(255,255,255,0.1)]'
                                            }`}></div>
                                            <span className="text-[8px] opacity-0 group-hover/net:opacity-100 transition-opacity bg-black/90 px-1.5 py-0.5 rounded absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap z-50 pointer-events-none border border-white/10">{cfg.name}</span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                        <div className="flex justify-between items-center">
                            {icoStats.active === "ACTIVE" ? (
                                <span className="text-green-400 font-mono flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-green-400 shadow-[0_0_10px_rgba(74,222,128,0.8)] animate-pulse"></span> Active: ✅</span>
                            ) : icoStats.active === "PAUSED" ? (
                                <span className="text-red-500 font-mono flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.8)] animate-pulse"></span> Paused: ⏸</span>
                            ) : icoStats.hasStaged ? (
                                <span className="text-amber-400 font-mono flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-amber-400 shadow-[0_0_5px_rgba(251,191,36,0.8)] animate-pulse"></span> Configured: ✅</span>
                            ) : icoStats.stageConfigured ? (
                                <span className="text-green-400 font-mono flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-green-400 shadow-[0_0_5px_rgba(74,222,128,0.8)]"></span> Configured: ✅</span>
                            ) : (
                                <span className="text-red-400 font-mono flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-red-400 shadow-[0_0_5px_rgba(248,113,113,0.8)]"></span> Configured: No</span>
                            )}
                        </div>
                        <div className="text-xl font-semibold text-white">{icoStats.currentPhase}</div>

                        {/* Config Telemetry Details */}
                        <div className="mt-2 space-y-1">
                            <div className="flex justify-between text-[10px] font-mono">
                                <span className="text-gray-500">Start Time:</span>
                                <span className={icoStats.startTime !== "Not Yet Started" ? "text-gray-300" : "text-amber-400/50"}>{icoStats.startTime}</span>
                            </div>
                            <div className="flex justify-between text-[10px] font-mono">
                                <span className="text-gray-500">End Time:</span>
                                <span className={icoStats.endTime !== "Dynamic (Phase Target)" ? "text-gray-300" : "text-amber-400/50"}>{icoStats.endTime}</span>
                            </div>
                        </div>
                    </div>

                    {icoStats.stageConfigured && timeLeft && (
                        <div className="mt-3 pt-3 border-t border-white/5 flex justify-end items-center">
                            <div className="text-[10px] flex items-center gap-1 font-mono bg-black/30 px-2 py-1 rounded border border-white/10 text-gray-300">
                                <Activity size={12} className="text-accent-blue" /> Ends in: {timeLeft}
                            </div>
                        </div>
                    )}
                </div>

                {/* Panel 4: Allocation Breakdown Table */}
                <div className="glass-card p-4 flex flex-col overflow-y-auto">
                    <div className="text-gray-400 text-[10px] font-semibold uppercase tracking-wider mb-2 shrink-0">Sales Board</div>

                    <div className="w-full text-left text-[9px] uppercase tracking-widest text-gray-500 mb-1 border-b border-white/10 pb-1.5 grid grid-cols-4 gap-2 shrink-0">
                        <div className="col-span-1">Role</div>
                        <div className="text-center">Sales</div>
                        <div className="text-right">Tokens</div>
                        <div className="text-right">Total $</div>
                    </div>

                    <div className="flex flex-col gap-1.5 text-[10px] font-mono mt-1 w-full overflow-y-auto pr-1 custom-scrollbar">
                        {Object.entries(roleAllocations).map(([role, data]) => (
                            <div key={role} className="grid grid-cols-4 gap-2 items-center hover:bg-white/5 p-0.5 rounded transition-colors">
                                <span className="text-gray-400 col-span-1 border-l-2 border-accent-blue/50 pl-1.5">{role}</span>
                                <span className="text-gray-300 text-center font-bold bg-black/20 rounded py-0.5">{data.count}</span>
                                <span className="text-amber-400 font-bold text-right">{formatCompact(data.amount.toString())}</span>
                                <span className="text-green-400 font-bold text-right">${formatCompact(data.usd.toString())}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* ROW 3: SMART CONTRACT DEPLOYMENT (LIVE) */}
            <h3 className="text-lg font-semibold text-white mt-8 mb-4 border-b border-white/10 pb-2 flex items-center gap-2">
                <Target size={20} className="text-accent-pink" /> Smart Contract Deployment
                <span className="text-xs font-mono text-gray-500 bg-black/40 px-2 py-0.5 rounded border border-white/5 ml-2">Live On-Chain Data</span>
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
                <DistributionCard
                    title="Total Supply"
                    value={stats.totalSupply}
                    sub="Global Ceiling"
                    theme="green"
                    icon={Globe}
                    percentage="100.0"
                />
                <DistributionCard
                    title="Crowdsale Stock"
                    value="15000000000"
                    sub="Available Publicly"
                    theme="blue"
                    icon={Target}
                    percentage="30.0"
                />
                <DistributionCard
                    title="Company Inventory"
                    value="15000000000"
                    sub="Treasury Reserves"
                    theme="purple"
                    icon={Database}
                    percentage="30.0"
                />
                <DistributionCard
                    title="Vesting Vault"
                    value="17500000000"
                    sub="Locked Team/Advisors"
                    theme="slate"
                    icon={Lock}
                    percentage="35.0"
                />
                <DistributionCard
                    title="Rewards Pool"
                    value="2500000000"
                    sub="Referrals & Distribution"
                    theme="pink"
                    icon={Gift}
                    percentage="5.0"
                />
            </div>

            {/* ROW 4: TOKENOMICS TARGET ALLOCATION (PLANNED) */}
            <h3 className="text-lg font-semibold text-white mt-8 mb-4 border-b border-white/10 pb-2 flex items-center gap-2">
                <Activity size={20} className="text-accent-blue" /> Tokenomics Target Allocation
                <span className="text-xs font-mono text-gray-500 bg-black/40 px-2 py-0.5 rounded border border-white/5 ml-2">Planned Distribution</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 border-t border-white/5 pt-4">
                <DistributionCard
                    title="Seed, Private, Public (ICO) Sale"
                    value="15000000000"
                    sub="Community & Public"
                    theme="blue"
                    icon={Target}
                    percentage="30"
                    used={tokenomicsUsage.ico}
                />
                <DistributionCard
                    title="Company Inventory"
                    value="15000000000"
                    sub="Transactions Reserve"
                    theme="purple"
                    icon={Database}
                    percentage="30"
                    used={tokenomicsUsage.inventory}
                />
                <DistributionCard
                    title="Founders (Locked)"
                    value="7500000000"
                    sub="Core Team"
                    theme="slate"
                    icon={Lock}
                    percentage="15"
                    used={tokenomicsUsage.founders}
                />
                <DistributionCard
                    title="Team & Advisors"
                    value="5000000000"
                    sub="Contributors/Advisors"
                    theme="slate"
                    icon={Lock}
                    percentage="10"
                    used={tokenomicsUsage.team}
                />
                <DistributionCard
                    title="Strategic Partners"
                    value="5000000000"
                    sub="Ecosystem Partners"
                    theme="slate"
                    icon={Lock}
                    percentage="10"
                    used={tokenomicsUsage.partners}
                />
                <DistributionCard
                    title="Staking Rewards"
                    value="2500000000"
                    sub="Defi Rewards"
                    theme="pink"
                    icon={Gift}
                    percentage="5"
                    used={tokenomicsUsage.rewards}
                />
            </div>

            {/* ANALYTICS VISUALIZATION BLOCK */}
            <div className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Line Chart: Investor Growth */}
                <div className="glass-panel p-6 shadow-xl relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none text-accent-gold"><Users size={120} /></div>
                    <div className="flex items-center gap-3 mb-6 relative z-10">
                        <div className="bg-accent-gold/20 p-2 rounded-lg text-accent-gold border border-accent-gold/30">
                            <TrendingUp size={20} />
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-white tracking-wide">Investor Growth</h3>
                            <p className="text-xs text-gray-400">Cumulative unique addresses over time</p>
                        </div>
                    </div>
                    <div className="h-[250px] w-full relative z-10">
                        {isLoadingCharts ? (
                            <div className="w-full h-full flex items-center justify-center text-gray-500 text-sm animate-pulse">Syncing on-chain aggregates...</div>
                        ) : (
                            <ResponsiveContainer width="100%" height="100%">
                                <AreaChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                                    <defs>
                                        <linearGradient id="colorInvestors" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.8} />
                                            <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#333" vertical={false} />
                                    <XAxis dataKey="name" stroke="#666" fontSize={12} tickMargin={10} />
                                    <YAxis stroke="#666" fontSize={12} allowDecimals={false} />
                                    <Tooltip
                                        contentStyle={{ backgroundColor: '#111', borderColor: '#333', borderRadius: '8px', color: '#fff' }}
                                        itemStyle={{ color: '#f59e0b', fontWeight: 'bold' }}
                                    />
                                    <Area type="monotone" dataKey="cumulativeInvestors" name="Total Investors" stroke="#f59e0b" strokeWidth={3} fillOpacity={1} fill="url(#colorInvestors)" />
                                </AreaChart>
                            </ResponsiveContainer>
                        )}
                    </div>
                </div>

                {/* Bar Chart: Daily Tokens Sold */}
                <div className="glass-panel p-6 shadow-xl relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none text-accent-blue"><Layers size={120} /></div>
                    <div className="flex items-center gap-3 mb-6 relative z-10">
                        <div className="bg-accent-blue/20 p-2 rounded-lg text-accent-blue border border-accent-blue/30">
                            <Activity size={20} />
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-white tracking-wide">Daily Token Sales</h3>
                            <p className="text-xs text-gray-400">Tokens distributed per day</p>
                        </div>
                    </div>
                    <div className="h-[250px] w-full relative z-10">
                        {isLoadingCharts ? (
                            <div className="w-full h-full flex items-center justify-center text-gray-500 text-sm animate-pulse">Syncing on-chain aggregates...</div>
                        ) : (
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#333" vertical={false} />
                                    <XAxis dataKey="name" stroke="#666" fontSize={12} tickMargin={10} />
                                    <YAxis stroke="#666" fontSize={12} />
                                    <Tooltip
                                        contentStyle={{ backgroundColor: '#111', borderColor: '#333', borderRadius: '8px', color: '#fff' }}
                                        itemStyle={{ color: '#3b82f6', fontWeight: 'bold' }}
                                        cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                                    />
                                    <Bar dataKey="tokensSold" name="Tokens Sold" fill="#3b82f6" radius={[4, 4, 0, 0]} barSize={40} />
                                </BarChart>
                            </ResponsiveContainer>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default DashboardPanel;
