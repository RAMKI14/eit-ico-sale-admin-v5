import { useState, useEffect } from 'react';
import { ethers } from 'ethers';
import { 
  ShieldCheck, 
  Plus, 
  Settings2, 
  TrendingUp, 
  Coins, 
  UserCheck, 
  Clock, 
  AlertTriangle,
  ArrowUpRight,
  Database,
  Lock,
  Pause,
  Play,
  Wallet,
  X
} from 'lucide-react';

import STAKING_JSON from '../EITStaking.json';
import DISTRIBUTOR_JSON from '../EITDistributor.json';
const STAKING_ABI = STAKING_JSON.abi;
const DISTRIBUTOR_ABI = DISTRIBUTOR_JSON.abi;
const TOKEN_ABI = [
  "function approve(address spender, uint256 amount) external returns (bool)",
  "function balanceOf(address account) external view returns (uint256)",
  "function allowance(address owner, address spender) external view returns (uint256)"
];

const API_URL = "http://localhost:3001/api";

const TIER_THEMES = {
    bronze: { color: "#CD7F32", shadow: "shadow-[#CD7F32]/10", border: "border-[#CD7F32]/20" },
    silver: { color: "#C0C0C0", shadow: "shadow-[#C0C0C0]/10", border: "border-[#C0C0C0]/20" },
    gold: { color: "#FFD700", shadow: "shadow-[#FFD700]/10", border: "border-[#FFD700]/20" },
    platinum: { color: "#E5E4E2", shadow: "shadow-[#E5E4E2]/10", border: "border-[#E5E4E2]/20" },
    diamond: { color: "#B9F2FF", shadow: "shadow-[#B9F2FF]/10", border: "border-[#B9F2FF]/20" },
    default: { color: "#3B82F6", shadow: "shadow-blue-600/10", border: "border-blue-500/20" }
};

const getTierTheme = (name) => {
    const key = name.toLowerCase();
    for (const metal in TIER_THEMES) {
        if (key.includes(metal)) return TIER_THEMES[metal];
    }
    return TIER_THEMES.default;
};

const getTierRank = (name) => {
    const key = name.toLowerCase();
    const order = ["bronze", "silver", "gold", "platinum", "diamond"];
    const index = order.findIndex(metal => key.includes(metal));
    return index === -1 ? 99 : index;
};

