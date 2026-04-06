import { useState, useEffect } from 'react';
import { ethers } from 'ethers';
import { LayoutDashboard, Wallet, Users, Flame, AlertTriangle, LogOut, Share2, ShieldCheck, Activity, Landmark, ShoppingBag, Megaphone, Coins, TrendingUp, X, CheckCircle2, AlertCircle, Info } from 'lucide-react';

import TokenABI from './EnsureInsuredToken.json';
import { getChainConfig, DEFAULT_CHAIN_ID, getEthereumProvider } from './multichain-config';



// Import Modular Panels
import DashboardPanel from './components/DashboardPanel';
import CrowdsalePanel from './components/CrowdsalePanel';
import VestingPanel from './components/VestingPanel';
import OpsPanel from './components/OpsPanel';
import ReferralPanel from './components/ReferralPanel';
import UpdatesManagementPanel from './components/UpdatesManagementPanel';
import TokenProposalsPanel from './components/TokenProposalsPanel';
import StakingPanel from './components/StakingPanel';

// New Panels to be created:
import InvestorPanel from './components/InvestorPanel';
import WhitelistPanel from './components/WhitelistPanel';
import SystemControlsPanel from './components/SystemControlsPanel';
import TreasuryPanel from './components/TreasuryPanel';
import LoginScreen from './components/LoginScreen';
import ActivityLogPanel from './components/ActivityLogPanel';
import SalesLogPanel from './components/SalesLogPanel';
import ProcessingOverlay from './components/ProcessingOverlay';

// Utilities
import { multicall3 } from './utils/multicall';
import { logAdminActivity } from './utils/logger';

// Helper: Admin Check
const checkIsAdmin = (address, addresses) => {
  if (!address || !addresses) return false;
  const admin = addresses.OWNER_ADDRESS || "";
  // Check if it's the admin, or another privileged role we might add later
  return address.toLowerCase() === admin.toLowerCase();
};

// Helper: Get Wallet Role
const getWalletRole = (address, addresses) => {
  if (!address || !addresses) return { label: "Unknown", color: "text-gray-400" };
  const lowerAddress = address.toLowerCase();
  const adminSafe = (addresses.ADMIN_SAFE || "").toLowerCase();
  const treasurySafe = (addresses.TREASURY_SAFE || "").toLowerCase();
  const opsWallet = (addresses.OPS_WALLET || "").toLowerCase();
  const pauserWallet = (addresses.PAUSER_WALLET || "").toLowerCase();
  const vestingOwner = (addresses.VESTING_OWNER || "").toLowerCase();

  if (lowerAddress === adminSafe) {
    return { label: "Admin Safe", color: "text-accent-gold" };
  }

  if (lowerAddress === treasurySafe) {
    return { label: "Treasury Safe", color: "text-green-400" };
  }

  if (lowerAddress === pauserWallet && pauserWallet) {
    return { label: "Pauser Wallet", color: "text-red-400" };
  }

  if (lowerAddress === vestingOwner && vestingOwner) {
    return { label: "HR / Vesting Wallet", color: "text-teal-400" };
  }

  if (lowerAddress === opsWallet && opsWallet) {
    return { label: "Ops Wallet", color: "text-accent-blue" };
  }

  if (lowerAddress === (addresses.OWNER_ADDRESS || "").toLowerCase()) {
    return { label: "Deployer Wallet", color: "text-gray-400" };
  }

  return { label: "Authorized Wallet", color: "text-accent-blue" };
};

