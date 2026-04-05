import React, { useState, useEffect } from 'react';
import { ethers } from 'ethers';
import { UserPlus, Clock, Copy, Check, Search, X, ShieldCheck } from 'lucide-react';
import ConfirmModal from './ConfirmModal';
import VaultABI from '../EITVestingVault.json';
import CrowdsaleABI from '../EITCrowdsale.json';
import addresses from '../frontend-config.json';
import { logAdminActivity, API_URL } from '../utils/logger';

const getRoleDetails = (role) => {
    switch (role) {
        case 'SEED': return { name: 'Seed Investor', cliff: '6 Months', vest: '24 Months', revocable: false };
        case 'PRIVATE': return { name: 'Private Investor', cliff: '3 Months', vest: '18 Months', revocable: false };
        case 'TEAM': return { name: 'Team Member', cliff: '6 Months', vest: '36 Months', revocable: true };
        case 'PARTNER': return { name: 'Partner', cliff: '3 Months', vest: '24 Months', revocable: true };
        case 'FOUNDER': return { name: 'Founder', cliff: '12 Months', vest: '48 Months', revocable: false };
        case 'ADVISOR': return { name: 'Advisor / Strategic Advisor', cliff: '12 Months', vest: '48 Months', revocable: true };
        default: return { name: role, cliff: '-', vest: '-', revocable: false };
    }
};