const StakingPanel = ({ signer, addresses, setStatus, isProcessing, setIsProcessing, adminKey }) => {
  const [tiers, setTiers] = useState([]);
  const [globalStats, setGlobalStats] = useState(null);
  const [rewardPool, setRewardPool] = useState("0");
  const [distributorBal, setDistributorBal] = useState("0");
  const [adminBal, setAdminBal] = useState("0");
  const [isPaused, setIsPaused] = useState(false);
  const [consents, setConsents] = useState([]);
  const [fundAmount, setFundAmount] = useState("");
  const [editingTier, setEditingTier] = useState(null);
  const [notification, setNotification] = useState(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newTier, setNewTier] = useState({ name: "", duration: "", apy: "", maxPool: "" });

  const isDeployed = addresses?.STAKING && addresses.STAKING !== "0x0000000000000000000000000000000000000000";

  const showNotification = (msg) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 7000);
  };

  useEffect(() => {
    if (signer) {
      loadData();
      loadConsents();
    }
  }, [signer]);

  const loadData = async () => {
    try {
      if (!addresses?.STAKING || addresses.STAKING.toLowerCase() === ethers.ZeroAddress.toLowerCase()) {
        setStatus("Staking contract pending deployment...");
        return;
      }
      const stakingAddr = addresses?.STAKING && typeof addresses.STAKING === 'string' && addresses.STAKING.startsWith('0x') ? addresses.STAKING : ethers.ZeroAddress;
      const contract = new ethers.Contract(stakingAddr, STAKING_ABI, signer);
      
      // 1. Load Global Stats & Rewards (Priority)
      try {
          const stats = await contract.getGlobalStats();
          setGlobalStats({
            rewardPool: ethers.formatEther(stats[0]),
            totalStaked: ethers.formatEther(stats[1]),
            committed: ethers.formatEther(stats[2]),
            availableRewards: ethers.formatEther(stats[3]),
            paid: ethers.formatEther(stats[4]),
            activeStakers: Number(stats[5])
          });
          const paused = await contract.paused();
          setIsPaused(paused);
          setStatus(paused ? "System Paused" : "System Secure & Ready");
      } catch (statsErr) {
          console.error("Stats load failed", statsErr);
          setStatus("Error loading global stats");
      }

      // 2. Load Tiers
      try {
          const allTiers = await contract.getAllTiers();
          const tiersArr = allTiers.map((t, i) => ({
            id: i,
            name: t.name,
            duration: Math.round(Number(t.durationSeconds) / (30 * 24 * 3600)), // Convert Sec to Months
            apy: Number(t.apyBps) / 100,
            maxPool: ethers.formatEther(t.poolCap),
            currentPool: ethers.formatEther(t.totalStaked),
            isActive: t.active
          }));
          
          setTiers(tiersArr);
          if (tiersArr.length === 0) setStatus("Ready (No Tiers Configured)");
      } catch (tierErr) {
          console.error("Tiers load failed", tierErr);
      }

    } catch (e) {
      console.error("Outer load data failed", e);
      setStatus("Connection error");
    }

    // Independent Balances (Reserve & Wallet)
    try {
        const tokenAddr = addresses?.EIT && typeof addresses.EIT === 'string' && addresses.EIT.startsWith('0x') ? addresses.EIT : ethers.ZeroAddress;
        const token = new ethers.Contract(tokenAddr, TOKEN_ABI, signer);
        if (addresses?.DISTRIBUTOR) {
            const dBal = await token.balanceOf(addresses.DISTRIBUTOR);
            setDistributorBal(ethers.formatEther(dBal));
        }
        const aBal = await token.balanceOf(await signer.getAddress());
        setAdminBal(ethers.formatEther(aBal));
    } catch (e) {
        console.error("Balance fetch failed", e);
    }
  };

  const loadConsents = async () => {
    try {
      const res = await fetch(`${API_URL}/staking/consents`, {
        headers: { 'x-admin-key': adminKey }
      });
      const data = await res.json();
      setConsents(data);
    } catch (e) {
      console.error("Load consents failed", e);
    }
  };

  const handleUpdateTier = async (e) => {
    e.preventDefault();
    if (!isDeployed) return showNotification("Cannot Update: Smart Contract not deployed.");
    setIsProcessing(true);
    try {
      const stakingAddr = addresses?.STAKING && typeof addresses.STAKING === 'string' && addresses.STAKING.startsWith('0x') ? addresses.STAKING : ethers.ZeroAddress;
      const contract = new ethers.Contract(stakingAddr, STAKING_ABI, signer);
      const tx = await contract.setTierConfig(
        editingTier.id,
        editingTier.name,
        Math.round(editingTier.duration * 30 * 24 * 3600), // Convert Months to Sec
        Math.round(editingTier.apy * 100),
        ethers.parseEther(editingTier.maxPool.toString()),
        editingTier.isActive
      );
      setStatus(`Updating tier ${editingTier.name}...`);
      await tx.wait();
      setStatus("Tier updated!");
      setEditingTier(null);
      loadData();
    } catch (e) {
      if (e?.message?.includes("user rejected") || e?.code === "ACTION_REJECTED") {
        setStatus("Update cancelled by user.");
      } else {
        setStatus("Update failed. Check console.");
        console.error(e);
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const togglePause = async () => {
    if (!isDeployed) return showNotification("Cannot Pause: Contract Not Deployed.");
    if (tiers.length === 0) return showNotification("No Tiers Configured Yet to Pause.");
    setIsProcessing(true);
    try {
      const stakingAddr = addresses?.STAKING && typeof addresses.STAKING === 'string' && addresses.STAKING.startsWith('0x') ? addresses.STAKING : ethers.ZeroAddress;
      const contract = new ethers.Contract(stakingAddr, STAKING_ABI, signer);
      const tx = isPaused ? await contract.unpause() : await contract.pause();
      setStatus(isPaused ? "Unpausing..." : "Pausing...");
      await tx.wait();
      setStatus(isPaused ? "System Unpaused" : "System Paused");
      loadData();
    } catch (e) {
      if (e?.message?.includes("user rejected") || e?.code === "ACTION_REJECTED") {
        setStatus("Pause toggle cancelled by user.");
      } else {
        setStatus("Pause toggle failed. Check console.");
        console.error(e);
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFund = async () => {
    if (!isDeployed) return showNotification("Cannot Fund Pool: Smart Contract not deployed.");
    if (!fundAmount || parseFloat(fundAmount) <= 0) {
        return showNotification("Please enter a valid Amount and click FUND button.");
    }
    setIsProcessing(true);
    try {
      const tokenAddr = addresses?.EIT && typeof addresses.EIT === 'string' && addresses.EIT.startsWith('0x') ? addresses.EIT : ethers.ZeroAddress;
      const stakingAddr = addresses?.STAKING && typeof addresses.STAKING === 'string' && addresses.STAKING.startsWith('0x') ? addresses.STAKING : ethers.ZeroAddress;
      const token = new ethers.Contract(tokenAddr, TOKEN_ABI, signer);
      const contract = new ethers.Contract(stakingAddr, STAKING_ABI, signer);
      
      setStatus("Approving EIT transfer...");
      const approveTx = await token.approve(addresses.STAKING, ethers.parseEther(fundAmount));
      await approveTx.wait();

      setStatus("Funding reward pool...");
      const tx = await contract.fundRewardPool(ethers.parseEther(fundAmount));
      await tx.wait();
      
      setStatus("Reward pool funded!");
      setFundAmount("");
      loadData();
    } catch (e) {
      if (e?.message?.includes("user rejected") || e?.code === "ACTION_REJECTED") {
        setStatus("Funding cancelled by user.");
      } else {
        setStatus("Funding failed. Check console.");
        console.error(e);
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSyncAllocation = async () => {
     if (!isDeployed) return showNotification("Cannot Sync: Contract Not Deployed.");
     if (parseFloat(distributorBal) <= 0) return showNotification("No Rewards Pool Balance Remaining.");
     
     setIsProcessing(true);
     try {
        const distAddr = addresses?.DISTRIBUTOR && typeof addresses.DISTRIBUTOR === 'string' && addresses.DISTRIBUTOR.startsWith('0x') ? addresses.DISTRIBUTOR : ethers.ZeroAddress;
        const tokenAddr = addresses?.EIT && typeof addresses.EIT === 'string' && addresses.EIT.startsWith('0x') ? addresses.EIT : ethers.ZeroAddress;
        const distributor = new ethers.Contract(distAddr, DISTRIBUTOR_ABI, signer);
        const token = new ethers.Contract(tokenAddr, TOKEN_ABI, signer);
        const amountToSync = ethers.parseEther("100000000"); // 100M batch

        setStatus("Step 1: Withdrawing from Distributor...");
        const tx1 = await distributor.withdrawEmergency(addresses.EIT, amountToSync);
        await tx1.wait();

        setStatus("Step 2: Checking Allowance...");
        const allowance = await token.allowance(await signer.getAddress(), addresses.STAKING);
        if (allowance < amountToSync) {
            setStatus("Approving Staking Contract...");
            const tx2 = await token.approve(addresses.STAKING, ethers.MaxUint256);
            await tx2.wait();
        }

        setStatus("Step 3: Funding Staking Pool...");
        const stakingAddr = addresses?.STAKING && typeof addresses.STAKING === 'string' && addresses.STAKING.startsWith('0x') ? addresses.STAKING : ethers.ZeroAddress;
        const staking = new ethers.Contract(stakingAddr, STAKING_ABI, signer);
        const tx3 = await staking.fundRewardPool(amountToSync);
        await tx3.wait();

        setStatus("Rewards Allocation Synced!");
        loadData();
     } catch (e) {
        setStatus("Sync failed. Check console.");
        console.error(e);
     } finally {
        setIsProcessing(false);
     }
  };

  const handleToggleTier = async (tier) => {
    if (!isDeployed) return showNotification("Contract not deployed.");
    setIsProcessing(true);
    try {
      const stakingAddr = addresses?.STAKING && typeof addresses.STAKING === 'string' && addresses.STAKING.startsWith('0x') ? addresses.STAKING : ethers.ZeroAddress;
      const contract = new ethers.Contract(stakingAddr, STAKING_ABI, signer);
      const tx = await contract.setTierConfig(
        tier.id,
        tier.name,
        Math.round(tier.duration * 30 * 24 * 3600),
        Math.round(tier.apy * 100),
        ethers.parseEther(tier.maxPool.toString()),
        !tier.isActive
      );
      setStatus(`${tier.isActive ? 'Pausing' : 'Activating'} ${tier.name}...`);
      await tx.wait();
      setStatus(`Tier ${tier.name} ${tier.isActive ? 'Paused' : 'Activated'}!`);
      loadData();
    } catch (e) {
      console.error(e);
      setStatus("Update failed.");
    } finally {
      setIsProcessing(false);
    }
  };

  const [selectedTemplates, setSelectedTemplates] = useState([]);
  const [templates, setTemplates] = useState([
    { id: 'bronze', name: "Bronze", duration: 6, apy: 5, maxPool: 10000000, selected: false },
    { id: 'silver', name: "Silver", duration: 12, apy: 8, maxPool: 25000000, selected: false },
    { id: 'gold', name: "Gold", duration: 24, apy: 10, maxPool: 50000000, selected: false },
    { id: 'platinum', name: "Platinum", duration: 36, apy: 12, maxPool: 100000000, selected: false }
  ]);

  const handleAddTier = async (e) => {
    e.preventDefault();
    const selected = templates.filter(t => t.selected);
    if (selected.length === 0) return showNotification("Please select at least one tier level.");
    
    setIsProcessing(true);
    try {
      const stakingAddr = addresses?.STAKING && typeof addresses.STAKING === 'string' && addresses.STAKING.startsWith('0x') ? addresses.STAKING : ethers.ZeroAddress;
      const contract = new ethers.Contract(stakingAddr, STAKING_ABI, signer);
      
      // We loop calls for the CURRENT contract to support your 48hr cycle.
      // After redeploy, this can be switched to contract.addTiersBatch(selected.map(...))
      for (const t of selected) {
        setStatus(`Deploying ${t.name} Level...`);
        const tx = await contract.addTier(
          t.name,
          Math.round(t.duration * 30 * 24 * 3600),
          Math.round(t.apy * 100),
          ethers.parseEther(t.maxPool.toString())
        );
        await tx.wait();
      }
      
      setStatus("All selected tiers deployed!");
      setShowAddModal(false);
      loadData();
    } catch (e) {
      console.error(e);
      setStatus("Deployment failed.");
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-8 pb-20 relative">
      {/* NOTIFICATION POPUP */}
      {notification && (
        <div className="fixed top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 z-50 bg-[#0F0F13]/95 border border-[#CC9933]/30 text-[#CC9933] px-8 py-5 rounded-2xl flex items-center gap-4 shadow-[0_0_60px_rgba(204,153,51,0.2)] backdrop-blur-xl animate-in fade-in zoom-in duration-300">
          <AlertTriangle size={24} />
          <span className="text-base font-black tracking-widest uppercase">{notification}</span>
          <button onClick={() => setNotification(null)} className="p-2 hover:bg-[#CC9933]/10 rounded-full transition-colors ml-4 text-[#CC9933]/50 hover:text-[#CC9933]">
            <X size={18} />
          </button>
        </div>
      )}

      {/* 1. TOP STATS */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <StatCard title="Total Staked" value={globalStats ? Number(globalStats.totalStaked).toLocaleString() : "---"} unit="EIT" icon={<Lock className="text-blue-500" />} />
        <StatCard title="Active Stakers" value={consents ? new Set(consents.map(c => c.walletAddress)).size.toString() : "---"} unit="WALLETS" icon={<TrendingUp className="text-purple-500" />} />
        <StatCard title="Committed Rewards" value={globalStats ? Number(globalStats.committed).toLocaleString() : "---"} unit="EIT" icon={<Coins className="text-accent-gold" />} />
        <div className="glass-panel p-6 border-l-4 border-accent-gold bg-accent-gold/5">
          <p className="text-[10px] text-gray-500 font-bold uppercase tracking-widest mb-1">Ready for Distribution</p>
          <div className="flex items-end gap-2">
            <h3 className="text-3xl font-display font-black text-white">
               {globalStats ? Number(globalStats.availableRewards).toLocaleString() : "0"}
            </h3>
            <span className="text-xs font-bold text-accent-gold mb-1.5 uppercase">EIT</span>
          </div>
          <div className="mt-4 p-3 bg-white/5 rounded-xl border border-white/5">
             <div className="flex items-center gap-3 text-gray-400">
                <Coins size={16} className="text-accent-gold" />
                <div>
                   <p className="text-[10px] font-black uppercase text-white/80">Available Reward Fund</p>
                   <p className="text-[8px] font-medium leading-tight text-gray-500">Uncommitted rewards waiting for stakers</p>
                </div>
             </div>
          </div>
        </div>

        <div className="glass-panel p-6 border-l-4 border-emerald-500 bg-emerald-500/5 flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-start mb-1">
                <p className="text-[10px] text-gray-500 font-bold uppercase tracking-widest">Reward Reserve (Distributor)</p>
                <span className="text-[8px] px-2 py-0.5 bg-emerald-500/10 text-emerald-500 rounded-full font-black uppercase">Initial: 2.5B</span>
            </div>
            <div className="flex items-end gap-2 text-emerald-400">
                <h3 className="text-3xl font-display font-black text-white">{(Number(distributorBal) / 1000000000).toFixed(2)}B</h3>
                <span className="text-xs font-bold mb-1.5">EIT</span>
            </div>
          </div>
          
          <div className="mt-4 space-y-3">
            <button onClick={handleSyncAllocation} disabled={isProcessing || Number(distributorBal) <= 0} className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white px-8 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all shadow-lg shadow-emerald-900/20">
              Collect & Fund 100M Rewards
            </button>
            <p className="text-[8px] text-gray-500 font-bold uppercase text-center">Remaining of 2.5B Staking Allocation</p>
          </div>
        </div>
      </div>

      {/* 2. SYSTEM CONTROLS & TIERS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-6">
          <div className="flex justify-between items-center px-2">
            <h3 className="text-xl font-bold flex items-center gap-3">
              <ShieldCheck className="text-blue-500" /> Staking Tiers
            </h3>
            <div className="flex gap-3">
               <button onClick={togglePause} className={`flex items-center gap-2 px-4 py-2 rounded-xl text-[10px] font-black uppercase border transition-all ${isPaused ? 'bg-amber-600/20 border-amber-500 text-amber-500' : 'bg-red-600/10 border-red-500/30 text-red-500 hover:bg-red-600/20'}`}>
                {isPaused ? <Play size={14} /> : <Pause size={14} />} {isPaused ? 'RESUME CONTRACT' : 'EMERGENCY PAUSE'}
              </button>
              <button 
                onClick={() => !isDeployed ? showNotification("Cannot Add Tier: Smart Contract not deployed.") : setShowAddModal(true)}
                className="bg-blue-600/10 border border-blue-500/30 text-blue-500 hover:bg-blue-600/20 px-4 py-2 rounded-xl text-[10px] font-black uppercase flex items-center gap-2"
              >
                <Plus size={14} /> Add Tier
              </button>
            </div>
          </div>

          <div className="glass-panel overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-white/5 border-b border-white/5">
                  <th className="px-6 py-4 text-[10px] font-black text-gray-500 uppercase tracking-widest">Tier Name</th>
                  <th className="px-6 py-4 text-[10px] font-black text-gray-500 uppercase tracking-widest">Duration</th>
                  <th className="px-6 py-4 text-[10px] font-black text-gray-500 uppercase tracking-widest">APY %</th>
                  <th className="px-6 py-4 text-[10px] font-black text-gray-500 uppercase tracking-widest">Fill Rate</th>
                  <th className="px-6 py-4 text-[10px] font-black text-gray-500 uppercase tracking-widest">Status</th>
                  <th className="px-6 py-4 text-[10px] font-black text-gray-500 uppercase tracking-widest text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {[...tiers]
                  .sort((a, b) => getTierRank(a.name) - getTierRank(b.name))
                  .map((tier) => (
                  <tr key={tier.id} className="border-b border-white/5 hover:bg-white/5 transition-colors group">
                    <td className="px-6 py-5">
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-white/5 rounded-lg" style={{ color: getTierTheme(tier.name).color }}><TrendingUp size={16} /></div>
                        <span className="font-bold text-white capitalize" style={{ color: getTierTheme(tier.name).color }}>{tier.name}</span>
                      </div>
                    </td>
                    <td className="px-6 py-5 text-sm font-medium text-gray-400">{tier.duration} Month{tier.duration != 1 ? 's' : ''}</td>
                    <td className="px-6 py-5 text-sm font-black text-blue-400">{tier.apy}%</td>
                    <td className="px-6 py-5">
                      <div className="w-32">
                        <div className="flex justify-between text-[8px] font-black uppercase mb-1">
                          <span className="text-gray-500">{Number(tier.currentPool).toLocaleString()}</span>
                          <span className="text-white/40">{Math.round((tier.currentPool / (tier.maxPool || 1)) * 100)}%</span>
                        </div>
                        <div className="h-1 bg-white/10 rounded-full overflow-hidden">
                          <div className="h-full bg-blue-500" style={{ width: `${Math.min(100, (tier.currentPool / (tier.maxPool || 1)) * 100)}%` }}></div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-5">
                      <button 
                        onClick={() => handleToggleTier(tier)}
                        disabled={isProcessing}
                        className={`flex items-center gap-3 px-3 py-1.5 rounded-full text-[9px] font-black uppercase transition-all border ${
                          tier.isActive 
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20 shadow-[0_0_15px_rgba(16,185,129,0.1)]' 
                          : 'bg-red-500/10 border-red-500/30 text-red-400 hover:bg-red-500/20'
                        }`}
                      >
                        <div className={`w-2 h-2 rounded-full ${tier.isActive ? 'bg-emerald-500 animate-pulse' : 'bg-red-500'}`} />
                        {tier.isActive ? 'ACTIVE / RUNNING' : 'PAUSED / OFF'}
                      </button>
                    </td>
                    <td className="px-6 py-5 text-right font-mono text-xs">
                      <button onClick={() => setEditingTier({...tier})} className="p-2 hover:bg-white/10 rounded-lg text-gray-400 hover:text-white transition-all">
                        <Settings2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* TIER EDITOR PANEL */}
        <div className="space-y-6">
          <h3 className="text-xl font-bold flex items-center gap-3 px-2">
            <Settings2 className="text-accent-gold" /> Quick Editor
          </h3>
          <div className="glass-panel p-8">
            {!editingTier ? (
              <div className="text-center py-20 flex flex-col items-center">
                <div className="p-4 bg-white/5 rounded-2xl mb-4"><Database className="text-gray-600" size={32} /></div>
                <p className="text-xs text-gray-500 font-bold uppercase tracking-widest">Select a tier to edit</p>
              </div>
            ) : (
              <form onSubmit={handleUpdateTier} className="space-y-5">
                <div className="flex items-center gap-3 mb-6 p-4 bg-blue-500/10 border border-blue-500/20 rounded-2xl">
                    <TrendingUp className="text-blue-500" />
                    <div>
                        <p className="text-[10px] text-gray-500 font-bold uppercase">Editing Tier</p>
                        <p className="text-sm font-black text-white capitalize" style={{ color: getTierTheme(editingTier.name).color }}>{editingTier.name}</p>
                    </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] text-gray-500 font-black uppercase tracking-widest">Tier Name</label>
                  <input 
                    type="text" 
                    value={editingTier.name} 
                    onChange={e => setEditingTier({...editingTier, name: e.target.value})}
                    className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-[10px] text-gray-500 font-black uppercase tracking-widest">APY %</label>
                    <input 
                        type="text" 
                        placeholder="e.g. 15"
                        value={editingTier.apy} 
                        onChange={e => setEditingTier({...editingTier, apy: e.target.value})}
                        className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] text-gray-500 font-black uppercase tracking-widest">Duration (Months)</label>
                    <input 
                        type="text" 
                        placeholder="e.g. 12"
                        value={editingTier.duration} 
                        onChange={e => setEditingTier({...editingTier, duration: e.target.value})}
                        className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                    <label className="text-[10px] text-gray-500 font-black uppercase tracking-widest">Pool Cap (EIT)</label>
                    <input 
                        type="text" 
                        placeholder="e.g. 1,000,000"
                        value={editingTier.maxPool} 
                        onChange={e => setEditingTier({...editingTier, maxPool: e.target.value})}
                        className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-blue-500"
                    />
                </div>

                <div className="flex items-center gap-3 py-2">
                    <input 
                        type="checkbox" 
                        checked={editingTier.isActive} 
                        onChange={e => setEditingTier({...editingTier, isActive: e.target.checked})}
                        className="w-4 h-4 rounded border-white/10 bg-black/40 text-blue-600"
                    />
                    <label className="text-xs font-bold text-gray-400">Tier is Active for New Stakes</label>
                </div>

                <div className="flex gap-3 pt-4">
                    <button type="submit" className="flex-1 bg-blue-600 hover:bg-blue-500 text-white font-black py-4 rounded-2xl text-[10px] uppercase tracking-widest shadow-lg shadow-blue-600/20 transition-all">
                        Save Changes
                    </button>
                    <button type="button" onClick={() => setEditingTier(null)} className="px-6 bg-white/5 hover:bg-white/10 text-gray-400 font-black py-4 rounded-2xl text-[10px] uppercase tracking-widest">
                        Cancel
                    </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>

      {/* 3. USER CONSENTS LOG */}
      <div className="space-y-6">
        <h3 className="text-xl font-bold flex items-center gap-3 px-2">
          <UserCheck className="text-accent-pink" /> Staking Consent Log
        </h3>
        <div className="glass-panel overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-white/5 border-b border-white/5">
                <th className="px-6 py-4 text-[10px] font-black text-gray-500 uppercase tracking-widest">Wallet</th>
                <th className="px-6 py-4 text-[10px] font-black text-gray-500 uppercase tracking-widest">Tier</th>
                <th className="px-6 py-4 text-[10px] font-black text-gray-500 uppercase tracking-widest">Amount</th>
                <th className="px-6 py-4 text-[10px] font-black text-gray-500 uppercase tracking-widest">Duration</th>
                <th className="px-6 py-4 text-[10px] font-black text-gray-500 uppercase tracking-widest">Tx Hash</th>
                <th className="px-6 py-4 text-[10px] font-black text-gray-500 uppercase tracking-widest text-right">Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {consents.map((c) => (
                <tr key={c.id} className="border-b border-white/5 hover:bg-white/5 transition-colors">
                  <td className="px-6 py-4 font-mono text-xs text-blue-400">{c.walletAddress.substring(0, 8)}...{c.walletAddress.slice(-6)}</td>
                  <td className="px-6 py-4"><span className="text-xs font-bold text-white">{c.tierName}</span></td>
                  <td className="px-6 py-4 text-xs font-black text-white">{Number(c.amount).toLocaleString()} EIT</td>
                  <td className="px-6 py-4 text-[10px] font-medium text-gray-400">{c.lockDuration / (365*24*3600)} Year</td>
                  <td className="px-6 py-4">
                    {c.txHash ? (
                      <a 
                        href={`https://amoy.polygonscan.com/tx/${c.txHash}`} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 text-blue-400 hover:text-blue-300 transition-colors group/link"
                      >
                        <span className="font-mono text-[10px]">{c.txHash.substring(0, 6)}...{c.txHash.slice(-4)}</span>
                        <ArrowUpRight size={12} className="group-hover/link:translate-x-0.5 group-hover/link:-translate-y-0.5 transition-transform" />
                      </a>
                    ) : (
                      <div className="flex items-center gap-2 text-green-500/50">
                        <UserCheck size={14} />
                        <span className="text-[10px] font-black uppercase tracking-tight">Legacy Verified</span>
                      </div>
                    )}
                  </td>
                  <td className="px-6 py-4 text-right text-[10px] font-medium text-gray-500">{new Date(c.timestamp).toLocaleString()}</td>
                </tr>
              ))}
              {consents.length === 0 && (
                <tr>
                   <td colSpan="6" className="py-20 text-center text-gray-500 text-xs font-bold uppercase tracking-widest">No consent logs found</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      {/* 4. ADD TIER MODAL */}
      {showAddModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-xl animate-in fade-in duration-300">
           <div className="glass-panel w-full max-w-2xl p-0 border-[#CC9933]/20 shadow-[0_0_100px_rgba(0,0,0,0.5)] overflow-hidden rounded-[32px]">
              <div className="p-8 bg-gradient-to-br from-blue-500/10 via-transparent to-purple-500/10 border-b border-white/5">
                <div className="flex justify-between items-center">
                   <div>
                     <h2 className="text-2xl font-display font-black text-white flex items-center gap-3">
                        <Plus className="text-blue-500" /> Tier Catalog
                     </h2>
                     <p className="text-[10px] font-bold text-gray-500 uppercase tracking-widest mt-1">Select Levels to Provision on Blockchain</p>
                   </div>
                   <button onClick={() => setShowAddModal(false)} className="p-2 hover:bg-white/5 rounded-full text-gray-500 transition-colors"><X size={24} /></button>
                </div>
              </div>

              <div className="p-8 space-y-6 max-h-[60vh] overflow-y-auto custom-scrollbar">
                 {templates.map((tpl, idx) => {
                   const theme = getTierTheme(tpl.name);
                   return (
                    <div key={tpl.id} className={`p-6 rounded-2xl border transition-all duration-300 flex items-center gap-6 ${tpl.selected ? 'bg-white/[0.03] border-opacity-40' : 'bg-white/5 border-white/5 opacity-50'}`} style={{ borderColor: tpl.selected ? theme.color : 'transparent' }}>
                      <input 
                        type="checkbox"
                        checked={tpl.selected}
                        onChange={() => {
                          const newTpl = [...templates];
                          newTpl[idx].selected = !newTpl[idx].selected;
                          setTemplates(newTpl);
                        }}
                        className="w-6 h-6 rounded-lg border-white/10 bg-black transition-all cursor-pointer"
                        style={{ color: theme.color }}
                      />
                      
                      <div className="flex-1 grid grid-cols-4 gap-6 items-center">
                        <div>
                          <p className="text-[8px] font-black text-gray-600 uppercase mb-1">Level Name</p>
                          <p className="text-sm font-black transition-all" style={{ color: tpl.selected ? theme.color : '#FFF' }}>{tpl.name}</p>
                        </div>
                        <div>
                          <p className="text-[8px] font-black text-gray-600 uppercase mb-1">Months</p>
                          <input 
                            type="number" 
                            value={tpl.duration}
                            onChange={(e) => {
                               const newTpl = [...templates];
                               newTpl[idx].duration = e.target.value;
                               setTemplates(newTpl);
                            }}
                            className="bg-transparent border-b border-white/10 w-full text-sm font-bold text-blue-400 focus:outline-none focus:border-blue-500"
                          />
                        </div>
                        <div>
                          <p className="text-[8px] font-black text-gray-600 uppercase mb-1">APY %</p>
                          <input 
                            type="number" 
                            value={tpl.apy}
                            onChange={(e) => {
                               const newTpl = [...templates];
                               newTpl[idx].apy = e.target.value;
                               setTemplates(newTpl);
                            }}
                            className="bg-transparent border-b border-white/10 w-full text-sm font-bold text-emerald-400 focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                        <div>
                          <p className="text-[8px] font-black text-gray-600 uppercase mb-1">Pool Cap</p>
                          <input 
                            type="number" 
                            value={tpl.maxPool}
                            onChange={(e) => {
                               const newTpl = [...templates];
                               newTpl[idx].maxPool = e.target.value;
                               setTemplates(newTpl);
                            }}
                            className="bg-transparent border-b border-white/10 w-full text-sm font-bold text-gray-300 focus:outline-none focus:border-white/30"
                          />
                        </div>
                      </div>
                    </div>
                  );
                 })}
              </div>

              <div className="p-8 bg-black/20 border-t border-white/5">
                <button 
                  onClick={handleAddTier}
                  disabled={isProcessing || templates.filter(t => t.selected).length === 0}
                  className="w-full bg-blue-600 hover:bg-blue-500 disabled:bg-white/5 disabled:text-gray-600 text-white font-black py-5 rounded-2xl text-[10px] uppercase tracking-[0.2em] shadow-2xl shadow-blue-600/20 transition-all flex items-center justify-center gap-4"
                >
                  {isProcessing ? "Deploying Selected Levels..." : <>Deploy {templates.filter(t => t.selected).length} Level{templates.filter(t => t.selected).length !== 1 ? 's' : ''} to blockchain</>}
                  {!isProcessing && <ArrowUpRight size={16} />}
                </button>
                <p className="text-[8px] text-gray-600 font-bold uppercase text-center mt-4 tracking-widest">Selected tiers will be authorized & funded as new staking paths</p>
              </div>
           </div>
        </div>
      )}
    </div>
  );
};

const StatCard = ({ title, value, unit, icon }) => (
  <div className="glass-panel p-6 border-l-4 border-white/5 hover:border-blue-500 transition-all group">
    <div className="flex justify-between items-start mb-2">
      <p className="text-[10px] text-gray-500 font-bold uppercase tracking-widest">{title}</p>
      <div className="p-2 bg-white/5 rounded-lg group-hover:scale-110 transition-transform">{icon}</div>
    </div>
    <div className="flex items-end gap-2">
      <h3 className="text-3xl font-display font-black text-white">{value}</h3>
      <span className="text-xs font-bold text-gray-500 mb-1.5">{unit}</span>
    </div>
  </div>
);

export default StakingPanel;
