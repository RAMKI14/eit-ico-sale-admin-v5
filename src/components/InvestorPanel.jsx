import React, { useState, useEffect } from 'react';
import { ethers } from 'ethers';
import { Users, Search, RefreshCw, BarChart3, Database, X } from 'lucide-react';
import CrowdsaleABI from '../EITCrowdsale.json';
import VaultABI from '../EITVestingVault.json';
import addresses from '../frontend-config.json';
import { API_URL } from '../utils/logger';

const getRoleDetails = (role) => {
    const r = String(role || '').toUpperCase();
    switch (r) {
        case 'SEED': return { name: 'Seed Investor', cliff: '6 Months', vest: '24 Months' };
        case 'PRIVATE': return { name: 'Private Investor', cliff: '3 Months', vest: '18 Months' };
        case 'TEAM': return { name: 'Team Member', cliff: '6 Months', vest: '36 Months' };
        case 'PARTNER': return { name: 'Partner', cliff: '3 Months', vest: '24 Months' };
        case 'FOUNDER': return { name: 'Founder', cliff: '12 Months', vest: '48 Months' };
        case 'ADVISOR': return { name: 'Advisor / Strategic Advisor', cliff: '12 Months', vest: '48 Months' };
        default: return { name: role, cliff: '-', vest: '-' };
    }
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

const InvestorPanel = ({ signer, addresses, setStatus, isProcessing, setIsProcessing, adminKey, showNotification }) => {
    const [investors, setInvestors] = useState([]);
    const [searchTerm, setSearchTerm] = useState("");
    const [metrics, setMetrics] = useState({
        seedCount: 0,
        privateCount: 0,
        totalRaisedUSD: 0,
        topInvestor: 'N/A',
        topInvestorTokens: 0,
        topInvestorRole: '',
        concentrationValue: 0,
        concentrationLabel: 'Top 5 Concentration'
    });

    useEffect(() => {
        if (signer) {
            fetchInvestors();
        }
    }, [signer]);

    const fetchInvestors = async () => {
        try {
            setIsProcessing(true);
            const provider = signer.provider || new ethers.BrowserProvider(window.ethereum);
            
            const crdAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const vaultAddr = addresses?.VESTING_VAULT && typeof addresses.VESTING_VAULT === 'string' && addresses.VESTING_VAULT.startsWith('0x') ? addresses.VESTING_VAULT : ethers.ZeroAddress;

            const contract = new ethers.Contract(crdAddr, CrowdsaleABI.abi, provider);
            const vaultContract = new ethers.Contract(vaultAddr, VaultABI.abi, provider);

            // Fetch all data sources
            const headers = adminKey ? { 'x-admin-key': adminKey } : {};
            const [events, vestingRes, salesRes] = await Promise.all([
                contract.queryFilter(contract.filters.TokensPurchased()),
                fetch(`${API_URL}/vesting/list`, { headers }),
                fetch(`${API_URL}/sales/log`, { headers })
            ]);

            const crowdsaleAddresses = [...new Set(events.map(e => (e.args.buyer || e.args.beneficiary || "").toLowerCase()))].filter(Boolean);
            
            let vestingData = [];
            if (vestingRes.ok) vestingData = await vestingRes.json();

            let salesLog = [];
            if (salesRes.ok) salesLog = await salesRes.json();

            const vestingMap = {};
            vestingData.forEach(v => {
                if (v.address) vestingMap[v.address.toLowerCase()] = v;
            });

            // Unified set of all investor addresses
            const allAddresses = [...new Set([
                ...crowdsaleAddresses, 
                ...vestingData.map(v => v.address?.toLowerCase()).filter(Boolean),
                ...salesLog.map(s => s.address?.toLowerCase()).filter(Boolean)
            ])];

            const investorData = [];

            for (const addrLower of allAddresses) {
                try {
                    // Normalize address
                    const originalAddr = vestingMap[addrLower]?.address || 
                                       salesLog.find(s => s.address?.toLowerCase() === addrLower)?.address ||
                                       events.find(e => (e.args.buyer || e.args.beneficiary || "").toLowerCase() === addrLower)?.args.buyer || 
                                       events.find(e => (e.args.buyer || e.args.beneficiary || "").toLowerCase() === addrLower)?.args.beneficiary;
                    
                    if (!originalAddr) continue;

                    let roleStr = "Public";
                    if (vestingMap[addrLower]) {
                        const vData = vestingMap[addrLower];
                        roleStr = getRoleDetails(vData.role).name;
                    }

                    // Fetch contributions from contract as fallback (Only for Seed/Private or if DB lacks detail)
                    let eth = 0n;
                    let stable = 0n;
                    if (roleStr === 'Seed' || roleStr === 'Private') {
                        [eth, stable] = await Promise.all([
                            contract.ethContributed(originalAddr).catch(() => 0n),
                            contract.stableContributed(originalAddr).catch(() => 0n)
                        ]);
                    }

                    // Sum up all sources for this wallet
                    const blockchainTokens = events
                        .filter(e => (e.args.buyer || e.args.beneficiary || "").toLowerCase() === addrLower)
                        .reduce((acc, e) => acc + parseFloat(ethers.formatEther(e.args.tokenAmount)), 0);

                    const dbSales = salesLog.filter(s => s.address?.toLowerCase() === addrLower);
                    // Exclude vesting-sourced entries (id prefixed "vest-") to avoid double-counting
                    // when we also add the vesting vault amount below.
                    const hasVesting = !!vestingMap[addrLower];
                    const nonVestingSales = hasVesting ? dbSales.filter(s => !String(s.id).startsWith('vest-')) : dbSales;
                    const dbTokens = nonVestingSales.reduce((acc, s) => acc + Number(s.amount || 0), 0);
                    const dbUSD = nonVestingSales.reduce((acc, s) => acc + Number(s.amountUSD || 0), 0);

                    let claimableText = (blockchainTokens > 0 || dbTokens > 0) ? "Yes" : "-";
                    let totalTokens = Math.max(blockchainTokens, dbTokens); // Use the higher of blockchain or DB as source of truth for total
                    
                    // Add vesting amounts if applicable
                    if (vestingMap[addrLower]) {
                        const vData = vestingMap[addrLower];
                        try {
                            const schedule = await vaultContract.vestingSchedules(originalAddr).catch(() => null);
                            const vaultAmount = schedule ? Number(ethers.formatEther(schedule.totalAmount || schedule[2] || 0)) : Number(vData.amount || 0);
                            totalTokens += vaultAmount;

                            const details = getRoleDetails(vData.role);
                            claimableText = `Cliff: ${details.cliff}, Vesting: ${details.vest}`;
                        } catch (e) {
                            totalTokens += Number(vData.amount || 0);
                        }
                    }

                    investorData.push({
                        address: originalAddr,
                        name: vestingMap[addrLower]?.name || salesLog.find(s => s.address?.toLowerCase() === addrLower)?.userName || "",
                        role: roleStr,
                        allocation: totalTokens,
                        unlocked: 0, // Simplified for now
                        crypto: vestingMap[addrLower]?.crypto || (dbSales[0]?.crypto) || (Number(ethers.formatEther(eth)) > 0 ? "ETH" : (Number(ethers.formatUnits(stable, 6)) > 0 ? "USDT" : "-")),
                        claimableText: claimableText
                    });
                } catch (e) {
                    console.warn(`Could not fetch data for ${addrLower}`, e);
                }
            }

            const filteredData = investorData.filter(inv => 
                inv.role === 'Seed Investor' || inv.role === 'Private Investor'
            );
            filteredData.sort((a, b) => b.allocation - a.allocation);

            const seedInvestors = filteredData.filter(inv => inv.role === 'Seed Investor');
            const privateInvestors = filteredData.filter(inv => inv.role === 'Private Investor');
            const topHolder = filteredData.length > 0 ? filteredData[0] : null;

            // Calculate Total Raised USD ONLY for Seed and Private
            const totalRaisedUSD = filteredData.reduce((sum, inv) => {
                const price = inv.role === 'Seed Investor' ? 0.001 : 0.002;
                return sum + (inv.allocation * price);
            }, 0);

            // Revised Concentration calculation (Top 5 of Seed/Private investors)
            const INVESTOR_POOL = 3000000000; // 3B Allocated for Seed/Private
            const topNAlloc = filteredData.slice(0, 5).reduce((sum, inv) => sum + inv.allocation, 0);
            const concentrationValue = (topNAlloc / INVESTOR_POOL) * 100;

            setInvestors(filteredData);
            setMetrics({
                seedCount: seedInvestors.length,
                privateCount: privateInvestors.length,
                totalRaisedUSD: totalRaisedUSD,
                topInvestor: topHolder ? `${topHolder.address.substring(0, 6)}...${topHolder.address.substring(38)}` : 'None',
                topInvestorTokens: topHolder ? topHolder.allocation : 0,
                topInvestorRole: topHolder ? topHolder.role : '',
                concentrationValue,
                concentrationLabel: 'Top 5 Concentration'
            });

            setStatus("✅ Investor Data Loaded");
        } catch (error) {
            console.error(error);
            if (showNotification) showNotification("Failed to synchronize investor registry.", "danger");
            setStatus("❌ Sync Failed");
        } finally {
            setIsProcessing(false);
        }
    };

    const filteredInvestors = investors.filter(inv =>
        inv.address.toLowerCase().includes(searchTerm.toLowerCase()) || 
        formatName(inv.name).toLowerCase().includes(searchTerm.toLowerCase())
    );

    return (
        <div className="space-y-6 animate-fade-in relative z-10 pb-10">
            {/* HEADER METRICS */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="glass-panel p-5 border-l-4 border-l-purple-500">
                    <div className="flex justify-between items-start mb-2">
                        <div className="text-gray-400 text-xs font-bold uppercase tracking-wider">Seed Investors</div>
                        <Users className="text-purple-400 opacity-50" size={20} />
                    </div>
                    <div className="text-3xl font-display font-bold text-white">{metrics.seedCount}</div>
                    <div className="text-gray-500 text-[10px] mt-1 uppercase font-bold tracking-tighter">wallets</div>
                </div>

                <div className="glass-panel p-5 border-l-4 border-l-accent-blue">
                    <div className="flex justify-between items-start mb-2">
                        <div className="text-gray-400 text-xs font-bold uppercase tracking-wider">Private Investors</div>
                        <Users className="text-accent-blue opacity-50" size={20} />
                    </div>
                    <div className="text-3xl font-display font-bold text-white">{metrics.privateCount}</div>
                    <div className="text-gray-500 text-[10px] mt-1 uppercase font-bold tracking-tighter">wallets</div>
                </div>

                <div className="glass-panel p-5 border-l-4 border-l-green-500">
                    <div className="flex justify-between items-start mb-2">
                        <div className="text-gray-400 text-xs font-bold uppercase tracking-wider">Total Raised</div>
                        <BarChart3 className="text-green-400 opacity-50" size={20} />
                    </div>
                    <div className="text-3xl font-display font-bold text-green-400">
                        ${metrics.totalRaisedUSD >= 1_000_000
                            ? (metrics.totalRaisedUSD / 1_000_000).toFixed(2) + 'M'
                            : metrics.totalRaisedUSD >= 1_000
                                ? (metrics.totalRaisedUSD / 1_000).toFixed(1) + 'K'
                                : metrics.totalRaisedUSD.toFixed(2)}
                    </div>
                    <div className="text-gray-500 text-[10px] mt-1 uppercase font-bold tracking-tighter">Seed × $0.001 + Private × $0.002</div>
                </div>

                <div className="glass-panel p-5 border-l-4 border-l-accent-gold">
                    <div className="flex justify-between items-start mb-2">
                        <div className="text-gray-400 text-[10px] font-bold uppercase tracking-wider">{metrics.concentrationLabel}</div>
                        <Database className="text-accent-gold opacity-50" size={20} />
                    </div>
                    <div className="text-3xl font-display font-bold text-white">{metrics.concentrationValue.toFixed(2)}%</div>
                    <div className="text-gray-500 text-[10px] mt-1 uppercase font-bold tracking-tighter">of total investor allocation</div>
                </div>

                <div className="glass-panel p-5 border-l-4 border-l-accent-gold">
                    <div className="flex justify-between items-start mb-2">
                        <div className="text-gray-400 text-xs font-bold uppercase tracking-wider">Top Holder</div>
                        <BarChart3 className="text-accent-gold opacity-50" size={20} />
                    </div>
                    <div className="text-base font-mono text-accent-gold font-bold mt-1 leading-none">{metrics.topInvestor}</div>
                    <div className="text-accent-blue text-sm font-bold mt-1">{metrics.topInvestorTokens.toLocaleString()} EIT</div>
                    <div className="text-gray-500 text-[10px] mt-1 uppercase font-bold tracking-tighter">Role: {metrics.topInvestorRole} Investor</div>
                </div>
            </div>

            {/* INVESTOR TABLE */}
            <div className="glass-panel p-6 border border-white/5">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
                    <h3 className="text-xl font-display font-bold text-white flex items-center gap-2">
                        <Database size={22} className="text-accent-blue" /> Investor Ledger
                    </h3>

                    <div className="flex w-full md:w-auto gap-3 items-center">
                        <div className="flex items-center bg-white/5 border border-white/10 rounded-full px-4 py-2 gap-3 flex-1 md:w-80 focus-within:border-accent-blue/50 transition-colors">
                            <Search size={15} className="text-gray-500 shrink-0" />
                            <input
                                type="text"
                                placeholder="Search wallet address..."
                                className="bg-transparent text-sm text-white placeholder-gray-500 outline-none w-full"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                            />
                            {searchTerm && (
                                <button onClick={() => setSearchTerm('')} className="text-gray-500 hover:text-white transition shrink-0">
                                    <X size={14} />
                                </button>
                            )}
                        </div>
                        <button
                            onClick={fetchInvestors}
                            disabled={isProcessing}
                            className="bg-white/10 hover:bg-white/20 text-white border border-white/20 px-4 py-2 rounded-lg transition flex items-center gap-2 disabled:opacity-50"
                        >
                            <RefreshCw size={16} className={isProcessing ? "animate-spin" : ""} /> Refresh
                        </button>
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                        <thead className="text-xs text-gray-400 uppercase bg-black/30 font-bold border-b border-white/10">
                            <tr>
                                <th className="p-4 rounded-tl-lg">Investor / Wallet</th>
                                <th className="p-4">Role</th>
                                <th className="p-4">Allocation</th>
                                <th className="p-4">Unlocked</th>
                                <th className="p-4">CRYPTO</th>
                                <th className="p-4 rounded-tr-lg">Claimable</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5 bg-black/10">
                            {isProcessing && investors.length === 0 ? (
                                <tr>
                                    <td colSpan="6" className="p-8 text-center text-gray-400">
                                        <div className="flex justify-center items-center gap-2">
                                            <RefreshCw className="animate-spin text-accent-blue" size={20} />
                                            <span>Scanning On-Chain Events & Vault Records...</span>
                                        </div>
                                    </td>
                                </tr>
                            ) : filteredInvestors.length > 0 ? (
                                filteredInvestors.map((inv, idx) => (
                                    <tr key={inv.address} className="hover:bg-white/5 transition font-mono border-b border-white/5">
                                        <td className="p-4">
                                            <div className="text-white font-bold">{formatName(inv.name) || "External Wallet"}</div>
                                            <div className="text-[10px] text-gray-500 font-mono">{inv.address.substring(0, 6)}...{inv.address.substring(38)}</div>
                                        </td>
                                        <td className="p-4">
                                            <span className={`px-2 py-1 rounded text-[10px] uppercase font-bold tracking-wider ${inv.role === 'Public' ? 'bg-blue-500/20 text-blue-400' :
                                                inv.role === 'Seed Investor' ? 'bg-purple-500/20 text-purple-400' :
                                                    inv.role === 'Private Investor' ? 'bg-blue-500/20 text-blue-400' :
                                                        'bg-amber-500/20 text-amber-400'
                                                }`}>
                                                {inv.role}
                                            </span>
                                        </td>
                                        <td className="p-4 text-accent-blue font-bold">{inv.allocation.toLocaleString(undefined, { maximumFractionDigits: 0 })} EIT</td>
                                        <td className="p-4 text-green-400 font-bold">{inv.unlocked.toLocaleString(undefined, { maximumFractionDigits: 0 })} EIT</td>
                                        <td className="p-4 text-gray-300 font-bold">{inv.crypto}</td>
                                        <td className="p-4 text-gray-400">
                                            {inv.claimableText === 'Yes'
                                                ? <span className="text-green-400 font-bold">Yes</span>
                                                : <span className="text-xs">{inv.claimableText}</span>
                                            }
                                        </td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan="6" className="p-8 text-center text-gray-500">
                                        No investors found matching "{searchTerm}"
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

export default InvestorPanel;