const VestingPanel = ({ signer, contractAddresses, setStatus, isProcessing, setIsProcessing, adminKey, showNotification }) => {
    const [filterRole, setFilterRole] = useState('ALL');
    const [searchTerm, setSearchTerm] = useState('');
    const [copied, setCopied] = useState("");

    const isEncrypted = (val) => {
        if (!val || typeof val !== 'string') return false;
        return val.startsWith('{"iv":') && val.includes('"content":');
    };

    const formatName = (name) => {
        if (isEncrypted(name)) return <span className="text-gray-500 italic">[Encrypted]</span>;
        return name;
    };

    const [formData, setFormData] = useState({
        name: "",
        beneficiary: "",
        amount: "",
        role: "SEED",
        category: "KOL / Influencer",
        crypto: "ETH",
        note: ""
    });

    const [showPublic, setShowPublic] = useState(false);
    const [employees, setEmployees] = useState([]);
    const [currentPage, setCurrentPage] = useState(1);
    const [pendingRevoke, setPendingRevoke] = useState(null);
    const ITEMS_PER_PAGE = 20;

    useEffect(() => {
        if (signer) {
            fetchEmployees();
        }
    }, [signer, showPublic]);

    const fetchEmployees = async () => {
        try {
            setIsProcessing(true);
            const endpoint = showPublic ? `${API_URL}/vesting/list?type=PUBLIC` : `${API_URL}/vesting/list`;
            const headers = adminKey ? { 'x-admin-key': adminKey } : {};
            const res = await fetch(endpoint, { headers });
            const dbData = await res.json();

            if (Array.isArray(dbData)) {
                const provider = signer.provider || new ethers.BrowserProvider(window.ethereum);
                const vaultAddr = contractAddresses?.VESTING_VAULT && typeof contractAddresses.VESTING_VAULT === 'string' && contractAddresses.VESTING_VAULT.startsWith('0x') ? contractAddresses.VESTING_VAULT : ethers.ZeroAddress;
                const contract = new ethers.Contract(vaultAddr, VaultABI.abi, provider);

                // Fetch live contract data for each DB employee
                const liveDataPromises = dbData.map(async (emp) => {
                    try {
                        const schedule = await contract.vestingSchedules(emp.address);
                        
                        // mapping returns a struct/array: [isRevocable, isRevoked, totalAmount, amountClaimed, startTime, cliffDuration, vestingDuration]
                        if (schedule && schedule.totalAmount > 0n) {
                            const now = BigInt(Math.floor(Date.now() / 1000));
                            let vested = 0n;

                            if (schedule.isRevoked) {
                                vested = schedule.totalAmount; // Or whatever was vested at the time of revoke
                            } else if (now < schedule.startTime + schedule.cliffDuration) {
                                vested = 0n;
                            } else if (now >= schedule.startTime + schedule.vestingDuration) {
                                vested = schedule.totalAmount;
                            } else {
                                vested = (schedule.totalAmount * (now - schedule.startTime)) / schedule.vestingDuration;
                            }

                            const releasable = vested - schedule.amountClaimed;

                            return {
                                ...emp,
                                onChain: {
                                    amount: ethers.formatEther(schedule.totalAmount),
                                    released: ethers.formatEther(schedule.amountClaimed),
                                    releasable: ethers.formatEther(releasable > 0n ? releasable : 0n),
                                    isRevoked: schedule.isRevoked,
                                    startTime: Number(schedule.startTime),
                                    cliffDuration: Number(schedule.cliffDuration),
                                    vestingDuration: Number(schedule.vestingDuration)
                                }
                            };
                        }
                        return emp;
                    } catch (e) {
                        console.error(`Error fetching on-chain data for ${emp.address}:`, e);
                        return emp; // Fallback to just DB data
                    }
                });

                const enrichedData = await Promise.all(liveDataPromises);
                const scopedData = showPublic
                    ? enrichedData
                    : enrichedData.filter((emp) => {
                        const role = String(emp.role || '').toUpperCase();
                        return role !== 'PUBLIC_KYC' && role !== 'PUBLIC_OPEN' && !role.startsWith('PUBLIC_');
                    });

                // Sort by Creation Date (Oldest First)
                const chronologicalList = scopedData.sort((a, b) =>
                    new Date(a.createdAt) - new Date(b.createdAt)
                );
                setEmployees(chronologicalList);
            } else {
                setEmployees([]);
            }
        } catch (e) {
            console.error("Failed to load HR list", e);
        } finally {
            setIsProcessing(false);
        }
    };

    const handleError = (e) => {
        console.error("VestingPanel Error:", e);
        if (e.code === "ACTION_REJECTED" || e.code === 4001 || (e.message && e.message.includes("user rejected"))) {
            setStatus("⚠️ Transaction Cancelled");
        } else {
            const reason = e.reason || e.shortMessage || (e.error && e.error.message) || e.message || "Failed";
            setStatus(`❌ Error: ${reason}`);
        }
    };

    const createSchedule = async () => {
        // Validation Checks
        if (!formData.name.trim()) {
            if (showNotification) showNotification("⚠️ Please enter an Identifier / Name for this allocation.", "warning");
            else setStatus("⚠️ Name is required.");
            return;
        }

        if (!formData.beneficiary || !ethers.isAddress(formData.beneficiary)) {
            if (showNotification) showNotification("❌ Invalid Beneficiary Address. Please enter a valid Ethereum address.", "danger");
            else setStatus("❌ Invalid Wallet Address.");
            return;
        }

        // Sanitize Amount (Remove commas)
        const rawAmount = formData.amount.toString().replace(/,/g, '');
        if (!rawAmount || isNaN(rawAmount) || parseFloat(rawAmount) <= 0) {
            if (showNotification) showNotification("❌ Invalid Amount. Please enter a positive numeric value (e.g. 7500000000).", "danger");
            else setStatus("❌ Invalid Amount.");
            return;
        }

        const sanitizedAmount = rawAmount.trim();

        // Check for duplicate address in existing employees list
        const normalizedBeneficiary = formData.beneficiary.trim().toLowerCase();
        const existingEntry = employees.find(
            (emp) => emp.address.toLowerCase() === normalizedBeneficiary
        );
        if (existingEntry) {
            setIsProcessing(true);
            setStatus(`❌ Error: This address is already locked under "${existingEntry.name}" (${existingEntry.role}). Duplicate vesting schedules are not allowed.`);
            setTimeout(() => setIsProcessing(false), 100);
            return;
        }

        try {
            setIsProcessing(true);
            setStatus("Creating Schedule...");

            const vaultAddr = addresses?.VESTING_VAULT && typeof addresses.VESTING_VAULT === 'string' && addresses.VESTING_VAULT.startsWith('0x') ? addresses.VESTING_VAULT : ethers.ZeroAddress;
            const contract = new ethers.Contract(vaultAddr, VaultABI.abi, signer);
            const TGE = Math.floor(Date.now() / 1000);
            const ONE_MONTH = 2629743; // Average month length (30.43685 days) for much more accurate calendar alignment
            const amountWei = ethers.parseEther(sanitizedAmount);

            let cliff = 0, duration = 0, revocable = true;

            const role = formData.role.toUpperCase();
            if (role === "FOUNDER") {
                cliff = ONE_MONTH * 12; duration = ONE_MONTH * 48; revocable = false;
            } else if (role === "TEAM") {
                cliff = ONE_MONTH * 6; duration = ONE_MONTH * 36; revocable = true;
            } else if (role === "PARTNER") {
                cliff = ONE_MONTH * 3; duration = ONE_MONTH * 24; revocable = true;
            } else if (role === "SEED") {
                cliff = ONE_MONTH * 6; duration = ONE_MONTH * 24; revocable = false;
            } else if (role === "PRIVATE") {
                cliff = ONE_MONTH * 3; duration = ONE_MONTH * 18; revocable = false;
            } else if (role === "ADVISOR") {
                cliff = ONE_MONTH * 12; duration = ONE_MONTH * 48; revocable = true;
            }

            const tx = await contract.createVestingSchedule(
                formData.beneficiary, amountWei, TGE, cliff, duration, revocable
            );
            await tx.wait();

            // --- NEW: AUTOMATIC WHITELISTING FOR INVESTORS ---
            if (formData.role === "SEED" || formData.role === "PRIVATE") {
                try {
                    setStatus("Whitelisting Investor...");
                    const crdAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
                    const crowdsaleContract = new ethers.Contract(crdAddr, CrowdsaleABI.abi, signer);
                    const whitelistTx = await crowdsaleContract.addToWhitelist([formData.beneficiary]);
                    await whitelistTx.wait();
                    console.log(`✅ Whitelisted: ${formData.beneficiary}`);
                } catch (whitelistError) {
                    console.error("Whitelist Auto-Add Failed:", whitelistError);
                    // We don't block the vesting creation if whitelist fails, but we log it
                }
            }

            setStatus("Saving to Database...");
            const res = await fetch(`${API_URL}/vesting/add`, {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-admin-key': adminKey
                },
                body: JSON.stringify({
                    address: formData.beneficiary,
                    name: formData.name,
                    role: formData.role,
                    category: formData.role === 'PARTNER' ? formData.category : null,
                    note: formData.note,
                    crypto: (formData.role === 'SEED' || formData.role === 'PRIVATE') ? formData.crypto : null,
                    amount: sanitizedAmount,
                    txHash: tx.hash
                })
            });

            if (!res.ok) {
                const errorData = await res.json().catch(() => ({ error: "Unknown server error" }));
                throw new Error(errorData.error || "Failed to persist registration to database.");
            }

            await logAdminActivity(
                await signer.getAddress(), 
                "CREATE_VESTING", 
                `Locked ${sanitizedAmount} EIT for ${formData.name} (${formData.beneficiary}) - Role: ${formData.role}`,
                "INFO",
                null, null,
                tx.hash,
                adminKey
            );

            if (showNotification) showNotification(`✅ Successfully Locked ${Number(sanitizedAmount).toLocaleString()} EIT for ${formData.name}.`, "success");
            setStatus(`✅ Locked ${sanitizedAmount} EIT for ${formData.name}.`);
            setFormData({ name: "", beneficiary: "", amount: "", role: "SEED", category: "KOL / Influencer", crypto: "ETH", note: "" });
            fetchEmployees();

        } catch (e) { handleError(e); }
        finally { setIsProcessing(false); }
    };

    const requestRevoke = (employee) => {
        setPendingRevoke(employee);
    };

    const handleRevoke = async (employee) => {

        try {
            setIsProcessing(true);
            console.log("Revoking employee:", employee);
            setStatus(`Revoking ${employee.name}...`);
            const vaultAddr = contractAddresses?.VESTING_VAULT && typeof contractAddresses.VESTING_VAULT === 'string' && contractAddresses.VESTING_VAULT.startsWith('0x') ? contractAddresses.VESTING_VAULT : ethers.ZeroAddress;
            const contract = new ethers.Contract(vaultAddr, VaultABI.abi, signer);

            console.log(`Sending revoke for ${employee.address} to contract ${contractAddresses.VESTING_VAULT}`);
            const tx = await contract.revoke(employee.address);
            console.log("Transaction sent:", tx.hash);
            await tx.wait();
            console.log("Transaction confirmed:", tx.hash);

            await fetch(`${API_URL}/vesting/revoke`, {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-admin-key': adminKey
                },
                body: JSON.stringify({ address: employee.address })
            });

            await logAdminActivity(
                await signer.getAddress(), 
                "REVOKE_VESTING", 
                `Revoked vesting schedule for ${employee.name} (${employee.address})`,
                "WARNING",
                null, null,
                tx.hash,
                adminKey
            );

            setStatus(`✅ Revoked ${employee.name}.`);
            fetchEmployees();
        } catch (e) { handleError(e); }
        finally { setIsProcessing(false); }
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

            {/* TAB SELECTOR: HR vs PUBLIC SALES */}
            <div className="flex gap-4 mb-6">
                <button 
                    onClick={() => setShowPublic(false)}
                    className={`flex-1 py-4 px-6 rounded-2xl font-bold uppercase tracking-widest transition-all duration-500 border flex items-center justify-center gap-3 ${!showPublic ? 'bg-accent-blue text-black border-accent-blue shadow-[0_0_25px_rgba(8,144,254,0.4)] scale-[1.02]' : 'bg-accent-blue/5 text-gray-300 border-accent-blue/50 hover:border-accent-blue/80 hover:bg-accent-blue/10'}`}
                >
                    <UserPlus size={20} />
                    HR / Manual Matrix
                </button>
                <button 
                    onClick={() => setShowPublic(true)}
                    className={`flex-1 py-4 px-6 rounded-2xl font-bold uppercase tracking-widest transition-all duration-500 border flex items-center justify-center gap-3 ${showPublic ? 'bg-accent-pink text-white border-accent-pink shadow-[0_0_25px_rgba(255,66,103,0.4)] scale-[1.02]' : 'bg-accent-pink/5 text-gray-300 border-accent-pink/50 hover:border-accent-pink/80 hover:bg-accent-pink/10'}`}
                >
                    <ShieldCheck size={20} />
                    Public ICO Sales Log
                </button>
            </div>

            {/* VESTING SUMMARY CARD & SECURITY CHECK (Hide for Public Sales) */}
            {!showPublic && (
                <div className="glass-panel p-6 border border-white/5 flex flex-col gap-6">
                    {/* ... (keep existing content inside) */}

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
            )}

            {/* CREATE FORM */}
            {!showPublic && (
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
                        <input 
                            className="glass-input w-full px-4 py-3 rounded-xl" 
                            type="text" 
                            placeholder="e.g. 7,500,000,000" 
                            value={formData.amount} 
                            onChange={(e) => setFormData({ ...formData, amount: e.target.value })} 
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-bold text-gray-400 mb-2">Role / Preset</label>
                        <select className="glass-input w-full appearance-none px-4 py-3 rounded-xl" value={formData.role} onChange={(e) => setFormData({ ...formData, role: e.target.value })}>
                            <option value="SEED" className="bg-card">Seed Investor (6 Months Cliff, 24 Months Vest, Irrevocable)</option>
                            <option value="PRIVATE" className="bg-card">Private Investor (3 Months Cliff, 18 Months Vest, Irrevocable)</option>
                            <option value="TEAM" className="bg-card">Team Member (6 Months Cliff, 36 Months Vest, Revocable)</option>
                            <option value="ADVISOR" className="bg-card">Advisor / Strategic Advisor (12 Months Cliff, 48 Months Vest, Revocable)</option>
                            <option value="PARTNER" className="bg-card">Partner (3 Months Cliff, 24 Months Vest, Revocable)</option>
                            <option value="FOUNDER" className="bg-card">Founder (12 Months Cliff, 48 Months Vest, Irrevocable)</option>
                        </select>
                        <div className="mt-2 p-3 bg-black/40 rounded-xl border border-white/5 space-y-1 animate-slide-down">
                            <div className="flex justify-between text-[10px] font-bold uppercase tracking-widest text-gray-500">
                                <span>Parameters:</span>
                                <span className={getRoleDetails(formData.role).revocable ? "text-accent-blue" : "text-green-400"}>
                                    {getRoleDetails(formData.role).revocable ? "Revocable" : "Immutable"}
                                </span>
                            </div>
                            <div className="flex justify-between text-[11px] font-mono">
                                <span className="text-gray-400">Cliff Duration:</span>
                                <span className="text-white font-bold">{getRoleDetails(formData.role).cliff}</span>
                            </div>
                            <div className="flex justify-between text-[11px] font-mono">
                                <span className="text-gray-400">Total Vesting:</span>
                                <span className="text-white font-bold">{getRoleDetails(formData.role).vest}</span>
                            </div>
                        </div>
                    </div>
                </div>

                {(formData.role === 'SEED' || formData.role === 'PRIVATE') && (
                    <div className="mb-6 animate-slide-down">
                        <label className="block text-sm font-bold text-gray-400 mb-2">CRYPTO (Payment Method)</label>
                        <select
                            className="glass-input w-full appearance-none px-4 py-3 rounded-xl"
                            value={formData.crypto}
                            onChange={(e) => setFormData({ ...formData, crypto: e.target.value })}
                        >
                            <option value="ETH">ETH</option>
                            <option value="USDT">USDT</option>
                            <option value="USDC">USDC</option>
                        </select>
                    </div>
                )}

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

                <button onClick={createSchedule} disabled= {isProcessing} className="w-full bg-accent-purple/20 text-accent-purple border border-accent-purple/50 py-3 rounded-lg font-bold hover:bg-accent-purple hover:text-black transition shadow-lg shadow-accent-purple/20">
                        {isProcessing ? "Processing..." : "Lock Tokens on Blockchain"}
                </button>
            </div>
            )}

            {/* ALLOCATIONS TABLE */}
            <div className="glass-panel p-8 border border-white/5">
                <div className="flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-4 mb-6 relative z-10 w-full">
                    {/* LEFT TITLE */}
                    <div className="flex items-center gap-2 whitespace-nowrap flex-shrink-0">
                        {showPublic ? <ShieldCheck size={22} className="text-accent-pink" /> : <Clock size={22} className="text-accent-blue" />}
                        <h3 className="font-bold font-display text-xl text-white">
                            {showPublic ? "Public ICO Sales Log" : "Investor & Team Allocations"}
                        </h3>
                    </div>

                    {/* RIGHT: SEARCH + FILTERS (NEVER WRAP) */}
                    <div className="flex items-center gap-3 overflow-x-auto pb-1 w-full 2xl:w-auto 2xl:justify-end flex-nowrap" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}>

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
                        <div className="flex items-center gap-4 flex-wrap flex-shrink-0">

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
                                                className={`w-6 h-6 rounded-full text-xs font-bold transition-all flex items-center justify-center ${currentPage === i + 1 ? 'bg-accent-blue text-black' : 'text-gray-500 hover:text-white hover:bg-white/10'}`}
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

                            {['ALL', 'FOUNDER', 'TEAM', 'ADVISOR', 'PARTNER', 'SEED', 'PRIVATE'].map(cat => (
                                <button
                                    key={cat}
                                    onClick={() => setFilterRole(cat)}
                                    className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all border whitespace-nowrap ${filterRole === cat ? 'bg-accent-blue border-accent-blue text-black shadow-[0_0_10px_rgba(8,144,254,0.4)]' : 'bg-black/40 border-white/10 text-gray-400 hover:bg-white/10 hover:text-white'}`}
                                >
                                    {cat === 'ALL' ? 'All' : cat === 'FOUNDER' ? 'Founders' : cat === 'TEAM' ? 'Team' : cat === 'ADVISOR' ? 'Advisors' : cat === 'PARTNER' ? 'Partners' : cat === 'SEED' ? 'Seed Investors' : 'Private Investors'}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="overflow-x-auto relative pb-6 -mx-4 md:mx-0">
                    <table className="w-full text-sm text-left border-separate min-w-[1000px]" style={{ borderSpacing: "0 10px" }}>
                        <thead className="text-gray-400 font-bold">
                            <tr>
                                <th className="px-6 py-2">#</th>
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
                                    <tr key={emp.address} className={`transition-all ${isRevoked ? "bg-[#111] opacity-60 grayscale border-l-4 border-red-500/50" : "bg-[#1A1A1A] hover:bg-[#252525] hover:shadow-lg"} group`}>

                                        {/* SEQUENCE NUMBER */}
                                        <td className="px-6 py-4 rounded-l-2xl font-mono text-gray-500 font-bold">
                                            {emp.permanentId}
                                        </td>

                                        {/* WALLET */}
                                        <td className="px-6 py-4 font-mono text-gray-300">
                                            <div className="font-sans font-bold text-white mb-0.5">{formatName(emp.name)}</div>
                                            <div className="text-xs text-gray-500 flex items-center gap-2">
                                                {emp.address.substring(0, 6)}...{emp.address.slice(-4)}
                                            </div>
                                        </td>

                                        {/* ROLE */}
                                        <td className="px-4 py-4">
                                            <span className="text-gray-300 font-medium whitespace-nowrap">
                                                {details.name}
                                                {isRevoked && (
                                                    <div className="mt-1 flex flex-col gap-0.5">
                                                        <span className="text-[10px] text-red-500 uppercase font-black tracking-tighter bg-red-500/10 border border-red-500/20 px-1.5 py-0.5 rounded w-fit">Revoked</span>
                                                        {emp.revokedAt && (
                                                            <span className="text-[9px] text-gray-500 font-mono italic">
                                                                {new Date(emp.revokedAt).toLocaleDateString()}
                                                            </span>
                                                        )}
                                                    </div>
                                                )}
                                            </span>
                                        </td>

                                        {/* ALLOCATION */}
                                        <td className="px-4 py-4 text-gray-300">
                                            {Number(emp.onChain?.amount || emp.amount).toLocaleString()}
                                        </td>

                                        {/* TIMELINE (Start + Cliff + Vesting) */}
                                        <td className="px-4 py-4">
                                            {emp.onChain ? (
                                                <>
                                                    <div className="text-gray-300 font-bold mb-1">
                                                        Start: <span className="font-medium text-white">{new Date(emp.onChain.startTime * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                                                    </div>
                                                    <div className="text-[11px] text-gray-500 font-mono">
                                                        <div>Cliff Ends: {new Date((Number(emp.onChain.startTime) + Number(emp.onChain.cliffDuration)) * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
                                                        <div>Full Vest: {new Date((Number(emp.onChain.startTime) + Number(emp.onChain.vestingDuration)) * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
                                                    </div>
                                                </>
                                            ) : (
                                                <>
                                                    <div className="text-gray-300 font-bold mb-1">
                                                        Start: <span className="font-medium text-white">{startDate.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}</span>
                                                    </div>
                                                    <div className="text-[11px] text-gray-500 font-mono">
                                                        <div>Cliff End: {addMonths(startDate, details.cliff)} <span className="text-gray-600/50">({details.cliff})</span></div>
                                                        <div>Full Vest: {addMonths(startDate, details.vest)} <span className="text-gray-600/50">({details.vest})</span></div>
                                                    </div>
                                                </>
                                            )}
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
                                                    <button onClick={() => requestRevoke(emp)} className="text-[10px] font-bold text-red-400 hover:text-red-300 transition-colors bg-red-500/10 px-2 py-1 rounded border border-red-500/20">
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

            {/* Revoke Confirmation Modal */}
            <ConfirmModal
                isOpen={pendingRevoke !== null}
                title="Revoke Vesting Schedule"
                message={pendingRevoke ? `Are you sure you want to REVOKE the vesting schedule for ${pendingRevoke.name}? This action is irreversible on-chain.` : ''}
                confirmText="Revoke"
                cancelText="Cancel"
                variant="danger"
                onConfirm={() => {
                    const emp = pendingRevoke;
                    setPendingRevoke(null);
                    handleRevoke(emp);
                }}
                onCancel={() => setPendingRevoke(null)}
            />
        </div>
    );
};

export default VestingPanel;
