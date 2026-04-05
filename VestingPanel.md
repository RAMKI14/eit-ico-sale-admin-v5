import React, { useState, useEffect } from 'react';
import { ethers } from 'ethers';
import { UserPlus, Clock, Copy, Check, Search, X, ShieldCheck } from 'lucide-react';
import VaultABI from '../EITVestingVault.json';
import addresses from '../frontend-config.json';

const API_URL = "http://localhost:3001/api";

const getRoleDetails = (role) => {
    switch (role) {
        case 'SEED': return { name: 'Seed Investor', cliff: '6 Months', vest: '24 Months', revocable: false };
        case 'PRIVATE': return { name: 'Private Investor', cliff: '3 Months', vest: '18 Months', revocable: false };
        case 'TEAM': return { name: 'Team Member', cliff: '6 Months', vest: '36 Months', revocable: true };
        case 'PARTNER': return { name: 'Partner', cliff: '3 Months', vest: '24 Months', revocable: true };
        case 'FOUNDER': return { name: 'Founder', cliff: '12 Months', vest: '48 Months', revocable: false };
        default: return { name: role, cliff: '-', vest: '-', revocable: false };
    }
};

const VestingPanel = ({ signer, addresses, setStatus }) => {
    const [loading, setLoading] = useState(false);
    const [filterRole, setFilterRole] = useState('ALL');
    const [searchTerm, setSearchTerm] = useState('');
    const [copied, setCopied] = useState("");

    const [formData, setFormData] = useState({
        name: "",
        beneficiary: "",
        amount: "",
        role: "SEED",
        category: "KOL / Influencer",
        note: ""
    });

    const [employees, setEmployees] = useState([]);
    const [currentPage, setCurrentPage] = useState(1);
    const ITEMS_PER_PAGE = 20;

    useEffect(() => {
        if (signer) {
            fetchEmployees();
        }
    }, [signer]);

    const fetchEmployees = async () => {
        try {
            setLoading(true);
            const res = await fetch(`${API_URL}/vesting/list`);
            const dbData = await res.json();

            if (Array.isArray(dbData)) {
                const provider = signer.provider || new ethers.BrowserProvider(window.ethereum);
                const contract = new ethers.Contract(addresses.VESTING_VAULT, VaultABI.abi, provider);

                // Fetch live contract data for each DB employee
                const liveDataPromises = dbData.map(async (emp) => {
                    try {
                        // Assuming standard vesting getters
                        const [schedule, releasable] = await Promise.all([
                            contract.getVestingSchedule(emp.address).catch(() => null),
                            contract.releasableAmount(emp.address).catch(() => 0n)
                        ]);

                        return {
                            ...emp,
                            onChain: schedule ? {
                                amount: ethers.formatEther(schedule[0] || schedule.amount || 0),
                                released: ethers.formatEther(schedule[1] || schedule.released || 0),
                                releasable: ethers.formatEther(releasable || 0),
                                isRevoked: schedule[5] !== undefined ? schedule[5] : schedule.revoked
                            } : null
                        };
                    } catch (e) {
                        return emp; // Fallback to just DB data
                    }
                });

                const enrichedData = await Promise.all(liveDataPromises);

                // Sort by Creation Date (Oldest First)
                const chronologicalList = enrichedData.sort((a, b) =>
                    new Date(a.createdAt) - new Date(b.createdAt)
                );
                setEmployees(chronologicalList);
            } else {
                setEmployees([]);
            }
        } catch (e) {
            console.error("Failed to load HR list", e);
        } finally {
            setLoading(false);
        }
    };

    const handleError = (e) => {
        console.error(e);
        if (e.code === "ACTION_REJECTED" || e.code === 4001 || (e.message && e.message.includes("user rejected"))) {
            setStatus("⚠️ Transaction Cancelled");
        } else {
            setStatus("❌ Error: " + (e.reason || e.shortMessage || "Failed"));
        }
    };

    const createSchedule = async () => {
        if (!formData.beneficiary || !formData.amount || !formData.name) {
            setStatus("⚠️ Please fill in all fields.");
            return;
        }

        try {
            setLoading(true);
            setStatus("Creating Schedule...");

            const contract = new ethers.Contract(addresses.VESTING_VAULT, VaultABI.abi, signer);
            const TGE = Math.floor(Date.now() / 1000);
            const ONE_MONTH = 2592000;
            const amountWei = ethers.parseEther(formData.amount);

            let cliff = 0, duration = 0, revocable = true;

            if (formData.role === "FOUNDER") {
                cliff = ONE_MONTH * 12; duration = ONE_MONTH * 48; revocable = false;
            } else if (formData.role === "TEAM") {
                cliff = ONE_MONTH * 6; duration = ONE_MONTH * 36; revocable = true;
            } else if (formData.role === "PARTNER") {
                cliff = ONE_MONTH * 3; duration = ONE_MONTH * 24; revocable = true;
            } else if (formData.role === "SEED") {
                cliff = ONE_MONTH * 6; duration = ONE_MONTH * 24; revocable = false;
            } else if (formData.role === "PRIVATE") {
                cliff = ONE_MONTH * 3; duration = ONE_MONTH * 18; revocable = false;
            }

            const tx = await contract.createVestingSchedule(
                formData.beneficiary, amountWei, TGE, cliff, duration, revocable
            );
            await tx.wait();

            setStatus("Saving to Database...");
            await fetch(`${API_URL}/vesting/add`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    address: formData.beneficiary,
                    name: formData.name,
                    role: formData.role,
                    category: formData.role === 'PARTNER' ? formData.category : null,
                    note: formData.note,
                    amount: formData.amount,
                    txHash: tx.hash
                })
            });

            setStatus(`✅ Locked ${formData.amount} EIT for ${formData.name}.`);
            setFormData({ name: "", beneficiary: "", amount: "", role: "SEED", category: "KOL / Influencer", note: "" });
            fetchEmployees();

        } catch (e) { handleError(e); }
        finally { setLoading(false); }
    };

    const handleRevoke = async (employee) => {
        const confirm = window.confirm(`Are you sure you want to REVOKE ${employee.name}?`);
        if (!confirm) return;

        try {
            setLoading(true);
            setStatus(`Revoking ${employee.name}...`);
            const contract = new ethers.Contract(addresses.VESTING_VAULT, VaultABI.abi, signer);

            const tx = await contract.revoke(employee.address);
            await tx.wait();

            await fetch(`${API_URL}/vesting/revoke`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ address: employee.address })
            });

            setStatus(`✅ Revoked ${employee.name}.`);
            fetchEmployees();
        } catch (e) { handleError(e); }
        finally { setLoading(false); }
    };

    // --- LOGIC: PERMANENT IDs + SORTING ---
    const processList = () => {
        const listWithIds = employees.map((emp, index) => ({
            ...emp,
            permanentId: index + 1
        }));

        return [...listWithIds].sort((a, b) => {
            const aRevoked = a.onChain?.isRevoked || a.isRevoked;
            const bRevoked = b.onChain?.isRevoked || b.isRevoked;
            if (aRevoked && !bRevoked) return 1;
            if (!aRevoked && bRevoked) return -1;
            return 0;
        });
    };

    const sortedList = processList();
    const filteredList = sortedList.filter(emp => {
        const matchesRole = filterRole === 'ALL' || emp.role === filterRole;
        const term = searchTerm.toLowerCase();
        const matchesSearch = emp.name.toLowerCase().includes(term) || emp.address.toLowerCase().includes(term);
        return matchesRole && matchesSearch;
    });

    // Pagination Logic
    const totalPages = Math.ceil(filteredList.length / ITEMS_PER_PAGE);
    const paginatedList = filteredList.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

    // Reset pagination when filters change
    useEffect(() => {
        setCurrentPage(1);
    }, [filterRole, searchTerm]);

    // Dynamic Allocation Math (Total Vault max is 20.5B = 20500000000)
    const VAULT_MAX = 20500000000;
    const totalAllocatedRaw = employees.reduce((sum, emp) => {
        // Fallback to emp.amount if onChain isn't available
        return sum + Number(emp.onChain?.amount || emp.amount || 0);
    }, 0);

    // Convert to Billions for display
    const totalAllocatedB = totalAllocatedRaw / 1e9;
    const remainingB = (VAULT_MAX - totalAllocatedRaw) / 1e9;
    const percentAllocated = Math.min((totalAllocatedRaw / VAULT_MAX) * 100, 100);

    const formatBillion = (val) => val.toFixed(2).replace(/\.00$/, '') + 'B';

    const handleCopy = (address) => {
        navigator.clipboard.writeText(address);
        setCopied(address);
        setTimeout(() => setCopied(""), 2000);
    };
    return (
        <div className="space-y-8 animate-fade-in relative z-10 pb-10">

            {/* VESTING SUMMARY CARD & SECURITY CHECK */}
            <div className="glass-panel p-6 border border-white/5 flex flex-col gap-6">

                {/* VAULT COMPOSITION */}
                <div className="flex flex-col xl:flex-row justify-between xl:items-center gap-6">
                    <div className="flex flex-wrap gap-8 items-center">
                        <div className="flex flex-col gap-1">
                            <span className="text-gray-400 text-sm font-bold uppercase tracking-wider">Vesting Vault</span>
                            <span className="text-3xl font-display font-bold text-white mb-1">17.5B <span className="text-xl text-accent-blue font-normal">EIT</span></span>
                            {/* Invisible spacer to match height of the Seed/Private subtext */}
                            <div className="h-4 sm:h-5"></div>
                        </div>
                        <div className="text-gray-600 text-4xl font-light hidden sm:block">+</div>
                        <div className="flex flex-col gap-1">
                            <div className="flex justify-between items-baseline">
                                <span className="text-gray-400 text-sm font-bold uppercase tracking-wider">Received from ICO</span>
                            </div>
                            <span className="text-3xl font-display font-bold text-white mb-1">3B <span className="text-xl text-accent-blue font-normal">EIT</span></span>
                            <div className="flex gap-4 text-xs font-mono text-gray-500">
                                <div><span className="text-white font-bold">1.5B</span> For Seed Sale</div>
                                <div><span className="text-white font-bold">1.5B</span> For Private Sale</div>
                            </div>
                        </div>
                        <div className="text-gray-600 text-4xl font-light hidden sm:block">=</div>
                        <div className="flex flex-col gap-1">
                            <span className="text-accent-blue text-sm font-bold uppercase tracking-wider">Total Vault</span>
                            <span className="text-3xl font-display font-bold text-white mb-1">20.5B <span className="text-xl text-accent-blue font-normal">EIT</span></span>
                            {/* Invisible spacer to match height of the Seed/Private subtext */}
                            <div className="h-4 sm:h-5"></div>
                        </div>
                    </div>

                    {/* LIMITS SUB-TEXT */}
                    <div className="flex flex-col gap-2 w-full xl:w-auto bg-black/20 p-4 rounded-xl border border-white/5 text-sm text-gray-500 font-mono">
                        <div className="flex justify-between gap-4"><span className="text-gray-300">Team Limit:</span> <span>5B</span></div>
                        <div className="flex justify-between gap-4"><span className="text-gray-300">Founder Limit:</span> <span>7.5B</span></div>
                        <div className="flex justify-between gap-4"><span className="text-gray-300">Partner Limit:</span> <span>5B</span></div>
                    </div>
                </div>

                {/* SECURITY CHECK PROGRESS BAR */}
                <div className="bg-black/40 rounded-xl p-5 border border-white/5 relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-1 h-full bg-green-500/80"></div>
                    <div className="flex flex-col sm:flex-row justify-between sm:items-center mb-3 gap-2">
                        <span className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                            <ShieldCheck size={18} className="text-green-500" /> Security Check: Allocation Status
                        </span>
                        <span className="text-xs text-gray-400 font-mono tracking-widest border border-white/10 px-2 py-1 rounded bg-black/50">VAULT MAX: 20.5B</span>
                    </div>

                    {/* Visual Progress Bar */}
                    <div className="w-full bg-black/60 rounded-full h-2 mb-3 border border-white/5 overflow-hidden">
                        <div className="bg-gradient-to-r from-accent-blue to-green-500 h-2 rounded-full transition-all duration-1000" style={{ width: `${percentAllocated}%` }}></div>
                    </div>

                    {/* Metrics */}
                    <div className="flex justify-between items-center text-sm font-mono">
                        <div>
                            <span className="text-gray-400">Allocated: </span>
                            <span className="text-white font-bold text-base">{formatBillion(totalAllocatedB)} EIT</span>
                        </div>
                        <div className="text-right">
                            <span className="text-gray-400">Remaining: </span>
                            <span className={`font-bold text-base ${remainingB < 0 ? 'text-red-500' : 'text-green-400'}`}>{formatBillion(remainingB)} EIT</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* CREATE FORM */}
            <div className="glass-panel p-8 border border-white/5">
                <div className="flex items-center gap-3 mb-6 border-b border-white/10 pb-4">
                    <div className="bg-accent-purple/20 p-2 rounded-lg text-accent-purple border border-accent-purple/30"><UserPlus size={24} /></div>
                    <div>
                        <h3 className="font-bold font-display text-xl text-white">Create Vesting Schedule</h3>
                        <p className="text-xs text-gray-400">Allocate and time-lock tokens for core contributors.</p>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                    <div>
                        <label className="block text-sm font-bold text-gray-400 mb-2">Identifier / Name</label>
                        <input className="glass-input w-full px-4 py-3 rounded-xl" placeholder="e.g. Acme Ventures / Alice" value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} />
                    </div>
                    <div>
                        <label className="block text-sm font-bold text-gray-400 mb-2">Beneficiary Address</label>
                        <input className="glass-input w-full px-4 py-3 rounded-xl font-mono text-sm" placeholder="0x..." value={formData.beneficiary} onChange={(e) => setFormData({ ...formData, beneficiary: e.target.value })} />
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                    <div>
                        <label className="block text-sm font-bold text-gray-400 mb-2">Amount (EIT)</label>
                        <input className="glass-input w-full px-4 py-3 rounded-xl" type="number" placeholder="1000000" value={formData.amount} onChange={(e) => setFormData({ ...formData, amount: e.target.value })} />
                    </div>
                    <div>
                        <label className="block text-sm font-bold text-gray-400 mb-2">Role / Preset</label>
                        <select className="glass-input w-full appearance-none px-4 py-3 rounded-xl" value={formData.role} onChange={(e) => setFormData({ ...formData, role: e.target.value })}>
                            <option value="SEED" className="bg-card">Seed Investor (6 Months Cliff, 24 Months Vest, Irrevocable)</option>
                            <option value="PRIVATE" className="bg-card">Private Investor (3 Months Cliff, 18 Months Vest, Irrevocable)</option>
                            <option value="TEAM" className="bg-card">Team Member (6 Months Cliff, 36 Months Vest, Revocable)</option>
                            <option value="PARTNER" className="bg-card">Partner (3 Months Cliff, 24 Months Vest, Revocable)</option>
                            <option value="FOUNDER" className="bg-card">Founder (12 Months Cliff, 48 Months Vest, Irrevocable)</option>
                        </select>
                    </div>
                </div>

                {formData.role === 'PARTNER' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6 animate-slide-down">
                        <div>
                            <label className="block text-sm font-bold text-gray-400 mb-2">Partner Category</label>
                            <select
                                className="glass-input w-full appearance-none px-4 py-3 rounded-xl"
                                value={formData.category}
                                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                            >
                                <option value="KOL / Influencer">KOL / Influencer</option>
                                <option value="Marketing Agency">Marketing Agency</option>
                                <option value="Exchange Partner">Exchange Partner</option>
                                <option value="Strategic Partner">Strategic Partner</option>
                                <option value="Liquidity Provider">Liquidity Provider</option>
                                <option value="Advisory Partner">Advisory Partner</option>
                                <option value="Community Partner">Community Partner</option>
                                <option value="Launch Partner">Launch Partner</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-sm font-bold text-gray-400 mb-2">
                                Note
                                <span className="ml-2 text-[10px] text-gray-500 font-normal">
                                    Hint: {
                                        formData.category === "KOL / Influencer" ? "YouTube, Twitter, Telegram, etc." :
                                            formData.category === "Marketing Agency" ? "PR, Growth, Community mgt, etc." :
                                                formData.category === "Exchange Partner" ? "CEX, Liquidity, Market making, etc." :
                                                    formData.category === "Strategic Partner" ? "Insurance, Authority, Gov integrations, etc." :
                                                        formData.category === "Liquidity Provider" ? "DEX, Market makers, etc." :
                                                            formData.category === "Advisory Partner" ? "Legal, Insurance expert, Blockchain, etc." :
                                                                formData.category === "Community Partner" ? "Moderators, Regional ambassadors, etc." :
                                                                    formData.category === "Launch Partner" ? "Launchpad, Collaboration, etc." : ""
                                    }
                                </span>
                            </label>
                            <input
                                className="glass-input w-full px-4 py-3 rounded-xl"
                                placeholder="Enter specific details..."
                                value={formData.note}
                                onChange={(e) => setFormData({ ...formData, note: e.target.value })}
                            />
                        </div>
                    </div>
                )}

                {formData.role !== 'PARTNER' && (
                    <div className="mb-6">
                        <label className="block text-sm font-bold text-gray-400 mb-2">Note (Optional)</label>
                        <input
                            className="glass-input w-full px-4 py-3 rounded-xl"
                            placeholder="Add a remark for this allocation..."
                            value={formData.note}
                            onChange={(e) => setFormData({ ...formData, note: e.target.value })}
                        />
                    </div>
                )}

                <button onClick={createSchedule} disabled={loading} className="w-full bg-accent-purple/20 text-accent-purple border border-accent-purple/50 py-3 rounded-lg font-bold hover:bg-accent-purple hover:text-white transition shadow-lg shadow-accent-purple/20">
                    {loading ? "Processing..." : "Lock Tokens on Blockchain"}
                </button>
            </div >

            {/* ALLOCATIONS TABLE */}
            <div className="glass-panel p-8 border border-white/5">
                <div className="flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-4 mb-6 relative z-10 w-full">
                    {/* LEFT TITLE */}
                    <div className="flex items-center gap-2 whitespace-nowrap flex-shrink-0">
                        <Clock size={22} className="text-accent-blue" />
                        <h3 className="font-bold font-display text-xl text-white">Investor & Team Allocations</h3>
                    </div>

                    {/* RIGHT: SEARCH + FILTERS (NEVER WRAP) */}
                    <div className="flex items-center gap-3 overflow-x-auto pb-1 w-full 2xl:w-auto 2xl:justify-end" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}>

                        {/* SEARCH INPUT */}
                        <div className="relative w-48 md:w-56 flex-shrink-0">
                            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                            <input
                                type="text"
                                placeholder="Search address or name..."
                                className="bg-black/40 border border-white/10 text-white text-sm rounded-full pl-9 pr-9 py-1.5 focus:outline-none focus:border-accent-blue/50 w-full transition-colors"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                            />
                            {searchTerm && (
                                <button
                                    onClick={() => setSearchTerm('')}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white transition-colors cursor-pointer"
                                    title="Clear search"
                                >
                                    <X size={14} />
                                </button>
                            )}
                        </div>

                        {/* FILTER PILLS & PAGINATION */}
                        <div className="flex items-center gap-4 flex-nowrap flex-shrink-0">

                            {/* PAGINATION CONTROLS */}
                            {totalPages > 1 && (
                                <div className="flex items-center gap-1 bg-black/40 border border-white/10 rounded-full px-2 py-1 mr-2">
                                    <button
                                        onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                        disabled={currentPage === 1}
                                        className="text-gray-400 hover:text-white disabled:opacity-30 disabled:hover:text-gray-400 px-2 flex items-center justify-center font-bold"
                                    >
                                        &lt;
                                    </button>
                                    <div className="flex items-center">
                                        {[...Array(totalPages)].map((_, i) => (
                                            <button
                                                key={i}
                                                onClick={() => setCurrentPage(i + 1)}
                                                className={`w-6 h-6 rounded-full text-xs font-bold transition-all flex items-center justify-center ${currentPage === i + 1 ? 'bg-accent-blue text-white' : 'text-gray-500 hover:text-white hover:bg-white/10'}`}
                                            >
                                                {i + 1}
                                            </button>
                                        ))}
                                    </div>
                                    <button
                                        onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                                        disabled={currentPage === totalPages}
                                        className="text-gray-400 hover:text-white disabled:opacity-30 disabled:hover:text-gray-400 px-2 flex items-center justify-center font-bold"
                                    >
                                        &gt;
                                    </button>
                                </div>
                            )}

                            {['ALL', 'FOUNDER', 'TEAM', 'PARTNER', 'SEED', 'PRIVATE'].map(cat => (
                                <button
                                    key={cat}
                                    onClick={() => setFilterRole(cat)}
                                    className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all border whitespace-nowrap ${filterRole === cat ? 'bg-accent-blue border-accent-blue text-white shadow-[0_0_10px_rgba(8,144,254,0.4)]' : 'bg-black/40 border-white/10 text-gray-400 hover:bg-white/10 hover:text-white'}`}
                                >
                                    {cat === 'ALL' ? 'All' : cat === 'FOUNDER' ? 'Founders' : cat === 'TEAM' ? 'Team' : cat === 'PARTNER' ? 'Partners' : cat === 'SEED' ? 'Seed Investors' : 'Private Investors'}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="overflow-x-auto relative pb-6">
                    <table className="w-full text-sm text-left border-separate" style={{ borderSpacing: "0 10px" }}>
                        <thead className="text-gray-400 font-bold">
                            <tr>
                                <th className="px-6 py-2">Wallet</th>
                                <th className="px-4 py-2">Role</th>
                                <th className="px-4 py-2">Allocation</th>
                                <th className="px-4 py-2">Timeline</th>
                                <th className="px-4 py-2">Claimable</th>
                                <th className="px-4 py-2">Note</th>
                                <th className="px-6 py-2 text-right"></th>
                            </tr>
                        </thead>
                        <tbody>
                            {paginatedList.map((emp) => {
                                const isRevoked = emp.onChain?.isRevoked || emp.isRevoked;
                                const details = getRoleDetails(emp.role);
                                const isCopied = copied === emp.address;

                                // Calculate actual target dates based on Start Date
                                const startDate = emp.createdAt ? new Date(emp.createdAt) : new Date(); // Fallback to now if TGE unknown

                                const addMonths = (date, monthsStr) => {
                                    if (monthsStr === '-') return '-';
                                    const m = parseInt(monthsStr);
                                    if (isNaN(m)) return monthsStr;
                                    const d = new Date(date);
                                    d.setMonth(d.getMonth() + m);
                                    return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
                                };

                                return (
                                    <tr key={emp.address} className={`transition-all ${isRevoked ? "bg-[#111] opacity-50 grayscale" : "bg-[#1A1A1A] hover:bg-[#252525] hover:shadow-lg"} group`}>

                                        {/* WALLET */}
                                        <td className="px-6 py-4 rounded-l-2xl font-mono text-gray-300">
                                            <div className="font-sans font-bold text-white mb-0.5">{emp.name}</div>
                                            <div className="text-xs text-gray-500 flex items-center gap-2">
                                                {emp.address.substring(0, 6)}...{emp.address.slice(-4)}
                                            </div>
                                        </td>

                                        {/* ROLE */}
                                        <td className="px-4 py-4">
                                            <span className="text-gray-300 font-medium">
                                                {details.name}
                                                {isRevoked && <span className="ml-2 text-[10px] text-red-500 uppercase font-bold border border-red-500/30 px-1.5 py-0.5 rounded">Revoked</span>}
                                            </span>
                                        </td>

                                        {/* ALLOCATION */}
                                        <td className="px-4 py-4 text-gray-300">
                                            {Number(emp.onChain?.amount || emp.amount).toLocaleString()}
                                        </td>

                                        {/* TIMELINE (Start + Cliff + Vesting) */}
                                        <td className="px-4 py-4">
                                            <div className="text-gray-300 font-bold mb-1">
                                                Start: <span className="font-medium text-white">{startDate.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}</span>
                                            </div>
                                            <div className="text-[11px] text-gray-500 font-mono">
                                                <div>Cliff End: {addMonths(startDate, details.cliff)} <span className="text-gray-600/50">({details.cliff})</span></div>
                                                <div>Full Vest: {addMonths(startDate, details.vest)} <span className="text-gray-600/50">({details.vest})</span></div>
                                            </div>
                                        </td>

                                        {/* CLAIMABLE */}
                                        <td className="px-4 py-4 font-bold text-gray-300">
                                            {emp.onChain && Number(emp.onChain.releasable) > 0 ? (
                                                <span className="text-accent-gold">{Number(emp.onChain.releasable).toLocaleString()}</span>
                                            ) : (
                                                emp.onChain ? "0" : "..."
                                            )}
                                        </td>

                                        {/* NOTE */}
                                        <td className="px-4 py-4">
                                            {emp.category && (
                                                <div className="text-[10px] font-bold text-accent-blue uppercase mb-1">{emp.category}</div>
                                            )}
                                            <div className="text-xs text-gray-400 italic max-w-[150px] truncate" title={emp.note}>
                                                {emp.note || "—"}
                                            </div>
                                        </td>

                                        {/* ACTIONS */}
                                        <td className="px-6 py-4 rounded-r-2xl text-right">
                                            <div className="flex items-center justify-end gap-3 opacity-0 group-hover:opacity-100 transition-opacity">
                                                {details.revocable && !isRevoked && (
                                                    <button onClick={() => handleRevoke(emp)} className="text-[10px] font-bold text-red-400 hover:text-red-300 transition-colors bg-red-500/10 px-2 py-1 rounded border border-red-500/20">
                                                        REVOKE
                                                    </button>
                                                )}
                                                <button onClick={() => handleCopy(emp.address)} className={`transition-colors flex items-center justify-center w-8 h-8 rounded-full ${isCopied ? 'bg-green-500/20 text-green-400' : 'bg-white/5 text-gray-400 hover:text-white hover:bg-white/10'}`} title="Copy Address">
                                                    {isCopied ? <Check size={14} /> : <Copy size={14} />}
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                )
                            })}

                            {filteredList.length === 0 && (
                                <tr>
                                    <td colSpan="7" className="text-center text-gray-500 py-12 bg-black/20 rounded-2xl">
                                        No allocations match the selected criteria.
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

export default VestingPanel;