const THEMES = {
  overview: { navBg: 'from-blue-500/20 to-transparent', text: 'text-blue-500', border: 'border-l-4 border-blue-500', shadow: 'shadow-[inset_4px_0_0_0_rgba(59,130,246,1)]' },
  crowd: { navBg: 'from-accent-gold/20 to-transparent', text: 'text-accent-gold', border: 'border-l-4 border-accent-gold', shadow: 'shadow-[inset_4px_0_0_0_rgba(255,204,64,1)]' },
  investors: { navBg: 'from-purple-500/20 to-transparent', text: 'text-purple-500', border: 'border-l-4 border-purple-500', shadow: 'shadow-[inset_4px_0_0_0_rgba(168,85,247,1)]' },
  whitelist: { navBg: 'from-emerald-500/20 to-transparent', text: 'text-emerald-500', border: 'border-l-4 border-emerald-500', shadow: 'shadow-[inset_4px_0_0_0_rgba(16,185,129,1)]' },
  vesting: { navBg: 'from-teal-500/20 to-transparent', text: 'text-teal-500', border: 'border-l-4 border-teal-500', shadow: 'shadow-[inset_4px_0_0_0_rgba(20,184,166,1)]' },
  ops: { navBg: 'from-orange-500/20 to-transparent', text: 'text-orange-500', border: 'border-l-4 border-orange-500', shadow: 'shadow-[inset_4px_0_0_0_rgba(249,115,22,1)]' },
  tokens: { navBg: 'from-indigo-500/20 to-transparent', text: 'text-indigo-400', border: 'border-l-4 border-indigo-400', shadow: 'shadow-[inset_4px_0_0_0_rgba(129,140,248,1)]' },
  updates: { navBg: 'from-cyan-500/20 to-transparent', text: 'text-cyan-400', border: 'border-l-4 border-cyan-400', shadow: 'shadow-[inset_4px_0_0_0_rgba(34,211,238,1)]' },
  referrals: { navBg: 'from-pink-500/20 to-transparent', text: 'text-pink-500', border: 'border-l-4 border-pink-500', shadow: 'shadow-[inset_4px_0_0_0_rgba(236,72,153,1)]' },
  treasury: { navBg: 'from-green-500/20 to-transparent', text: 'text-green-500', border: 'border-l-4 border-green-500', shadow: 'shadow-[inset_4px_0_0_0_rgba(34,197,94,1)]' },
  system: { navBg: 'from-red-500/30 to-orange-500/10', text: 'text-red-500', border: 'border-l-4 border-red-500', shadow: 'shadow-[inset_4px_0_0_0_rgba(239,68,68,1)]' },
  activity: { navBg: 'from-slate-400/20 to-transparent', text: 'text-slate-400', border: 'border-l-4 border-slate-400', shadow: 'shadow-[inset_4px_0_0_0_rgba(148,163,184,1)]' },
  sales: { navBg: 'from-accent-blue/20 to-transparent', text: 'text-accent-blue', border: 'border-l-4 border-accent-blue', shadow: 'shadow-[inset_4px_0_0_0_rgba(59,130,246,1)]' },
  staking: { navBg: 'from-blue-600/20 to-transparent', text: 'text-blue-400', border: 'border-l-4 border-blue-400', shadow: 'shadow-[inset_4px_0_0_0_rgba(59,130,246,1)]' }
};

