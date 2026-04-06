import React, { useState, useEffect, useCallback } from 'react';
import {
  ShoppingBag, Search, X, Filter, Download, ExternalLink,
  Wallet, Clock, Zap, ShieldCheck, Globe, User, ArrowUpDown, RefreshCw,
  Copy, Check
} from 'lucide-react';
import { API_URL } from '../utils/logger';
const EXPLORER_URL = "https://amoy.polygonscan.com/tx/";

const ROLE_CONFIG = {
    SEED: { label: 'Seed Investor', color: 'purple', icon: User },
    PRIVATE: { label: 'Private Investor', color: 'blue', icon: User },
    PUBLIC_KYC: { label: 'Public (KYC)', color: 'amber', icon: ShieldCheck },
    PUBLIC_OPEN: { label: 'Public (Open)', color: 'green', icon: Globe },
};

const NETWORK_CONFIG = {
    137: { name: 'Polygon', icon: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/polygon/info/logo.png', color: 'purple', explorer: 'https://polygonscan.com/tx/' },
    80002: { name: 'Amoy', icon: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/polygon/info/logo.png', color: 'purple', explorer: 'https://amoy.polygonscan.com/tx/' },
    8453: { name: 'Base', icon: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/base/info/logo.png', color: 'blue', explorer: 'https://basescan.org/tx/' },
    84532: { name: 'Base Sepolia', icon: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/base/info/logo.png', color: 'blue', explorer: 'https://sepolia.basescan.org/tx/' },
    42161: { name: 'Arbitrum', icon: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/arbitrum/info/logo.png', color: 'cyan', explorer: 'https://arbiscan.io/tx/' },
    421614: { name: 'Arb Sepolia', icon: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/arbitrum/info/logo.png', color: 'cyan', explorer: 'https://sepolia.arbiscan.io/tx/' },
};

const getNetworkInfo = (chainId) => {
    return NETWORK_CONFIG[chainId] || { name: 'Unknown', color: 'gray', explorer: 'https://amoy.polygonscan.com/tx/' };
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

const SalesLogPanel = ({ signer, addresses, setStatus, isProcessing, setIsProcessing, adminKey }) => {
    const [sales, setSales] = useState([]);
    const [searchTerm, setSearchTerm] = useState("");
    const [filterRole, setFilterRole] = useState("ALL");
    const [filterCrypto, setFilterCrypto] = useState("ALL");
    const [copiedId, setCopiedId] = useState(null);

    const fetchSales = useCallback(async () => {
        try {
            setIsProcessing(true);
            const headers = adminKey ? { 'x-admin-key': adminKey } : {};
            const res = await fetch(`${API_URL}/sales/log`, { headers });
            const data = await res.json();
            setSales(Array.isArray(data) ? data : []);
        } catch (e) {
            console.error("Failed to fetch sales log:", e);
        } finally {
            setIsProcessing(false);
        }
    }, [adminKey]);

    useEffect(() => {
        fetchSales();
    }, [fetchSales]);

    // Filtering Logic
    const filteredSales = sales.filter(s => {
        const matchesSearch = searchTerm === "" || 
            s.address.toLowerCase().includes(searchTerm.toLowerCase()) || 
            s.txHash.toLowerCase().includes(searchTerm.toLowerCase()) ||
            (s.userName && formatName(s.userName).toLowerCase().includes(searchTerm.toLowerCase()));
        
        const matchesRole = filterRole === "ALL" || s.role === filterRole;
        const matchesCrypto = filterCrypto === "ALL" || s.crypto === filterCrypto;

        return matchesSearch && matchesRole && matchesCrypto;
    });

    const formatHash = (h) => `${h.slice(0, 6)}...${h.slice(-4)}`;
    const formatDate = (d) => new Date(d).toLocaleString();

    const handleCopy = (text, id) => {
        navigator.clipboard.writeText(text);
        setCopiedId(id);
        setTimeout(() => setCopiedId(null), 2000);
    };

    return (
        <div className="space-y-6 animate-fade-in relative z-10 pb-10">
            {/* Header Area */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h2 className="text-2xl font-bold text-white flex items-center gap-3">
                        <ShoppingBag className="text-accent-blue" />
                        Sales Log
                    </h2>
                    <p className="text-gray-400 text-sm mt-1">Real-time audit of all token sales across Seed, Private, and Public rounds.</p>
                </div>
                
                <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2">
                        <div className="flex items-center gap-2 bg-white/5 px-3 py-1 rounded border border-white/10 text-[10px] uppercase font-bold text-gray-400 font-mono h-7">
                            <span className="text-accent-blue">Records:</span> {filteredSales.length}
                        </div>
                        {filteredSales.length > 0 && (
                            <>
                                <div className="text-[10px] font-mono font-bold text-white bg-accent-blue/20 px-2 py-1 rounded border border-accent-blue/30 h-7 flex items-center">
                                    {filteredSales.reduce((acc, s) => acc + Number(s.amount || 0), 0).toLocaleString()} EIT
                                </div>
                                <div className="text-[10px] font-mono font-bold text-amber-400 bg-amber-400/20 px-2 py-1 rounded border border-amber-400/30 h-7 flex items-center">
                                    ${filteredSales.reduce((acc, s) => {
                                        const amt = Number(s.amount || 0);
                                        let usd = Number(s.amountUSD || 0);
                                        if (!usd || usd === 0) {
                                            if (s.role === 'SEED') usd = amt * 0.001;
                                            else if (s.role === 'PRIVATE') usd = amt * 0.002;
                                            else usd = amt * 0.005;
                                        }
                                        return acc + usd;
                                    }, 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </div>
                            </>
                        )}
                    </div>
                    <div className="flex items-center gap-2 bg-green-500/5 px-3 py-1.5 rounded-lg border border-green-500/10 text-[10px] uppercase font-bold text-green-400 font-mono">
                        <div className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse"></div>
                        Live Sync
                    </div>
                    <button 
                        onClick={fetchSales}
                        className="p-2 bg-white/5 hover:bg-white/10 rounded-lg text-gray-400 transition-all border border-white/10"
                        title="Refresh Log"
                    >
                        <Zap size={18} className={isProcessing ? "animate-spin text-accent-blue" : ""} />
                    </button>
                </div>
            </div>

            {/* Top Bar: Search and Filters */}
            <div className="glass-panel p-4 flex flex-col lg:flex-row gap-4 items-center justify-between border-b border-white/10">
                <div className="relative w-full lg:w-96 group">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 group-focus-within:text-accent-blue transition-colors" size={18} />
                    <input 
                        type="text"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Search Wallet or Tx Hash..."
                        className="w-full bg-black/40 border border-white/10 rounded-xl py-2.5 pl-10 pr-10 text-white placeholder:text-gray-600 focus:outline-none focus:border-accent-blue/50 transition-all"
                    />
                    {searchTerm && (
                        <button 
                            onClick={() => setSearchTerm("")}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white transition-colors"
                        >
                            <X size={16} />
                        </button>
                    )}
                </div>

                <div className="flex items-center gap-3 w-full lg:w-auto">
                    <div className="flex items-center gap-2 bg-white/5 px-3 py-1.5 rounded-xl border border-white/10">
                        <Filter size={14} className="text-accent-blue" />
                        <select 
                            value={filterRole}
                            onChange={(e) => setFilterRole(e.target.value)}
                            className="bg-transparent text-gray-300 text-sm focus:outline-none cursor-pointer"
                        >
                            <option value="ALL">All Roles</option>
                            <option value="SEED">Seed</option>
                            <option value="PRIVATE">Private</option>
                            <option value="PUBLIC_KYC">Public (KYC)</option>
                            <option value="PUBLIC_OPEN">Public (Open)</option>
                        </select>
                    </div>

                    <div className="flex items-center gap-2 bg-white/5 px-3 py-1.5 rounded-xl border border-white/10">
                        <Zap size={14} className="text-accent-purple" />
                        <select 
                            value={filterCrypto}
                            onChange={(e) => setFilterCrypto(e.target.value)}
                            className="bg-transparent text-gray-300 text-sm focus:outline-none cursor-pointer"
                        >
                            <option value="ALL">All Crypto</option>
                            <option value="ETH">ETH</option>
                            <option value="USDT">USDT</option>
                            <option value="USDC">USDC</option>
                        </select>
                    </div>
                </div>
            </div>

            {/* Table Area */}
            <div className="glass-panel overflow-hidden border border-white/5">
                <div className="overflow-x-auto">
                    <table className="w-full border-collapse">
                        <thead>
                            <tr className="bg-white/5 text-gray-400 text-[10px] uppercase tracking-widest font-bold">
                                <th className="px-6 py-4 text-left">Transaction ID</th>
                                <th className="px-6 py-4 text-left">Investor / Wallet</th>
                                <th className="px-6 py-4 text-left">Role</th>
                                <th className="px-6 py-4 text-left">Network</th>
                                <th className="px-6 py-4 text-right">Tokens Bought</th>
                                <th className="px-6 py-4 text-left">Whitelisted</th>
                                <th className="px-6 py-4 text-left">Bought With</th>
                                <th className="px-6 py-4 text-left">Timestamp</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                            {isProcessing && filteredSales.length === 0 ? (
                                <tr>
                                    <td colSpan="7" className="px-6 py-20 text-center">
                                        <div className="flex flex-col items-center gap-3 text-gray-500">
                                            <RefreshCw className="animate-spin text-accent-blue" size={32} />
                                            <span className="font-mono text-xs uppercase tracking-widest">Fetching Blockchain Records...</span>
                                        </div>
                                    </td>
                                </tr>
                            ) : filteredSales.length === 0 ? (
                                <tr>
                                    <td colSpan="7" className="px-6 py-20 text-center">
                                        <div className="flex flex-col items-center gap-3 text-gray-600 font-mono text-xs">
                                            <X size={32} className="text-gray-700" />
                                            <span>No transactions found matching criteria.</span>
                                        </div>
                                    </td>
                                </tr>
                            ) : (
                                filteredSales.map((sale) => {
                                    const role = ROLE_CONFIG[sale.role] || { label: sale.role, color: 'gray', icon: User };
                                    const RoleIcon = role.icon;
                                    
                                    // Compliance Whitelist Logic
                                    const isWhitelisted = (sale.isWhitelisted || sale.role === 'SEED' || sale.role === 'PRIVATE' || sale.role === 'PUBLIC_KYC' || sale.kycProviderLabel)
                                        ? "Yes"
                                        : "No";
                                    const whitelistDetail = sale.kycProviderLabel
                                        ? `Verified via ${sale.kycProviderLabel}`
                                        : (sale.role === 'SEED' || sale.role === 'PRIVATE'
                                            ? 'Approved from Vesting / HR'
                                            : null);

                                    const netInfo = getNetworkInfo(sale.chainId);
                                    
                                    return (
                                        <tr key={sale.id} className="hover:bg-white/[0.02] transition-colors group">
                                            <td className="px-6 py-4">
                                                <a 
                                                    href={`${netInfo.explorer}${sale.txHash}`} 
                                                    target="_blank" 
                                                    rel="noopener noreferrer"
                                                    className="flex items-center gap-2 text-accent-blue hover:text-blue-300 transition-colors font-mono text-xs"
                                                >
                                                    {formatHash(sale.txHash)}
                                                    <ExternalLink size={12} className="opacity-0 group-hover:opacity-100 transition-opacity" />
                                                </a>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="flex flex-col gap-0.5 justify-center">
                                                    <div className="text-white font-bold text-sm tracking-tight">
                                                        {formatName(sale.userName) || "External Wallet"}
                                                    </div>
                                                    <div className="flex items-center gap-2 group/addr">
                                                        <span className="font-mono text-gray-500 text-[10px] tracking-tighter">
                                                            {sale.address.slice(0, 6)}...{sale.address.slice(-6)}
                                                            </span>
                                                        <button 
                                                            onClick={() => handleCopy(sale.address, sale.id)}
                                                            className={`p-1.5 rounded-md transition-all ${
                                                                copiedId === sale.id 
                                                                    ? "bg-green-500/20 text-green-400" 
                                                                    : "bg-white/5 text-gray-500 hover:text-white hover:bg-white/10 opacity-0 group-hover/addr:opacity-100"
                                                            }`}
                                                            title="Copy Address"
                                                        >
                                                            {copiedId === sale.id ? <Check size={12} /> : <Copy size={12} />}
                                                        </button>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className={`inline-flex items-center gap-1.5 px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider bg-${role.color}-500/10 text-${role.color}-400 border border-${role.color}-500/20`}>
                                                    <RoleIcon size={12} />
                                                    {role.label}
                                                </div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="flex items-center gap-2">
                                                    {netInfo.icon && <img src={netInfo.icon} alt={netInfo.name} className="w-4 h-4 object-contain" />}
                                                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">{netInfo.name}</span>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 text-right">
                                                <div className="text-white font-bold font-mono">
                                                    {Number(sale.amount).toLocaleString()} <span className="text-[10px] text-gray-500 uppercase ml-1">EIT</span>
                                                </div>
                                                {sale.amountUSD && (
                                                    <div className="text-[10px] text-gray-500">
                                                        ≈ ${Number(sale.amountUSD).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="flex flex-col items-start gap-1">
                                                    <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${isWhitelisted === "Yes" ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-400"}`}>
                                                        {isWhitelisted === "Yes" ? <ShieldCheck size={12} /> : <X size={12} />}
                                                        {isWhitelisted}
                                                    </div>
                                                    {whitelistDetail && (
                                                        <div className="text-[10px] text-gray-500">
                                                            {whitelistDetail}
                                                        </div>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="flex items-center gap-2 text-gray-300 font-mono text-xs">
                                                    <span className="text-accent-blue font-bold">
                                                        {sale.crypto === 'ETH' ? 'Ξ' : (sale.crypto === 'USDT' ? '₮' : 'S')}
                                                    </span>
                                                    <span className="text-[10px] text-gray-500">{sale.crypto || 'ETH'}</span>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 text-xs text-gray-500 font-mono">
                                                {formatDate(sale.timestamp || sale.createdAt)}
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>


        </div>
    );
};

export default SalesLogPanel;
