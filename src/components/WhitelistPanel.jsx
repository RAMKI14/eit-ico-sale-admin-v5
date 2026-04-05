import React, { useState, useEffect } from "react";
import { ethers } from "ethers";
import {
    UserPlus,
    UserMinus,
    Upload,
    Search,
    X,
    RefreshCw,
    ShieldCheck,
    Copy,
    Check
} from "lucide-react";


import CrowdsaleABI from "../EITCrowdsale.json";
import { logAdminActivity, API_URL } from "../utils/logger";
import { multicall3 } from "../utils/multicall";
const BATCH_SIZE = 400;

const ROLE_CONFIG = {
    SEED: { label: 'Seed Investor', colorClass: 'text-emerald-400' },
    PRIVATE: { label: 'Private Investor', colorClass: 'text-blue-400' },
    PUBLIC_KYC: { label: 'Public (KYC)', colorClass: 'text-amber-400' },
    PUBLIC_OPEN: { label: 'Public (Open)', colorClass: 'text-green-400' },
};

const formatWallet = (address) => {
    if (!address) return "—";
    return `${address.slice(0, 6)}...${address.slice(-8)}`;
};

const canWhitelistEntry = (entry) => !entry.fromVesting && !entry.isWhitelisted;

const WhitelistPanel = ({ signer, addresses, setStatus, isProcessing, setIsProcessing, adminKey, showNotification }) => {

    const [knownAddresses, setKnownAddresses] = useState([]);
    const [searchTerm, setSearchTerm] = useState("");
    const [batchInput, setBatchInput] = useState("");
    const [statusFilter, setStatusFilter] = useState("ALL");
    const [copiedAddress, setCopiedAddress] = useState("");
    const [selectedWallets, setSelectedWallets] = useState([]);

    const isEncrypted = (val) => {
        if (!val || typeof val !== 'string') return false;
        return val.startsWith('{"iv":') && val.includes('"content":');
    };

    const formatName = (name) => {
        if (isEncrypted(name)) return <span className="text-gray-500 italic">[Encrypted]</span>;
        return name;
    };

    useEffect(() => {
        // Load DB addresses immediately on mount or key change.
        // Signer is only required for the on-chain "isWhitelisted" status check.
        fetchInitialAddresses();
    }, [adminKey, signer]); // Re-fetch if security key changes or signer connects

    useEffect(() => {
        setSelectedWallets((prev) =>
            prev.filter((address) => {
                const entry = knownAddresses.find((item) => item.address === address);
                return entry && canWhitelistEntry(entry);
            })
        );
    }, [knownAddresses]);

    const fetchInitialAddresses = async () => {
        try {
            setIsProcessing(true);
            const headers = adminKey ? { 'x-admin-key': adminKey } : {};
            
            const [res, kycRes, salesRes] = await Promise.all([
                fetch(`${API_URL}/vesting/list`, { headers }).catch(e => { console.error("Vesting fetch failed", e); return null; }),
                fetch(`${API_URL}/kyc/records`, { headers }).catch(e => { console.error("KYC fetch failed", e); return null; }),
                fetch(`${API_URL}/sales/log`, { headers }).catch(e => { console.error("Sales log fetch failed", e); return null; })
            ]);

            const getJson = async (r) => (r && r.ok) ? await r.json() : [];
            const dbRaw = await getJson(res);
            const kycRaw = await getJson(kycRes);
            const salesRaw = await getJson(salesRes);

            // Ensure we have arrays even if backend returns error objects (e.g. 401)
            const dbData = Array.isArray(dbRaw) ? dbRaw : [];
            const kycData = Array.isArray(kycRaw) ? kycRaw : [];
            const salesData = Array.isArray(salesRaw) ? salesRaw : [];

            // Filter for only Seed and Private investors
            const filteredData = dbData.filter(emp => emp.role === "SEED" || emp.role === "PRIVATE");

            const provider = signer?.provider || (window.ethereum ? new ethers.BrowserProvider(window.ethereum) : null);
            
            const safeAddr = (addr) => {
                try {
                    return (addr && typeof addr === 'string' && addr.length === 42) ? ethers.getAddress(addr) : ethers.ZeroAddress;
                } catch { return ethers.ZeroAddress; }
            };
            const crowdsaleAddr = safeAddr(addresses?.CROWDSALE);

            const dbMap = {};
            filteredData.forEach(f => {
                dbMap[f.address.toLowerCase()] = f;
            });

            const kycMap = {};
            kycData.forEach((record) => {
                if (record.walletAddress) {
                    kycMap[record.walletAddress.toLowerCase()] = record;
                }
            });

            const salesMap = {};
            salesData.forEach((record) => {
                const key = String(record.address || "").toLowerCase();
                if (!key) return;
                if (!salesMap[key]) {
                    salesMap[key] = record;
                }
            });

            // Merge DB data with on-chain events
            const allAddresses = [...new Set([
                ...filteredData.map(f => f.address.toLowerCase()), 
                ...Object.keys(kycMap), 
                ...Object.keys(salesMap)
            ])];

            // --- ON-CHAIN WHITELIST CHECK (Requires Signer) ---
            let whitelistResults = allAddresses.map(() => false);
            
            if (signer && crowdsaleAddr !== ethers.ZeroAddress) {
                const contractInterface = new ethers.Interface(CrowdsaleABI.abi);
                const whitelistCalls = allAddresses.map(addr => ({
                    target: crowdsaleAddr,
                    encode: () => contractInterface.encodeFunctionData("isWhitelisted", [addr]),
                    decode: (data) => contractInterface.decodeFunctionResult("isWhitelisted", data)[0]
                }));

                whitelistResults = await multicall3(signer, whitelistCalls).catch(err => {
                    console.error("Whitelist multicall failed:", err);
                    return allAddresses.map(() => false);
                });
            }

            const onChainMap = {};
            allAddresses.forEach((addr, idx) => {
                onChainMap[addr] = whitelistResults[idx] || false;
            });

            console.log(`[Whitelist Sync] Loaded ${allAddresses.length} records. (${kycData.length} KYC, ${filteredData.length} Vesting, ${salesData.length} Sales)`);

            const finalAddresses = allAddresses.map(addr => {
                const isFromDB = !!dbMap[addr];
                const isWhitelisted = onChainMap[addr] ?? (isFromDB ? true : false);
                const kycRecord = kycMap[addr];
                const salesRecord = salesMap[addr];

                return {
                    address: addr,
                    isWhitelisted: isWhitelisted,
                    name: dbMap[addr]?.name || salesRecord?.name || (kycRecord ? "KYC Applicant" : "External Wallet"),
                    role: salesRecord?.role || dbMap[addr]?.role || (kycRecord ? "PUBLIC_KYC" : null),
                    fromVesting: isFromDB,
                    kycProvider: kycRecord?.providerLabel || null,
                    kycVerifiedAt: kycRecord?.verifiedAt || null,
                    verificationMethod: kycRecord?.verificationMethod || null,
                    verificationStatus: kycRecord?.status || null
                };
            });

            setKnownAddresses(finalAddresses);
        } catch (e) {
            console.error("Failed to load initial addresses", e);
        } finally {
            setIsProcessing(false);
        }
    };

    const chunkArray = (arr, size) =>
        Array.from({ length: Math.ceil(arr.length / size) }, (_, i) =>
            arr.slice(i * size, i * size + size)
        );

    const refreshWhitelist = async () => {

        try {

            setIsProcessing(true);

            const provider = signer.provider;

            const safeAddr = (addr) => {
                try {
                    return (addr && typeof addr === 'string' && addr.length === 42) ? ethers.getAddress(addr) : ethers.ZeroAddress;
                } catch { return ethers.ZeroAddress; }
            };
            const crowdsaleAddr = safeAddr(addresses?.CROWDSALE);
            const contract = new ethers.Contract(
                crowdsaleAddr,
                CrowdsaleABI.abi,
                provider
            );

            const updated = await Promise.all(
                knownAddresses.map(async (a) => {

                    try {

                        const status = await contract.isWhitelisted(a.address);

                        return {
                            ...a,
                            address: a.address,
                            isWhitelisted: status
                        };

                    } catch {

                        return a;

                    }

                })
            );

            setKnownAddresses(updated);

        } catch (e) {

            console.error(e);

        } finally {

            setIsProcessing(false);

        }

    };

    const processBatchAddresses = () => {

        const raw = batchInput.replace(/\r/g, "").split(/[\n,\s]+/);

        const valid = [];

        for (let str of raw) {

            str = str.trim();

            if (str && ethers.isAddress(str) && str !== ethers.ZeroAddress) {
                valid.push(str);
            }

        }

        return [...new Set(valid)];

    };

    const handleAddBatch = async () => {

        const parsed = processBatchAddresses();

        if (parsed.length === 0)
            return showNotification("No valid Ethereum addresses found in the data.", "danger");

        try {

            setIsProcessing(true);

            const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(
                crowdsaleAddr,
                CrowdsaleABI.abi,
                signer
            );

            const batches = chunkArray(parsed, BATCH_SIZE);

            for (let i = 0; i < batches.length; i++) {

                setStatus(`Whitelisting batch ${i + 1}/${batches.length}`);

                const tx = await contract.addToWhitelist(batches[i]);
                await tx.wait();

                await new Promise((r) => setTimeout(r, 200));

            }

            setStatus(`✅ ${parsed.length} wallets whitelisted`);

            await fetch(`${API_URL}/kyc/mark-whitelisted`, {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-admin-key': adminKey
                },
                body: JSON.stringify({
                    walletAddresses: parsed,
                    approvedBy: await signer.getAddress()
                })
            });

            await logAdminActivity(
                await signer.getAddress(),
                "WHITELIST_BATCH_ADD",
                `Whitelisted ${parsed.length} wallets in batch`,
                "INFO",
                null, null,
                null,
                adminKey
            );

            const newEntries = parsed.filter(addr => !knownAddresses.some(ka => ka.address.toLowerCase() === addr.toLowerCase())).map(a => ({
                address: a,
                isWhitelisted: true,
                fromVesting: false
            }));

            setKnownAddresses(prev => [...prev, ...newEntries]);

            setBatchInput("");

        } catch (e) {

            handleError(e);

        } finally {

            setIsProcessing(false);

        }

    };

    const handleRemoveBatch = async () => {

        const parsed = processBatchAddresses();

        if (parsed.length === 0)
            return showNotification("No valid Ethereum addresses found to remove.", "danger");

        try {

            setIsProcessing(true);

            const safeAddr = (addr) => {
                try {
                    return (addr && typeof addr === 'string' && addr.length === 42) ? ethers.getAddress(addr) : ethers.ZeroAddress;
                } catch { return ethers.ZeroAddress; }
            };
            const crowdsaleAddr = safeAddr(addresses?.CROWDSALE);
            const contract = new ethers.Contract(
                crowdsaleAddr,
                CrowdsaleABI.abi,
                signer
            );

            const batches = chunkArray(parsed, BATCH_SIZE);

            for (let i = 0; i < batches.length; i++) {

                setStatus(`Removing batch ${i + 1}/${batches.length}`);

                const tx = await contract.removeFromWhitelist(batches[i]);
                await tx.wait();

                await new Promise((r) => setTimeout(r, 200));

            }

            setStatus(`✅ ${parsed.length} wallets removed`);

            await fetch(`${API_URL}/kyc/mark-pending`, {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-admin-key': adminKey
                },
                body: JSON.stringify({ walletAddresses: parsed })
            });

            await logAdminActivity(
                await signer.getAddress(),
                "WHITELIST_BATCH_REMOVE",
                `Removed ${parsed.length} wallets from whitelist in batch`,
                "WARNING",
                null, null,
                null,
                adminKey
            );

            setKnownAddresses(prev =>
                prev.map(a =>
                    parsed.includes(a.address)
                        ? { ...a, isWhitelisted: false }
                        : a
                )
            );

            setBatchInput("");

        } catch (e) {

            handleError(e);

        } finally {

            setIsProcessing(false);

        }

    };

    const handleWhitelistPendingBatch = async () => {
        const pendingWallets = knownAddresses
            .filter((entry) => entry.verificationStatus === "VERIFIED_PENDING_WHITELIST" && !entry.isWhitelisted)
            .map((entry) => entry.address);

        if (pendingWallets.length === 0) {
            setStatus("⚠️ No verified pending wallets to whitelist.");
            return;
        }

        try {
            setIsProcessing(true);

            const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(
                crowdsaleAddr,
                CrowdsaleABI.abi,
                signer
            );

            const batches = chunkArray(pendingWallets, BATCH_SIZE);

            for (let i = 0; i < batches.length; i++) {
                setStatus(`Whitelisting verified KYC batch ${i + 1}/${batches.length}`);
                const tx = await contract.addToWhitelist(batches[i]);
                await tx.wait();
                await new Promise((r) => setTimeout(r, 200));
            }

            const approvedBy = await signer.getAddress();
            await fetch(`${API_URL}/kyc/mark-whitelisted`, {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-admin-key': adminKey
                },
                body: JSON.stringify({
                    walletAddresses: pendingWallets,
                    approvedBy
                })
            });

            await logAdminActivity(
                approvedBy,
                "WHITELIST_BATCH_ADD",
                `Whitelisted ${pendingWallets.length} verified pending wallets in batch`,
                "INFO",
                null, null,
                null,
                adminKey
            );

            setKnownAddresses((prev) =>
                prev.map((entry) =>
                    pendingWallets.includes(entry.address)
                        ? { ...entry, isWhitelisted: true, verificationStatus: "WHITELISTED" }
                        : entry
                )
            );

            setStatus(`✅ ${pendingWallets.length} verified wallets whitelisted`);
        } catch (e) {
            handleError(e);
        } finally {
            setIsProcessing(false);
        }
    };

    const whitelistWalletBatch = async (wallets, label) => {
        if (wallets.length === 0) {
            setStatus("⚠️ No wallets selected.");
            return false;
        }

        try {
            setIsProcessing(true);

            const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(
                crowdsaleAddr,
                CrowdsaleABI.abi,
                signer
            );

            const batches = chunkArray(wallets, BATCH_SIZE);

            for (let i = 0; i < batches.length; i++) {
                setStatus(`${label} batch ${i + 1}/${batches.length}`);
                const tx = await contract.addToWhitelist(batches[i]);
                await tx.wait();
                await new Promise((r) => setTimeout(r, 200));
            }

            const approvedBy = await signer.getAddress();

            await fetch(`${API_URL}/kyc/mark-whitelisted`, {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-admin-key': adminKey
                },
                body: JSON.stringify({
                    walletAddresses: wallets,
                    approvedBy
                })
            });

            await logAdminActivity(
                approvedBy,
                "WHITELIST_BATCH_ADD",
                `Whitelisted ${wallets.length} wallets in batch`,
                "INFO",
                null, null,
                null,
                adminKey
            );

            setKnownAddresses((prev) =>
                prev.map((entry) =>
                    wallets.includes(entry.address)
                        ? { ...entry, isWhitelisted: true, verificationStatus: entry.kycProvider ? "WHITELISTED" : entry.verificationStatus }
                        : entry
                )
            );

            setStatus(`✅ ${wallets.length} wallets whitelisted`);
            return true;
        } catch (e) {
            handleError(e);
            return false;
        } finally {
            setIsProcessing(false);
        }
    };

    const handleAddSingle = async (wallet) => {

        try {

            const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(
                crowdsaleAddr,
                CrowdsaleABI.abi,
                signer
            );

            setStatus(`Whitelisting ${wallet}...`);

            const tx = await contract.addToWhitelist([wallet]);
            await tx.wait();

            await logAdminActivity(
                await signer.getAddress(),
                "WHITELIST_ADD",
                `Whitelisted single wallet: ${wallet}`,
                "INFO",
                null, null,
                tx.hash,
                adminKey
            );

            setStatus("✅ Wallet whitelisted");

            await fetch(`${API_URL}/kyc/mark-whitelisted`, {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-admin-key': adminKey
                },
                body: JSON.stringify({
                    walletAddresses: [wallet],
                    approvedBy: await signer.getAddress()
                })
            });

            setKnownAddresses(prev => {
                const exists = prev.find(a => a.address.toLowerCase() === wallet.toLowerCase());
                if (exists) {
                    return prev.map(a => a.address.toLowerCase() === wallet.toLowerCase() ? { ...a, isWhitelisted: true, verificationStatus: a.kycProvider ? "WHITELISTED" : a.verificationStatus } : a);
                }
                return [...prev, { address: wallet, isWhitelisted: true, fromVesting: false }];
            });

        } catch (e) {

            handleError(e);

        }

    };

    const handleDisableSingle = async (wallet) => {
        try {
            const crowdsaleAddr = addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
            const contract = new ethers.Contract(crowdsaleAddr, CrowdsaleABI.abi, signer);
            setStatus(`Disabling ${wallet}...`);
            const tx = await contract.removeFromWhitelist([wallet]);
            await tx.wait();
            
            await logAdminActivity(
                await signer.getAddress(),
                "WHITELIST_REMOVE",
                `Removed single wallet from whitelist: ${wallet}`,
                "WARNING",
                null, null,
                tx.hash,
                adminKey
            );
            
            setStatus("✅ Wallet disabled");
            await fetch(`${API_URL}/kyc/mark-pending`, {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-admin-key': adminKey
                },
                body: JSON.stringify({ walletAddresses: [wallet] })
            });
            setKnownAddresses(prev => prev.map(a => a.address.toLowerCase() === wallet.toLowerCase() ? { ...a, isWhitelisted: false } : a));
        } catch (e) {
            handleError(e);
        }
    };

    const handleError = (e) => {
        console.error(e);

        if (e.code === "ACTION_REJECTED" || e.code === 4001)
            setStatus("⚠️ Transaction Cancelled");
        else
            setStatus("❌ Error: " + (e.reason || e.message));
    };

    const handleFileUpload = (e) => {

        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();

        reader.onload = (event) => {

            const text = event.target.result;

            setBatchInput(prev =>
                prev ? prev + "\n" + text : text
            );

        };

        reader.readAsText(file);

    };

    const filteredList = knownAddresses.filter(inv => {
        const matchesSearch = inv.address.toLowerCase().includes(searchTerm.toLowerCase()) ||
            String(inv.name || "").toLowerCase().includes(searchTerm.toLowerCase());

        if (!matchesSearch) return false;

        if (statusFilter === "ALL") return true;
        if (statusFilter === "WHITELISTED") return inv.isWhitelisted || inv.fromVesting || inv.verificationStatus === "WHITELISTED";
        if (statusFilter === "PENDING") return inv.verificationStatus === "VERIFIED_PENDING_WHITELIST" && !inv.isWhitelisted;
        if (statusFilter === "REJECTED") return inv.verificationStatus === "REJECTED";
        if (statusFilter === "NOT_WHITELISTED") return !inv.isWhitelisted && !inv.fromVesting && !inv.verificationStatus;
        return true;
    });

    const selectableFilteredWallets = filteredList
        .filter((entry) => canWhitelistEntry(entry))
        .map((entry) => entry.address);

    const selectedCount = selectedWallets.length;
    const allVisibleSelectableChecked = selectableFilteredWallets.length > 0 &&
        selectableFilteredWallets.every((address) => selectedWallets.includes(address));

    const pendingCount = knownAddresses.filter((entry) =>
        entry.verificationStatus === "VERIFIED_PENDING_WHITELIST" && !entry.isWhitelisted
    ).length;

    const handleCopyAddress = async (address) => {
        try {
            await navigator.clipboard.writeText(address);
            setCopiedAddress(address);
            setTimeout(() => setCopiedAddress(""), 1500);
        } catch (e) {
            console.error("Copy failed", e);
        }
    };

    const toggleWalletSelected = (address) => {
        setSelectedWallets((prev) =>
            prev.includes(address)
                ? prev.filter((item) => item !== address)
                : [...prev, address]
        );
    };

    const toggleSelectAllVisible = () => {
        setSelectedWallets((prev) => {
            if (allVisibleSelectableChecked) {
                return prev.filter((address) => !selectableFilteredWallets.includes(address));
            }

            return [...new Set([...prev, ...selectableFilteredWallets])];
        });
    };

    const handleWhitelistSelected = async () => {
        const success = await whitelistWalletBatch(selectedWallets, "Whitelisting selected");
        if (success) {
            setSelectedWallets([]);
        }
    };

    return (

        <div className="space-y-6">

            {/* BATCH SECTION */}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

                <div className="glass-panel p-6 flex flex-col">

                    <textarea
                        className="glass-input h-48 text-sm mb-4 p-5 resize-none leading-relaxed"
                        placeholder="Paste investor wallets..."
                        value={batchInput}
                        onChange={(e) => setBatchInput(e.target.value)}
                    />

                    <label className="bg-white/10 px-4 py-2 rounded-lg cursor-pointer text-sm mb-4 text-center">

                        Upload CSV

                        <input
                            type="file"
                            accept=".csv,.txt"
                            className="hidden"
                            onChange={handleFileUpload}
                        />

                    </label>

                    <div className="grid grid-cols-2 gap-3">

                        <button
                            onClick={handleAddBatch}
                            disabled= {isProcessing}
                            className="bg-green-500/20 text-green-400 py-3 rounded-lg font-bold flex items-center justify-center gap-2"
                        >
                            <UserPlus size={16} />
                            Add
                        </button>

                        <button
                            onClick={handleRemoveBatch}
                            disabled= {isProcessing}
                            className="bg-red-500/20 text-red-400 py-3 rounded-lg font-bold flex items-center justify-center gap-2"
                        >
                            <UserMinus size={16} />
                            Remove
                        </button>

                    </div>

                    <button
                        onClick={handleWhitelistPendingBatch}
                        disabled={isProcessing || pendingCount === 0}
                        className="mt-4 bg-accent-gold/20 text-accent-gold border border-accent-gold/30 py-3 rounded-lg font-bold flex items-center justify-center gap-2 disabled:opacity-40"
                    >
                        <ShieldCheck size={16} />
                        Whitelist Verified Pending ({pendingCount})
                    </button>

                </div>

                {/* TABLE */}

                <div className="glass-panel p-6 lg:col-span-2">

                    <div className="flex flex-col gap-4 mb-4">

                        <div className="flex justify-between gap-4">
                            <div className="flex items-center bg-white/5 border border-white/10 rounded-full px-4 py-2 gap-3 flex-1 focus-within:border-accent-blue/50 transition-colors">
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

                            <button onClick={refreshWhitelist} className="shrink-0 rounded-lg border border-white/10 bg-white/5 px-3 text-gray-300 hover:bg-white/10">
                                <RefreshCw size={18} />
                            </button>
                        </div>

                        <div className="flex flex-wrap gap-2">
                            {[
                                ["ALL", "All"],
                                ["PENDING", "Verified Pending"],
                                ["WHITELISTED", "Whitelisted"],
                                ["NOT_WHITELISTED", "Not Whitelisted"],
                                ["REJECTED", "Rejected"],
                            ].map(([value, label]) => (
                                <button
                                    key={value}
                                    onClick={() => setStatusFilter(value)}
                                    className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${statusFilter === value ? 'bg-accent-blue text-black border-accent-blue' : 'bg-black/40 border-white/10 text-gray-400 hover:bg-white/10 hover:text-white'}`}
                                >
                                    {label}
                                </button>
                            ))}

                            <button
                                onClick={handleWhitelistSelected}
                                disabled={isProcessing || selectedCount === 0}
                                className="rounded-full border border-green-500/30 bg-green-500/15 px-3 py-1.5 text-xs font-bold text-green-300 transition hover:bg-green-500/25 disabled:opacity-40"
                            >
                                Whitelist Selected ({selectedCount})
                            </button>
                        </div>
                    </div>

                    <div className="overflow-x-auto -mx-2 md:mx-0">
                        <table className="w-full text-sm min-w-[800px]">

                            <thead>
                                <tr className="text-gray-500 border-b border-white/10 uppercase text-[10px] tracking-wider">
                                    <th className="py-3 px-4 w-10">
                                        <input
                                            type="checkbox"
                                            checked={allVisibleSelectableChecked}
                                            onChange={toggleSelectAllVisible}
                                            disabled={selectableFilteredWallets.length === 0}
                                            className="h-4 w-4 rounded border-white/20 bg-black/40 text-accent-blue focus:ring-accent-blue disabled:opacity-40"
                                            title="Select visible whitelistable wallets"
                                        />
                                    </th>
                                    <th className="text-left py-3 px-4 font-bold">Investor / Wallet</th>
                                    <th className="text-left py-3 px-4 font-bold w-32">Role</th>
                                    <th className="text-left py-3 px-4 font-bold w-36">Status</th>
                                    <th className="text-left py-3 px-4 font-bold w-32">Provider</th>
                                    <th className="text-left py-3 px-4 font-bold w-32">Verified At</th>
                                    <th className="sticky right-0 bg-[#0F0F13] z-20 text-right py-3 px-4 font-bold w-32 border-l border-white/5 shadow-[-10px_0_15px_-3px_rgba(0,0,0,0.5)]">Action</th>
                                </tr>
                            </thead>

                        <tbody>

                            {filteredList.map((a) => (

                                (() => {
                                    const roleConfig = ROLE_CONFIG[a.role] || null;
                                    const roleLabel = roleConfig?.label || (a.role ? a.role.replace(/_/g, ' ') : '—');

                                    return (
                                <tr key={a.address} className="border-b border-white/5 hover:bg-white/5 transition-colors">

                                    <td className="py-4 px-4 align-top">
                                        {canWhitelistEntry(a) ? (
                                            <input
                                                type="checkbox"
                                                checked={selectedWallets.includes(a.address)}
                                                onChange={() => toggleWalletSelected(a.address)}
                                                className="mt-1 h-4 w-4 rounded border-white/20 bg-black/40 text-accent-blue focus:ring-accent-blue"
                                                aria-label={`Select ${a.address} for whitelist batch`}
                                            />
                                        ) : null}
                                    </td>

                                    <td className="py-4 px-4">
                                        <div className="text-white font-bold">{formatName(a.name) || "External Wallet"}</div>
                                        <div className="flex items-center gap-2 font-mono text-xs text-gray-500" title={a.address}>
                                            <span>{formatWallet(a.address)}</span>
                                            <button
                                                onClick={() => handleCopyAddress(a.address)}
                                                className={`rounded-full p-1 transition ${copiedAddress === a.address ? 'bg-green-500/15 text-green-400' : 'bg-white/5 text-gray-500 hover:bg-white/10 hover:text-white'}`}
                                                title="Copy address"
                                            >
                                                {copiedAddress === a.address ? <Check size={12} /> : <Copy size={12} />}
                                            </button>
                                        </div>
                                    </td>

                                    <td className="py-4 px-4">
                                        <div className={`text-xs font-bold uppercase tracking-wide ${roleConfig?.colorClass || 'text-gray-500'}`}>
                                            {roleLabel}
                                        </div>
                                    </td>

                                    <td className="py-4 px-4">

                                        {(a.isWhitelisted || a.fromVesting) ? (

                                            <span className="bg-green-500/10 text-green-400 text-[10px] font-bold px-2 py-1 rounded border border-green-500/20 uppercase">
                                                WHITELISTED
                                            </span>

                                        ) : a.verificationStatus === "VERIFIED_PENDING_WHITELIST" ? (

                                            <span className="bg-amber-500/10 text-amber-300 text-[10px] font-bold px-2 py-1 rounded border border-amber-500/20 uppercase">
                                                VERIFIED PENDING
                                            </span>

                                        ) : a.verificationStatus === "REJECTED" ? (

                                            <span className="bg-red-500/10 text-red-400 text-[10px] font-bold px-2 py-1 rounded border border-red-500/20 uppercase">
                                                REJECTED
                                            </span>

                                        ) : (

                                            <span className="bg-white/5 text-gray-500 text-[10px] px-2 py-1 rounded border border-white/10">
                                                NOT WHITELISTED
                                            </span>

                                        )}

                                    </td>

                                    <td className="py-4 px-4 text-xs text-gray-300">
                                        {a.kycProvider || "—"}
                                    </td>

                                    <td className="py-4 px-4 text-xs text-gray-500 font-mono">
                                        {a.kycVerifiedAt ? new Date(a.kycVerifiedAt).toLocaleDateString() : "—"}
                                    </td>

                                    <td className="sticky right-0 bg-[#0F0F13] z-10 py-4 px-4 text-right border-l border-white/5 shadow-[-10px_0_15px_-3px_rgba(0,0,0,0.5)]">
                                        {a.fromVesting ? (
                                            <span className="text-gray-500 text-[10px] font-bold opacity-40 px-3 py-1 border border-white/5 rounded-md" title="Legal Vesting Agreement: Fixed On-Chain">
                                                VESTED
                                            </span>
                                        ) : (
                                            <div className="flex justify-end items-center gap-2">
                                                <button
                                                    onClick={() => a.isWhitelisted ? handleDisableSingle(a.address) : handleAddSingle(a.address)}
                                                    disabled={!signer}
                                                    className={`text-[10px] font-bold px-3 py-1 rounded border transition-all ${
                                                        !signer 
                                                            ? "bg-gray-500/5 text-gray-500 border-white/10 cursor-not-allowed opacity-50" 
                                                            : a.isWhitelisted
                                                              ? "bg-red-500/20 text-red-100 border-red-500/40 hover:bg-red-600 hover:text-white shadow-[0_0_15px_rgba(239,68,68,0.2)]"
                                                              : "bg-green-500/10 text-green-400 border-green-500/30 hover:bg-green-500 hover:text-white"
                                                    }`}
                                                    title={!signer ? "Connect wallet to manage whitelist" : ""}
                                                >
                                                    {a.isWhitelisted ? "Disable" : "Whitelist"}
                                                </button>
                                            </div>
                                        )}
                                    </td>

                                </tr>
                                    );
                                })()

                            ))}

                        </tbody>

                    </table>
                </div>
            </div>

            </div>

        </div>

    );

};

export default WhitelistPanel;