function App() {
  const [account, setAccount] = useState(null);
  const [signer, setSigner] = useState(null);
  const [adminKey, setAdminKey] = useState(null);
  
  const [activeTab, setActiveTab] = useState("overview");
  const [status, setStatus] = useState("");
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  // Multi-Chain State — detect from MetaMask synchronously to avoid flash of wrong token
  const initialChainId = (() => {
    const eth = getEthereumProvider();
    if (eth?.chainId) {
      return Number(eth.chainId); // MetaMask returns hex string, Number() handles "0x..." correctly
    }
    return DEFAULT_CHAIN_ID;
  })();
  const initialConfig = getChainConfig(initialChainId);

  const [chainId, setChainId] = useState(initialChainId);
  const [addresses, setAddresses] = useState(initialConfig.addresses);
  const [nativeTokenSymbol, setNativeTokenSymbol] = useState(initialConfig.nativeToken);

  const [stats, setStats] = useState({ totalSupply: "0", crowdBalance: "0", vaultBalance: "0", myBalance: "0", rewardsBalance: "0" });
  const [notification, setNotification] = useState(null);
  
  // Graceful chain switching without page reload
  const [chainFlag, setChainFlag] = useState(0);

  const showNotification = (message, type = 'info') => {
    setNotification({ message, type });
    // Success and Info auto-dismiss after 12s. Danger and Warning stay for manual dismissal.
    if (type === 'success' || type === 'info') {
      setTimeout(() => setNotification(null), 12000);
    }
  };

  // --- 0. AUTO LOGOUT SECURITY (15 mins inactivity) ---
  useEffect(() => {
    let timeoutId;
    const resetTimer = () => {
      clearTimeout(timeoutId);
      if (account) {
        timeoutId = setTimeout(() => {
          handleDisconnect();
          showNotification("Session expired due to 15 minutes of inactivity.", "warning");
        }, 15 * 60 * 1000); // 15 mins
      }
    };

    const events = ['mousemove', 'keydown', 'scroll', 'mousedown', 'touchstart'];
    events.forEach(e => window.addEventListener(e, resetTimer));
    resetTimer(); // Initialize on mount

    return () => {
      clearTimeout(timeoutId);
      events.forEach(e => window.removeEventListener(e, resetTimer));
    };
  }, [account]);

  // --- 1. INITIAL SESSION CHECK ---
  useEffect(() => {
    // ★ IMMEDIATE CHAIN DETECTION — fixes the "POL/USD on Base" bug.
    // Without this, nativeTokenSymbol defaults to "POL" (DEFAULT_CHAIN_ID = 80002)
    // and stays wrong until setupSigner completes much later.
    const detectChainImmediately = async () => {
      const eth = getEthereumProvider();
      if (eth) {
        try {
          const hexChainId = await eth.request({ method: 'eth_chainId' });
          const detectedId = Number(hexChainId);
          const config = getChainConfig(detectedId);
          console.log(`[App] Immediate chain detect: ${detectedId} → ${config.nativeToken}`);
          setChainId(detectedId);
          setAddresses(config.addresses);
          setNativeTokenSymbol(config.nativeToken);
        } catch (e) {
          console.warn("[App] Immediate chain detection failed, using defaults", e);
        }
      }
    };
    detectChainImmediately();

    // Original logic for session check and event listeners
    const checkSession = async () => {
      const isLoggedIn = localStorage.getItem("eit_admin_login");
      const savedKey = localStorage.getItem("eit_admin_key");
      const eth = getEthereumProvider();
      if (isLoggedIn && savedKey && eth) {
        try {
          const accounts = await eth.request({ method: 'eth_accounts' });
          if (accounts.length > 0) {
            setAccount(accounts[0]);
            setAdminKey(savedKey);
          } else {
            handleDisconnect();
          }
        } catch (e) { console.error(e); }
      }
    };

    const handleChainSwitch = () => {
      console.log("[App] chainChanged detected. Reloading state instead of full page refresh.");
      setChainFlag(prev => prev + 1);
    };

    // Give extensions a moment to inject window.ethereum before attaching listeners
    setTimeout(() => {
      const liveEth = getEthereumProvider();
      if (liveEth) {
        liveEth.on('accountsChanged', (accounts) => {
          if (accounts && accounts.length > 0) {
            setAccount(accounts[0]);
            localStorage.setItem("eit_admin_login", "true");
          } else {
            handleDisconnect();
          }
        });
        liveEth.on('chainChanged', handleChainSwitch);
      }
      
      // Fallback: Also listen on the global proxy just in case TronLink swallows the local event
      if (typeof window !== 'undefined' && window.ethereum && window.ethereum !== liveEth) {
         window.ethereum.on('chainChanged', handleChainSwitch);
      }
    }, 500);

    checkSession();
  }, []);

  // --- 1.5. FOOLPROOF NETWORK POLLING ---
  // When multiple wallets are installed, the 'chainChanged' event is frequently swallowed.
  // We poll eth_chainId directly every 1.5s as a failsafe to guarantee the UI updates.
  // CRITICAL: We MUST evaluate getEthereumProvider() inside the loop. If the UI renders 
  // before the wallet extension finishes injecting the script, we don't want to permanently die.
  useEffect(() => {
    const pollInterval = setInterval(async () => {
      const liveEth = getEthereumProvider();
      if (!liveEth) return; // Keep ticking until it injects

      try {
        const hexChain = await liveEth.request({ method: 'eth_chainId' });
        const currentId = Number(hexChain);
        
        setChainId(prevId => {
          if (prevId !== currentId && prevId !== DEFAULT_CHAIN_ID) {
            console.log(`[App-Poll] Hot swap detected: ${prevId} -> ${currentId}`);
            setChainFlag(f => f + 1);
            return currentId;
          }
          return prevId; // No change
        });
      } catch (e) {
         // ignore
      }
    }, 1500);

    return () => clearInterval(pollInterval);
  }, []);

  // --- 2. CHAIN REACTION (Account -> Signer & Network Detection) ---
  useEffect(() => {
    const setupSigner = async () => {
      const eth = getEthereumProvider();
      if (account && eth) {
        try {
          // Passing 'any' allows ethers v6 to smoothly hot-swap networks without throwing an exception.
          const provider = new ethers.BrowserProvider(eth, "any");
          const s = await provider.getSigner();

          // Detect Network BEFORE setting signer — ensures all state updates
          // (signer, chainId, addresses, nativeTokenSymbol) are batched in one tick.
          // Previously, setSigner was called before getNetwork(), causing an
          // intermediate render where CrowdsalePanel received a new signer
          // but the stale default nativeTokenSymbol ("POL").
          const network = await provider.getNetwork();
          const id = Number(network.chainId);
          const config = getChainConfig(id);
          
          console.log(`[App] Network Detected: ${id} (${config.name}), Native: ${config.nativeToken}`);

          // All state updates in the same synchronous block = single batched render
          setChainId(id);
          setAddresses(config.addresses);
          setNativeTokenSymbol(config.nativeToken);
          setSigner(s);

        } catch (e) { 
          console.error("Signer/Network setup failed", e); 
          // Fallback to default config on error
          const devConfig = getChainConfig(DEFAULT_CHAIN_ID);
          setAddresses(devConfig.addresses);
          setNativeTokenSymbol(devConfig.nativeToken);
        }
      }
    };
    setupSigner();
  }, [account, chainFlag]);

  // --- 3. CHAIN REACTION (Signer -> Data) ---
  useEffect(() => {
    if (signer) loadStats(signer);
  }, [signer]);

  // --- 3b. STATUS AUTO-CLEAR ---
  useEffect(() => {
    // Clear status immediately when switching tabs
    setStatus("");
  }, [activeTab]);

  useEffect(() => {
    // If there is a status and it handles a success/info state (not explicitly an error)
    if (status && !status.includes("Error") && !status.includes("Failed") && !status.includes("Cancelled")) {
      const timer = setTimeout(() => {
        setStatus(""); // Revert back to SYSTEM SECURE & READY
      }, 4000); // 4 seconds delay
      return () => clearTimeout(timer);
    }
  }, [status]);

  // --- 4. ACTIONS ---
  const connectWallet = async (key) => {
    setIsLoading(true);
    setStatus("");
    const eth = getEthereumProvider();
    if (!eth) {
      showNotification("MetaMask is required to access the admin panel.", "danger");
      setIsLoading(false);
      return;
    }

    try {
      const accounts = await eth.request({ method: 'eth_requestAccounts' });
      setAccount(accounts[0]);
      setAdminKey(key);
      localStorage.setItem("eit_admin_login", "true");
      localStorage.setItem("eit_admin_key", key);
      showNotification("Staking Admin Session Initialized", "success");
    } catch (error) {
      console.error(error);
      if (error.code === -32002) showNotification("MetaMask connection is pending. Please check the extension.", "warning");
    } finally {
      setIsLoading(false);
    }
  };

  const handleDisconnect = async () => {
    if (account && adminKey) {
      await logAdminActivity(account, "LOGOUT", "Admin logged out of the dashboard", "INFO", null, null, null, adminKey);
    }
    try { const eth = getEthereumProvider(); if (eth) await eth.request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] }); } catch (e) { }
    setAccount(null);
    setSigner(null);
    setAdminKey(null);
    localStorage.removeItem("eit_admin_login");
    localStorage.removeItem("eit_admin_key");
    setStats({ totalSupply: "0", crowdBalance: "0", vaultBalance: "0", myBalance: "0" });
    setStatus("Logged Out.");
  };

  const loadStats = async (s) => {
    try {
      const tokenAddress = addresses.EIT;
      const tInterface = new ethers.Interface(TokenABI.abi);
      const userAddress = await s.getAddress();

      // ✅ Robust Address Validation (Claude's fix pattern)
      const safeAddr = (addr) => {
        try {
          return (addr && typeof addr === 'string' && addr.length === 42) ? ethers.getAddress(addr) : ethers.ZeroAddress;
        } catch { return ethers.ZeroAddress; }
      };

      // Bundle all 5 separate RPC calls into a single Multicall3 execution
      const calls = [
        {
          target: safeAddr(tokenAddress),
          encode: () => tInterface.encodeFunctionData("totalSupply", []),
          decode: (data) => tInterface.decodeFunctionResult("totalSupply", data)[0]
        },
        {
          target: safeAddr(tokenAddress),
          encode: () => tInterface.encodeFunctionData("balanceOf", [safeAddr(addresses.CROWDSALE)]),
          decode: (data) => tInterface.decodeFunctionResult("balanceOf", data)[0]
        },
        {
          target: safeAddr(tokenAddress),
          encode: () => tInterface.encodeFunctionData("balanceOf", [safeAddr(addresses.VESTING_VAULT)]),
          decode: (data) => tInterface.decodeFunctionResult("balanceOf", data)[0]
        },
        {
          target: safeAddr(tokenAddress),
          encode: () => tInterface.encodeFunctionData("balanceOf", [safeAddr(userAddress)]),
          decode: (data) => tInterface.decodeFunctionResult("balanceOf", data)[0]
        },
        {
          target: safeAddr(tokenAddress),
          encode: () => tInterface.encodeFunctionData("balanceOf", [safeAddr(addresses.DISTRIBUTOR)]),
          decode: (data) => tInterface.decodeFunctionResult("balanceOf", data)[0]
        }
      ];

      // Safe Multicall Implementation
      const [supply, crowdBal, vaultBal, myBal, rewardsBal] = await multicall3(s, calls).catch(err => {
        console.error("Critical Multicall Failure in App.jsx:", err);
        return [0n, 0n, 0n, 0n, 0n]; // Graceful fallback
      });

      setStats({
        totalSupply: ethers.formatEther(supply || 0n),
        crowdBalance: ethers.formatEther(crowdBal || 0n),
        vaultBalance: ethers.formatEther(vaultBal || 0n),
        myBalance: ethers.formatEther(myBal || 0n),
        rewardsBalance: ethers.formatEther(rewardsBal || 0n)
      });

    } catch (e) {
      console.error("Error loading data:", e);
      setStatus("Error loading blockchain data");
    }
  };

  // --- 5. RENDER LOGIC ---

  if (!account) return (
    <>
      {notification && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 pointer-events-none" style={{animation: 'fadeIn 0.3s ease'}}>
          <div className={`bg-[#0F0F13]/95 border px-10 py-6 rounded-[32px] flex items-center gap-5 shadow-2xl backdrop-blur-3xl pointer-events-auto relative max-w-md w-full transition-all duration-500 ${
            notification.type === 'success' ? 'border-emerald-500/30 text-emerald-400' :
            notification.type === 'warning' ? 'border-amber-500/30 text-amber-500' :
            notification.type === 'danger' ? 'border-red-500/30 text-red-500' :
            'border-purple-500/30 text-purple-400'
          }`}>
            <div className="flex flex-col flex-1">
              <span className="text-[10px] font-black uppercase tracking-[0.3em] opacity-50 mb-1">{notification.type}</span>
              <span className="text-sm font-bold leading-relaxed text-white/90">{notification.message}</span>
            </div>
            <button onClick={() => setNotification(null)} className="absolute top-4 right-4 p-2 hover:bg-white/5 rounded-full transition-colors text-white/20 hover:text-white">✕</button>
          </div>
        </div>
      )}
      <LoginScreen onLogin={connectWallet} isLoading={isLoading} showNotification={showNotification} />
    </>
  );

  if (!checkIsAdmin(account, addresses)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-black">
        <div className="glass-panel p-10 text-center max-w-md w-full">
          <AlertTriangle size={60} className="text-accent-pink mx-auto mb-4 animate-pulse" />
          <h1 className="text-3xl font-display font-bold text-accent-pink mb-2">ACCESS DENIED</h1>
          <p className="text-gray-400">This wallet is not authorized.</p>
          <div className="mt-6 p-3 bg-black/30 rounded-lg text-xs font-mono text-gray-400 border border-white/5 break-all">
            <div>User: {account}</div>
          </div>
          <button onClick={handleDisconnect} className="mt-8 bg-white/10 hover:bg-white/20 border border-white/10 text-white px-6 py-2 rounded-lg transition w-full font-bold">
            Disconnect
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full bg-black font-sans text-white overflow-hidden">

      {/* MOBILE OVERLAY */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[90] md:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* SIDEBAR */}
      <div className={`
        fixed md:relative z-[100] md:z-20
        w-72 md:w-64 h-[calc(100%-1rem)] md:h-auto
        transition-all duration-300 ease-apple-in-out
        ${isMobileMenuOpen ? 'left-2' : '-left-80 md:left-0'}
        glass-panel border-r border-white/5 flex flex-col p-4 m-2 rounded-2xl
      `}>
        <div className="flex justify-between items-center md:block mb-8 text-center pt-2">
          <div className="flex items-center gap-3 md:block">
            <div className="w-12 h-12 md:w-16 md:h-16 mx-auto mb-1 md:mb-3 flex items-center justify-center">
              <img src="/abm_logo.png" alt="ABM Logo" className="w-full h-full object-contain drop-shadow-md" />
            </div>
            <div className="text-left md:text-center">
              <h1 className="text-lg md:text-xl font-bold text-white tracking-wide">EIT ADMIN</h1>
              <p className="text-[9px] md:text-[10px] text-gray-400 uppercase tracking-widest mt-0.5 font-bold">Command Center</p>
            </div>
          </div>
          <button 
            onClick={() => setIsMobileMenuOpen(false)}
            className="md:hidden p-2 hover:bg-white/5 rounded-full text-white/40 hover:text-white transition-colors"
          >
            <X size={24} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto pr-2 -mr-2 space-y-1">
          <NavButton tabId="overview" label="Dashboard" icon={<LayoutDashboard size={18} />} active={activeTab === "overview"} onClick={() => { setActiveTab("overview"); setIsMobileMenuOpen(false); }} />
          <NavButton tabId="crowd" label="Crowdsale" icon={<Wallet size={18} />} active={activeTab === "crowd"} onClick={() => { setActiveTab("crowd"); setIsMobileMenuOpen(false); }} />
          <NavButton tabId="investors" label="Investors" icon={<Users size={18} />} active={activeTab === "investors"} onClick={() => { setActiveTab("investors"); setIsMobileMenuOpen(false); }} />
          <NavButton tabId="whitelist" label="Whitelist" icon={<ShieldCheck size={18} />} active={activeTab === "whitelist"} onClick={() => { setActiveTab("whitelist"); setIsMobileMenuOpen(false); }} />
          <NavButton tabId="vesting" label="Vesting / HR" icon={<Users size={18} />} active={activeTab === "vesting"} onClick={() => { setActiveTab("vesting"); setIsMobileMenuOpen(false); }} />
          <NavButton tabId="ops" label="Ops / Burn" icon={<Flame size={18} />} active={activeTab === "ops"} onClick={() => { setActiveTab("ops"); setIsMobileMenuOpen(false); }} />
          <NavButton tabId="tokens" label="Token Matrix" icon={<Coins size={18} />} active={activeTab === "tokens"} onClick={() => { setActiveTab("tokens"); setIsMobileMenuOpen(false); }} />
          <NavButton tabId="updates" label="Updates" icon={<Megaphone size={18} />} active={activeTab === "updates"} onClick={() => { setActiveTab("updates"); setIsMobileMenuOpen(false); }} />
          <NavButton tabId="referrals" label="Referrals" icon={<Share2 size={18} />} active={activeTab === "referrals"} onClick={() => { setActiveTab("referrals"); setIsMobileMenuOpen(false); }} />
          <NavButton tabId="treasury" label="Treasury" icon={<Landmark size={18} />} active={activeTab === "treasury"} onClick={() => { setActiveTab("treasury"); setIsMobileMenuOpen(false); }} />
          <NavButton tabId="staking" label="Staking Control" icon={<TrendingUp size={18} />} active={activeTab === "staking"} onClick={() => { setActiveTab("staking"); setIsMobileMenuOpen(false); }} />

          <div className="my-4 border-t border-white/10"></div>
          <RedBlinkingNavButton tabId="system" label="System" icon={<AlertTriangle size={18} />} active={activeTab === "system"} onClick={() => { setActiveTab("system"); setIsMobileMenuOpen(false); }} />
          {checkIsAdmin(account, addresses) && (
            <>
              <NavButton tabId="activity" label="Activity Log" icon={<Activity size={18} />} active={activeTab === "activity"} onClick={() => { setActiveTab("activity"); setIsMobileMenuOpen(false); }} />
              <NavButton tabId="sales" label="Sales Log" icon={<ShoppingBag size={18} />} active={activeTab === "sales"} onClick={() => { setActiveTab("sales"); setIsMobileMenuOpen(false); }} />
            </>
          )}
        </div>

      </div>

      {/* MAIN CONTENT */}
      {notification && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 pointer-events-none animate-in fade-in zoom-in duration-300">
          <div className={`bg-[#0F0F13]/95 border px-10 py-6 rounded-[32px] flex items-center gap-5 shadow-2xl backdrop-blur-3xl pointer-events-auto relative max-w-md w-full transition-all duration-500 ${
            notification.type === 'success' ? 'border-emerald-500/30 text-emerald-400 shadow-emerald-500/10' :
            notification.type === 'warning' ? 'border-amber-500/30 text-amber-500 shadow-amber-500/10' :
            notification.type === 'danger' ? 'border-red-500/30 text-red-500 shadow-red-500/10' :
            'border-purple-500/30 text-purple-400 shadow-purple-500/10'
          }`}>
            <div className={`p-3 rounded-2xl ${
              notification.type === 'success' ? 'bg-emerald-500/10' :
              notification.type === 'warning' ? 'bg-amber-500/10' :
              notification.type === 'danger' ? 'bg-red-500/10' :
              'bg-purple-500/10'
            }`}>
              {notification.type === 'success' ? <CheckCircle2 size={24} /> :
               notification.type === 'warning' ? <AlertTriangle size={24} /> :
               notification.type === 'danger' ? <AlertCircle size={24} /> :
               <Info size={24} />}
            </div>
            <div className="flex flex-col flex-1">
              <span className="text-[10px] font-black uppercase tracking-[0.3em] opacity-50 mb-1">
                {notification.type}
              </span>
              <span className="text-sm font-bold leading-relaxed text-white/90">
                {notification.message}
              </span>
            </div>
            <button 
              onClick={() => setNotification(null)} 
              className="absolute top-4 right-4 p-2 hover:bg-white/5 rounded-full transition-colors text-white/20 hover:text-white"
            >
              <X size={18} />
            </button>
          </div>
        </div>
      )}
      <div className="flex-1 p-4 md:p-8 overflow-y-auto w-full relative z-0">

        {/* HEADER / TOOLBAR */}
        <div className={`glass-panel p-4 md:p-5 mb-8 flex flex-col lg:flex-row justify-between lg:items-center gap-6 transition-all duration-300 ${THEMES[activeTab]?.border || ''} ${THEMES[activeTab]?.shadow || ''}`}>
          <div className="flex items-center justify-between lg:justify-start gap-4">
            <button 
              onClick={() => setIsMobileMenuOpen(true)}
              className="md:hidden p-2 hover:bg-white/5 rounded-xl text-white/60 hover:text-white transition-colors"
            >
              <LayoutDashboard size={24} />
            </button>
            <div className="flex flex-col gap-1 pr-2">
              <h2 className="text-xl md:text-2xl font-semibold text-white flex items-center gap-3">
                {activeTab === "overview" && <LayoutDashboard className={THEMES.overview.text} size={24} />}
                {activeTab === "crowd" && <Wallet className={THEMES.crowd.text} size={24} />}
                {activeTab === "investors" && <Users className={THEMES.investors.text} size={24} />}
                {activeTab === "whitelist" && <ShieldCheck className={THEMES.whitelist.text} size={24} />}
                {activeTab === "vesting" && <Users className={THEMES.vesting.text} size={24} />}
                {activeTab === "ops" && <Flame className={THEMES.ops.text} size={24} />}
                {activeTab === "tokens" && <Coins className={THEMES.tokens.text} size={24} />}
                {activeTab === "updates" && <Megaphone className={THEMES.updates.text} size={24} />}
                {activeTab === "referrals" && <Share2 className={THEMES.referrals.text} size={24} />}
                {activeTab === "treasury" && <Landmark className={THEMES.treasury.text} size={24} />}
                {activeTab === "staking" && <TrendingUp className={THEMES.staking.text} size={24} />}
                {activeTab === "system" && <AlertTriangle className={THEMES.system.text} size={24} />}
                {activeTab === "activity" && <Activity className={THEMES.activity.text} size={24} />}
                {activeTab === "sales" && <ShoppingBag className={THEMES.sales.text} size={24} />}
                <span className="ml-1 tracking-wide">{activeTab.toUpperCase().replace("_", " ")}</span>
              </h2>
              <div className={`w-fit font-mono text-[9px] md:text-[10px] font-bold px-3 py-1 rounded-md backdrop-blur-md border transition-colors duration-300
                ${status.includes("Error") || status.includes("Failed") || status.includes("Cancelled")
                  ? "bg-accent-pink/10 text-accent-pink border-accent-pink/30 shadow-[0_0_10px_rgba(255,66,103,0.2)]"
                  : status
                    ? "bg-green-500/10 text-green-400 border-green-500/30 shadow-[0_0_10px_rgba(34,197,94,0.2)]"
                    : "bg-green-500/10 text-green-500 border-green-500/20 animate-heartbeat"
                }`}>
                {status || "SYSTEM SECURE & READY"}
              </div>
            </div>
          </div>

          {/* WALLET SECTION (MOVED FROM SIDEBAR) */}
          <div className="flex items-center gap-4 sm:gap-8 justify-between sm:justify-end">
            <div className="flex items-center gap-3 md:gap-4 bg-white/5 px-4 md:px-6 py-3 rounded-2xl border border-white/10 backdrop-blur-xl group transition-all duration-300 hover:bg-white/10 hover:border-white/20 flex-1 sm:flex-initial">
              <div className="flex flex-col items-end">
                <div className="flex items-center gap-2 md:gap-3 mb-1">
                  <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 bg-green-400 rounded-full shadow-[0_0_8px_rgba(74,222,128,0.8)] animate-pulse"></div>
                    <span className="text-[10px] font-black text-green-400 uppercase tracking-[0.2em]">Online</span>
                  </div>
                  <span className={`text-[10px] font-black tracking-widest px-2 py-0.5 rounded bg-white/10 border border-white/5 uppercase ${getWalletRole(account, addresses).color}`}>
                    {getWalletRole(account, addresses).label}
                  </span>
                </div>
                <div className="text-[13px] text-white font-mono font-bold tracking-widest flex items-center gap-2">
                  <span className="text-gray-500">ADDR:</span>
                  {account.substring(0, 10)}...{account.slice(-8)}
                </div>
              </div>
              
              <div className="w-px h-10 bg-white/10"></div>
              
              <button
                onClick={handleDisconnect}
                className="group flex flex-col items-center justify-center gap-1 text-red-500/70 hover:text-red-500 transition-all duration-300"
                title="Secure Logout"
              >
                <div className="p-2.5 bg-red-500/10 rounded-xl group-hover:bg-red-500 group-hover:text-white transition-all border border-red-500/20">
                  <LogOut size={18} />
                </div>
                <span className="text-[9px] font-black uppercase tracking-tighter opacity-0 group-hover:opacity-100 transition-opacity">Logout</span>
              </button>
            </div>
          </div>
        </div>

        <div className="animate-fade-in relative z-10">
          {activeTab === "overview" && <DashboardPanel stats={stats} adminKey={adminKey} account={account} addresses={addresses} connectedChainId={chainId} showNotification={showNotification} />}
          {activeTab === "crowd" && <CrowdsalePanel signer={signer} addresses={addresses} nativeTokenSymbol={nativeTokenSymbol} connectedChainId={chainId} setStatus={setStatus} isProcessing={isProcessing} setIsProcessing={setIsProcessing} adminKey={adminKey} showNotification={showNotification} />}
          {activeTab === "vesting" && <VestingPanel signer={signer} contractAddresses={addresses} setStatus={setStatus} isProcessing={isProcessing} setIsProcessing={setIsProcessing} adminKey={adminKey} showNotification={showNotification} />}
          {activeTab === "ops" && <OpsPanel signer={signer} addresses={addresses} setStatus={setStatus} isProcessing={isProcessing} setIsProcessing={setIsProcessing} adminKey={adminKey} showNotification={showNotification} />}
          {activeTab === "tokens" && <TokenProposalsPanel signer={signer} addresses={addresses} nativeTokenSymbol={nativeTokenSymbol} connectedChainId={chainId} setStatus={setStatus} isProcessing={isProcessing} setIsProcessing={setIsProcessing} adminKey={adminKey} showNotification={showNotification} />}
          {activeTab === "updates" && <UpdatesManagementPanel adminKey={adminKey} setStatus={setStatus} showNotification={showNotification} />}
          {activeTab === "referrals" && <ReferralPanel signer={signer} addresses={addresses} setStatus={setStatus} isProcessing={isProcessing} setIsProcessing={setIsProcessing} adminKey={adminKey} showNotification={showNotification} />}
          {activeTab === "treasury" && <TreasuryPanel signer={signer} addresses={addresses} setStatus={setStatus} isProcessing={isProcessing} setIsProcessing={setIsProcessing} adminKey={adminKey} showNotification={showNotification} />}
          {activeTab === "staking" && <StakingPanel signer={signer} addresses={addresses} setStatus={setStatus} isProcessing={isProcessing} setIsProcessing={setIsProcessing} adminKey={adminKey} showNotification={showNotification} />}

          {activeTab === "investors" && <InvestorPanel signer={signer} addresses={addresses} setStatus={setStatus} isProcessing={isProcessing} setIsProcessing={setIsProcessing} adminKey={adminKey} showNotification={showNotification} />}
          {activeTab === "whitelist" && <WhitelistPanel signer={signer} addresses={addresses} setStatus={setStatus} isProcessing={isProcessing} setIsProcessing={setIsProcessing} adminKey={adminKey} showNotification={showNotification} />}
          {activeTab === "system" && <SystemControlsPanel signer={signer} addresses={addresses} setStatus={setStatus} isProcessing={isProcessing} setIsProcessing={setIsProcessing} adminKey={adminKey} showNotification={showNotification} />}
          {activeTab === "activity" && <ActivityLogPanel signer={signer} addresses={addresses} setStatus={setStatus} isProcessing={isProcessing} setIsProcessing={setIsProcessing} adminKey={adminKey} showNotification={showNotification} />}
          {activeTab === "sales" && <SalesLogPanel signer={signer} addresses={addresses} setStatus={setStatus} isProcessing={isProcessing} setIsProcessing={setIsProcessing} adminKey={adminKey} showNotification={showNotification} />}
        </div>

      </div>

      <ProcessingOverlay 
        isOpen={isProcessing} 
        status={status} 
        message={status || "SYSTEM PROCESSING..."} 
      />
    </div>
  );
}

const NavButton = ({ tabId, icon, label, active, onClick }) => {
  const theme = THEMES[tabId] || THEMES.overview;
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-300 font-bold tracking-wide relative max-w-full overflow-hidden
        ${active
          ? `bg-gradient-to-r ${theme.navBg} ${theme.text} ${theme.border} ${theme.shadow}`
          : 'text-gray-400 hover:bg-white/5 hover:text-white border-l-4 border-transparent pl-5 hover:pl-6'
        }`}
    >
      <div className={`transition-transform duration-300 ${active ? 'scale-110' : ''}`}>
        {icon}
      </div>
      <span className="truncate">{label}</span>
    </button>
  );
};

const RedBlinkingNavButton = ({ tabId, icon, label, active, onClick }) => {
  const theme = THEMES.system;
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-300 font-bold tracking-wide relative max-w-full overflow-hidden
        ${active
          ? `bg-gradient-to-r ${theme.navBg} ${theme.text} ${theme.border} ${theme.shadow}`
          : 'text-orange-400 hover:bg-red-500/10 hover:text-red-400 border-l-4 border-transparent pl-5 hover:pl-6 animate-pulse'
        }`}
    >
      <div className={`transition-transform duration-300 ${active ? 'scale-110' : ''}`}>
        {icon}
      </div>
      <span className="truncate">{label}</span>
    </button>
  );
};

export default App;
