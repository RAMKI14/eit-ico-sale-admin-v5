import React, { useState, useEffect } from 'react';
import { Landmark, ArrowUpRight, DollarSign, Wallet, RefreshCw, AlertTriangle, X, History, ExternalLink, LifeBuoy, ShieldAlert, Zap } from 'lucide-react';
import { ethers } from 'ethers';
import { multicall3, MULTICALL3_ADDRESS } from '../utils/multicall';
import { logAdminActivity } from '../utils/logger';
import CrowdsaleABI from '../EITCrowdsale.json';
import DistributorABI from '../EITDistributor.json';
import SafeProposalModal from './SafeProposalModal';
import { createSafeProposal, getSafeExecutionLabel, isSafeControlledMode } from '../utils/safeExecution';
import TokenABI from '../EnsureInsuredToken.json';
import { getChainConfig, getEthereumProvider } from '../multichain-config';
const TreasuryPanel = ({ signer, addresses, setStatus, isProcessing, setIsProcessing, adminKey, showNotification }) => {
    const [nativeTokenSymbol, setNativeTokenSymbol] = useState("Asset");
    const [currentChainId, setCurrentChainId] = useState(null);

    const getAdjustedGasSettings = async () => {
        if (!signer?.provider) return {};
        try {
            const network = await signer.provider.getNetwork();
            const chainId = Number(network.chainId);
            const feeData = await signer.provider.getFeeData();
            
            // Polygon Amoy (80002) and Mainnet (137) often require a minimum of 30 Gwei
            const isPolygon = chainId === 80002 || chainId === 137;
            
            if (isPolygon) {
                const minGwei = ethers.parseUnits("30", "gwei");
                
                // If the network suggests higher than 30, use current. Otherwise, force 30.
                const maxPriorityFee = feeData.maxPriorityFeePerGas && feeData.maxPriorityFeePerGas > minGwei 
                    ? feeData.maxPriorityFeePerGas 
                    : minGwei;
                
                const maxFee = feeData.maxFeePerGas && feeData.maxFeePerGas > minGwei 
                    ? feeData.maxFeePerGas 
                    : minGwei;

                return {
                    maxPriorityFeePerGas: maxPriorityFee,
                    maxFeePerGas: maxFee
                };
            }
            return {}; // Use defaults for other chains
        } catch (e) {
            console.warn("Gas estimation refinement failed:", e);
            return {};
        }
    };

    useEffect(() => {
        const detect = async () => {
            if (signer?.provider) {
                try {
                    const network = await signer.provider.getNetwork();
                    const chainId = Number(network.chainId);
                    setCurrentChainId(chainId);
                    setNativeTokenSymbol(getChainConfig(chainId).nativeToken);
                    return;
                } catch (e) {}
            }
            const eth = getEthereumProvider();
            if (eth) {
                try {
                    const hexId = await eth.request({ method: 'eth_chainId' });
                    setNativeTokenSymbol(getChainConfig(Number(hexId)).nativeToken);
                } catch (e) {}
            }
        };
        detect();
    }, [signer]);

    // State for Emergency Withdraw
    const [emergencyTokenAddress, setEmergencyTokenAddress] = useState("");
    const [emergencyAmount, setEmergencyAmount] = useState("");
    const [transferAmount, setTransferAmount] = useState("");
    const [transferRecipient, setTransferRecipient] = useState("");
    const [transferToken, setTransferToken] = useState("");

    // State for Bucket Refill
    const [refillTargetChain, setRefillTargetChain] = useState(""); // "Base" or "Arbitrum"
    const [refillAmount, setRefillAmount] = useState("");
    const [refillQuote, setRefillQuote] = useState(null);
    const [isQuoting, setIsQuoting] = useState(false);
    const [refillError, setRefillError] = useState("");
    const [isSwitching, setIsSwitching] = useState(false);
    
    const handleSwitchToPolygon = async () => {
        if (!window.ethereum) return;
        setIsSwitching(true);
        try {
            const polygonAmoyId = "0x13882"; // 80002
            await window.ethereum.request({
                method: 'wallet_switchEthereumChain',
                params: [{ chainId: polygonAmoyId }],
            });
        } catch (switchError) {
            // This error code indicates that the chain has not been added to MetaMask.
            if (switchError.code === 4902) {
                try {
                    await window.ethereum.request({
                        method: 'wallet_addEthereumChain',
                        params: [
                            {
                                chainId: '0x13882',
                                chainName: 'Polygon Amoy Testnet',
                                nativeCurrency: { name: 'POL', symbol: 'POL', decimals: 18 },
                                rpcUrls: ['https://rpc-amoy.polygon.technology'],
                                blockExplorerUrls: ['https://amoy.polygonscan.com/'],
                            },
                        ],
                    });
                } catch (addError) {
                    console.error(addError);
                }
            }
        } finally {
            setIsSwitching(false);
        }
    };
    
    const CHAIN_EIDS = {
        "Base": 40245,
        "Arbitrum": 40231
    };

    const TARGET_CROWDSALES = {
        "Base": "0xdCBFd70a8bB2Eb3Ed4F4b7133d3b822b5793F53B",
        "Arbitrum": "0xdCBFd70a8bB2Eb3Ed4F4b7133d3b822b5793F53B"
    };

    // LayerZero V2 extraOptions — built to match OptionsBuilder.addExecutorLzReceiveOption(250000, 0)
    // Format: TYPE_3(0003) + WorkerID(01) + SubOptionLen(0011=17) + LzReceive(01) + uint128 gas
    const buildLzOptions = (gasLimit = 250000) => {
        const gasHex = BigInt(gasLimit).toString(16).padStart(32, '0'); // uint128
        return '0x0003' + '01' + '0011' + '01' + gasHex;
    };
    const LZ_OPTIONS = buildLzOptions(250000); // 250k gas limit

    // Modal State
    const [modalConfig, setModalConfig] = useState({
        isOpen: false,
        title: "",
        amount: "",
        destination: "",
        onConfirm: null
    });
    const [safeProposalConfig, setSafeProposalConfig] = useState({
        isOpen: false,
        title: "",
        proposals: []
    });

    // Treasury Balances State
    const [balances, setBalances] = useState({
        eth: "0.0000",
        usdt: "0.00",
        usdc: "0.00"
    });
    const [isLoadingBalances, setIsLoadingBalances] = useState(false);
    const safeMode = isSafeControlledMode(addresses);
    const adminSafeAddress = addresses.ADMIN_SAFE || "";
    const treasurySafeAddress = addresses.TREASURY_SAFE || "";
    const distributorOwnerAddress = addresses.DISTRIBUTOR_OWNER || treasurySafeAddress;

    // Withdrawal History Audit State
    const [withdrawalHistory, setWithdrawalHistory] = useState([
        {
            id: "tx-mock-1",
            date: new Date(Date.now() - 86400000 * 2).toLocaleString(),
            initiatedBy: "Treasury Safe Signer",
            type: "Stablecoin Withdrawal",
            asset: "USDT",
            amount: "50,000",
            recipient: "0x8920...3Fa4",
            txHash: "0x1a2b3c4d5e6f7g8h9i0j",
            status: "Confirmed"
        },
        {
            id: "tx-mock-2",
            date: new Date(Date.now() - 86400000 * 5).toLocaleString(),
            initiatedBy: "System Owner",
            type: "POL Withdrawal",
            asset: "POL",
            amount: "15.5",
            recipient: "0xAdmin...Vault",
            txHash: "0x9z8y7x6w5v4u3t2s1r0q",
            status: "Confirmed"
        }
    ]);

    const ERC20_ABI = [
        "function balanceOf(address) view returns (uint256)",
        "function transfer(address to, uint amount) returns (bool)"
    ];

    const queueSafeProposal = async (title, proposals, details) => {
        setSafeProposalConfig({
            isOpen: true,
            title,
            proposals,
        });
        setStatus(`${title} prepared for Safe approval`);
        if (signer) {
            await logAdminActivity(
                await signer.getAddress(),
                "CREATE_SAFE_PROPOSAL",
                details,
                "INFO",
                null, null,
                null,
                adminKey
            );
        }
    };

    const getTokenTransferConfig = () => {
        const safeAddr = (addr) => (addr && typeof addr === 'string' && addr.startsWith('0x')) ? addr : ethers.ZeroAddress;
        if (transferToken === "EIT") return { tokenAddress: safeAddr(addresses.EIT), decimals: 18 };
        if (transferToken === "USDT") return { tokenAddress: safeAddr(addresses.USDT), decimals: 6 };
        if (transferToken === "USDC") return { tokenAddress: safeAddr(addresses.USDC || addresses.USDT), decimals: 6 };
        return null;
    };

    const fetchTreasuryBalances = async () => {
        if (!signer) return;
        setIsLoadingBalances(true);
        setStatus(safeMode ? "Fetching connected signer balances (reference only)..." : "Fetching connected signer balances...");
        try {
            const provider = signer.provider || new ethers.BrowserProvider(window.ethereum);
            const erc20Interface = new ethers.Interface(ERC20_ABI);
            const walletAddress = await signer.getAddress();

            // 1. ETH Balance
            let ethBal = 0n;
            try {
                ethBal = await provider.getBalance(walletAddress);
            } catch (e) { console.error("ETH fetch failed:", e); }

            // 2. USDT Balance
            let usdtBal = 0n;
            if (addresses.USDT && typeof addresses.USDT === 'string' && addresses.USDT.startsWith('0x') && addresses.USDT !== ethers.ZeroAddress) {
                try {
                    const usdtAddr = addresses.USDT; // Already validated in if condition
                    const token = new ethers.Contract(usdtAddr, ERC20_ABI, provider);
                    usdtBal = await token.balanceOf(walletAddress);
                } catch (e) { console.error("USDT fetch failed:", e); }
            }

            // 3. USDC Balance
            let usdcBal = 0n;
            const usdcAddr = addresses.USDC && typeof addresses.USDC === 'string' && addresses.USDC.startsWith('0x') ? addresses.USDC : (addresses.USDT && typeof addresses.USDT === 'string' && addresses.USDT.startsWith('0x') ? addresses.USDT : null);
            if (usdcAddr && usdcAddr !== ethers.ZeroAddress) {
                try {
                    const token = new ethers.Contract(usdcAddr, ERC20_ABI, provider);
                    usdcBal = await token.balanceOf(walletAddress);
                } catch (e) { console.error("USDC fetch failed:", e); }
            }

            setBalances({
                eth: ethers.formatEther(ethBal),
                usdt: ethers.formatUnits(usdtBal, 6),
                usdc: ethers.formatUnits(usdcBal, 6)
            });
            
            setStatus(safeMode ? "Connected signer reference balances updated" : "Connected signer balances updated");
        } catch (error) {
            console.error(error);
            setStatus("Error fetching balances");
        } finally {
            setIsLoadingBalances(false);
        }
    };

    // Auto-fetch balances when the panel loads
    useEffect(() => {
        fetchTreasuryBalances();
    }, [signer]);

    const handleWithdrawUnsoldEIT = () => {
        if (!signer) return setStatus("Error: Wallet not connected");

        if (safeMode) {
            queueSafeProposal(
                "Withdraw Unsold EIT",
                [
                    createSafeProposal({
                        title: "Withdraw Unsold EIT",
                        summary: "Call withdrawUnsoldTokens on the crowdsale. Unsold tokens will move into the treasury safe.",
                        target: addresses?.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress,
                        abi: CrowdsaleABI.abi,
                        method: "withdrawUnsoldTokens",
                        args: [],
                        safeAddress: adminSafeAddress,
                        safeLabel: "Admin Safe",
                    })
                ],
                "Prepared Safe proposal to withdraw unsold EIT from the crowdsale"
            );
            return;
        }

        setModalConfig({
            isOpen: true,
            title: "Withdraw Unsold Tokens",
            amount: `All Unsold EIT`,
            destination: "Treasury Safe",
            onConfirm: async () => {
                setStatus("Initiating Withdraw Unsold Tokens...");
                try {
                    const crdAddr = addresses.CROWDSALE && typeof addresses.CROWDSALE === 'string' && addresses.CROWDSALE.startsWith('0x') ? addresses.CROWDSALE : ethers.ZeroAddress;
                    const contract = new ethers.Contract(crdAddr, CrowdsaleABI.abi, signer);
                    const gasOverrides = await getAdjustedGasSettings();
                    const tx = await contract.withdrawUnsoldTokens(gasOverrides);
                    setStatus(`Transaction submitted... Hash: ${tx.hash.substring(0, 10)}...`);
                    
                    const receipt = await tx.wait();
                    if(receipt.status === 1) {
                        setStatus("Withdrawal successful");
                        setWithdrawalHistory(prev => [{
                            id: `tx-${Date.now()}`,
                            date: new Date().toLocaleString(),
                            initiatedBy: "Treasury Safe Signer",
                            type: "Unsold Token Withdrawal",
                            asset: "EIT",
                            amount: "Maximum Available",
                            recipient: "Treasury Safe",
                            txHash: tx.hash,
                            status: "Confirmed"
                        }, ...prev]);
                        
                        // LOG ADMIN ACTIVITY
                        await logAdminActivity(
                            await signer.getAddress(),
                            "TREASURY_WITHDRAW_UNSOLD",
                            `Withdrawn remaining unsold EIT tokens from Crowdsale`,
                            "CRITICAL",
                            tx.hash,
                            null, null,
                            adminKey
                        );
                    }
                } catch (error) {
                    console.error(error);
                    setStatus("Error executing Withdrawal: " + (error.reason || error.message));
                }
            }
        });
    };

    const handleEmergencyWithdraw = () => {
        if (!signer) return showNotification("❌ Wallet not connected.", "danger");
        if (!emergencyTokenAddress || !ethers.isAddress(emergencyTokenAddress)) return showNotification("❌ Invalid token address.", "danger");
        
        // Sanitize amount
        const sanitizedAmt = emergencyAmount.toString().replace(/,/g, '');
        if (!sanitizedAmt || isNaN(sanitizedAmt) || parseFloat(sanitizedAmt) <= 0) {
            return showNotification("❌ Invalid rescue amount. Please enter a positive number.", "danger");
        }

        if (safeMode) {
            queueSafeProposal(
                "Distributor Rescue Withdrawal",
                [
                    createSafeProposal({
                        title: "Rescue Stuck Distributor Funds",
                        summary: `Call withdrawEmergency(${emergencyTokenAddress}, ${emergencyAmount}) on the distributor contract.`,
                        target: addresses?.DISTRIBUTOR && typeof addresses.DISTRIBUTOR === 'string' && addresses.DISTRIBUTOR.startsWith('0x') ? addresses.DISTRIBUTOR : ethers.ZeroAddress,
                        abi: DistributorABI.abi,
                        method: "withdrawEmergency",
                        args: [emergencyTokenAddress, ethers.parseUnits(sanitizedAmt, 18)], // Defaulting to 18 decimals for rescue tokens
                        safeAddress: distributorOwnerAddress,
                        safeLabel: "Treasury Safe / Distributor Owner",
                    })
                ],
                `Prepared Safe proposal to rescue ${emergencyAmount} tokens from distributor for token ${emergencyTokenAddress}`
            );
            return;
        }

        setModalConfig({
            isOpen: true,
            title: "Emergency Withdraw",
            amount: `${Number(sanitizedAmt).toLocaleString()} tokens`,
            destination: "Distributor Owner / Treasury Safe",
            onConfirm: async () => {
                setStatus("Initiating Emergency Withdraw...");
                try {
                    const distAddr = addresses.DISTRIBUTOR && typeof addresses.DISTRIBUTOR === 'string' && addresses.DISTRIBUTOR.startsWith('0x') ? addresses.DISTRIBUTOR : ethers.ZeroAddress;
                    const contract = new ethers.Contract(distAddr, DistributorABI.abi, signer);
                    const gasOverrides = await getAdjustedGasSettings();
                    const tx = await contract.withdrawEmergency(emergencyTokenAddress, ethers.parseUnits(sanitizedAmt, 18), gasOverrides);
                    setStatus(`Transaction submitted...`);
                    
                    const receipt = await tx.wait();
                    if(receipt.status === 1) {
                        setStatus("Emergency Withdrawal successful");
                        setWithdrawalHistory(prev => [{
                            id: `tx-${Date.now()}`,
                            date: new Date().toLocaleString(),
                            initiatedBy: "Treasury Safe Signer",
                            type: "Emergency Withdraw",
                            asset: "ERC-20",
                            amount: emergencyAmount,
                            recipient: "Distributor Owner Wallet",
                            txHash: tx.hash,
                            status: "Confirmed"
                        }, ...prev]);
                        
                        // LOG ADMIN ACTIVITY
                        await logAdminActivity(
                            await signer.getAddress(),
                            "TREASURY_WITHDRAW_EMERGENCY",
                            `Emergency manual withdraw of ${emergencyAmount} from Distributor for token ${emergencyTokenAddress}`,
                            "CRITICAL",
                            tx.hash,
                            null, null,
                            adminKey
                        );
                        if (showNotification) showNotification(`✅ Emergency Withdrawal of ${Number(sanitizedAmt).toLocaleString()} successful.`, "success");
                        setEmergencyTokenAddress("");
                        setEmergencyAmount("");
                    }
                } catch (error) {
                    console.error(error);
                    setStatus("Error executing Emergency Withdrawal: " + (error.reason || error.message));
                }
            }
        });
    };

    const getRefillQuote = async () => {
        if (!signer || !refillTargetChain || !refillAmount) return;
        setIsQuoting(true);
        setRefillError("");
        setRefillQuote(null);
        setStatus("Fetching LayerZero Quote...");
        try {
            const tokenAddress = addresses.EIT;
            if (!tokenAddress || tokenAddress === ethers.ZeroAddress) throw new Error("EIT token address not configured");
            const tokenContract = new ethers.Contract(tokenAddress, TokenABI.abi, signer);
            const dstEid = CHAIN_EIDS[refillTargetChain];
            const toAddressBytes32 = ethers.zeroPadValue(TARGET_CROWDSALES[refillTargetChain], 32);
            const sanitizedAmount = refillAmount.toString().replace(/,/g, '');
            if (!sanitizedAmount || isNaN(sanitizedAmount) || parseFloat(sanitizedAmount) <= 0) throw new Error("Invalid EIT amount");
            const amount = ethers.parseEther(sanitizedAmount);

            const sendParam = {
                dstEid,
                to: toAddressBytes32,
                amountLD: amount,
                minAmountLD: amount, // No slippage for simple refill
                extraOptions: LZ_OPTIONS,
                composeMsg: "0x",
                oftCmd: "0x"
            };

            console.log("[Bucket Refill] quoteSend params:", { dstEid, to: TARGET_CROWDSALES[refillTargetChain], amount: sanitizedAmount, options: LZ_OPTIONS });
            const result = await tokenContract.quoteSend(sendParam, false);
            const nativeFee = result.nativeFee ?? result[0];
            console.log("[Bucket Refill] Quote result:", { nativeFee: nativeFee.toString() });
            setRefillQuote(nativeFee);
            setStatus(`Quote fetched: ${ethers.formatEther(nativeFee)} POL required`);
        } catch (error) {
            console.error("Quoting Error:", error);
            const msg = error.reason || error.shortMessage || error.message || "Unknown error";
            setRefillError(msg);
            setStatus("Quoting Failed: " + msg);
            if (showNotification) showNotification(`❌ Quote failed: ${msg}`, "danger");
        } finally {
            setIsQuoting(false);
        }
    };

    const handleRefill = async () => {
        if (!signer || !refillTargetChain || !refillAmount || !refillQuote) {
            return showNotification("⚠️ Please fetch a quote first.", "warning");
        }

        const dstEid = CHAIN_EIDS[refillTargetChain];
        const targetCrowdsale = TARGET_CROWDSALES[refillTargetChain];
        const toAddressBytes32 = ethers.zeroPadValue(targetCrowdsale, 32);
        const amount = ethers.parseEther(refillAmount);

        const sendParam = {
            dstEid,
            to: toAddressBytes32,
            amountLD: amount,
            minAmountLD: amount,
            extraOptions: LZ_OPTIONS,
            composeMsg: "0x",
            oftCmd: "0x"
        };

        const msgFee = {
            nativeFee: refillQuote,
            lzTokenFee: 0n
        };

        if (safeMode) {
            queueSafeProposal(
                `Cross-Chain Refill (${refillTargetChain})`,
                [
                    createSafeProposal({
                        title: `Refill ${refillTargetChain} Bucket`,
                        summary: `Move ${refillAmount} EIT from Polygon to ${refillTargetChain} Crowdsale Bucket via LayerZero.`,
                        target: addresses.EIT,
                        abi: TokenABI.abi,
                        method: "send",
                        args: [sendParam, msgFee, treasurySafeAddress || await signer.getAddress()],
                        value: refillQuote,
                        safeAddress: adminSafeAddress,
                        safeLabel: "Admin Safe",
                    })
                ],
                `Prepared Safe proposal to refill ${refillTargetChain} bucket with ${refillAmount} EIT`
            );
            return;
        }

        setStatus(`Initiating ${refillTargetChain} Refill...`);
        try {
            const tokenContract = new ethers.Contract(addresses.EIT, TokenABI.abi, signer);
            const gasOverrides = await getAdjustedGasSettings();
            const tx = await tokenContract.send(
                sendParam,
                msgFee,
                await signer.getAddress(),
                { 
                    value: refillQuote,
                    ...gasOverrides
                }
            );

            setStatus(`Refill submitted... Hash: ${tx.hash.substring(0, 10)}...`);
            const receipt = await tx.wait();

            if (receipt.status === 1) {
                setStatus(`${refillTargetChain} Refill successful`);
                setWithdrawalHistory(prev => [{
                    id: `refill-${Date.now()}`,
                    date: new Date().toLocaleString(),
                    initiatedBy: "Admin",
                    type: "Cross-Chain Refill",
                    asset: `EIT (${refillTargetChain})`,
                    amount: refillAmount,
                    recipient: `${refillTargetChain} Crowdsale`,
                    txHash: tx.hash,
                    status: "Confirmed"
                }, ...prev]);

                await logAdminActivity(
                    await signer.getAddress(),
                    "TREASURY_REFILL_BUCKET",
                    `Refilled ${refillTargetChain} bucket with ${refillAmount} EIT`,
                    "CRITICAL",
                    tx.hash,
                    null, null,
                    adminKey
                );

                if (showNotification) showNotification(`✅ ${refillTargetChain} Bucket Refill initiated.`, "success");
                setRefillAmount("");
                setRefillQuote(null);
            }
        } catch (error) {
            console.error(error);
            setStatus("Refill Error: " + (error.reason || error.message));
        }
    };

    const handleTreasuryTransfer = () => {
        if (!signer) return showNotification("❌ Wallet not connected.", "danger");
        
        // Sanitize Amount
        const sanitizedAmt = transferAmount.toString().replace(/,/g, '');
        if (!sanitizedAmt || isNaN(sanitizedAmt) || parseFloat(sanitizedAmt) <= 0) {
            return showNotification("❌ Invalid amount. Please enter a positive number.", "danger");
        }

        if (!transferRecipient || !ethers.isAddress(transferRecipient)) {
            return showNotification("❌ Invalid or missing recipient address.", "danger");
        }
        
        if (!transferToken) return showNotification("⚠️ Please select a token asset first.", "warning");

        if (safeMode) {
            const proposals = [];
            if (transferToken === "ETH") {
                proposals.push(
                    createSafeProposal({
                        title: "Treasury ETH Transfer",
                        summary: `Transfer ${Number(sanitizedAmt).toLocaleString()} ETH from the treasury safe to ${transferRecipient}.`,
                        target: transferRecipient,
                        value: ethers.parseEther(sanitizedAmt),
                        safeAddress: treasurySafeAddress,
                        safeLabel: "Treasury Safe",
                    })
                );
            } else {
                const tokenConfig = getTokenTransferConfig();
                if (!tokenConfig) return setStatus("Error: Unsupported token");
                proposals.push(
                    createSafeProposal({
                        title: `Treasury ${transferToken} Transfer`,
                        summary: `Transfer ${Number(sanitizedAmt).toLocaleString()} ${transferToken} from the treasury safe to ${transferRecipient}.`,
                        target: tokenConfig.tokenAddress,
                        abi: ERC20_ABI,
                        method: "transfer",
                        args: [transferRecipient, ethers.parseUnits(sanitizedAmt, tokenConfig.decimals)],
                        safeAddress: treasurySafeAddress,
                        safeLabel: "Treasury Safe",
                    })
                );
            }

            queueSafeProposal(
                "Treasury Transfer",
                proposals,
                `Prepared Safe proposal to transfer ${transferAmount} ${transferToken} to ${transferRecipient}`
            );
            return;
        }

        setModalConfig({
            isOpen: true,
            title: "Confirm Treasury Transfer",
            amount: `${Number(sanitizedAmt).toLocaleString()} ${transferToken}`,
            destination: transferRecipient,
            onConfirm: async () => {
                setStatus("Initiating Treasury Transfer...");
                try {
                    let tx;
                    const gasOverrides = await getAdjustedGasSettings();
                    if (transferToken === "ETH") {
                        tx = await signer.sendTransaction({
                            to: transferRecipient,
                            value: ethers.parseEther(transferAmount.toString()),
                            ...gasOverrides
                        });
                    } else {
                        let tokenAddress;
                        let decimals = 18;
                        if (transferToken === "EIT") tokenAddress = (addresses?.EIT && typeof addresses.EIT === 'string' && addresses.EIT.startsWith('0x')) ? addresses.EIT : ethers.ZeroAddress;
                        else if (transferToken === "USDT") { tokenAddress = (addresses?.USDT && typeof addresses.USDT === 'string' && addresses.USDT.startsWith('0x')) ? addresses.USDT : ethers.ZeroAddress; decimals = 6; }
                        else if (transferToken === "USDC") { tokenAddress = (addresses?.USDC && typeof addresses.USDC === 'string' && addresses.USDC.startsWith('0x')) ? addresses.USDC : (addresses?.USDT && typeof addresses.USDT === 'string' && addresses.USDT.startsWith('0x') ? addresses.USDT : ethers.ZeroAddress); decimals = 6; } // Mock mapping for testnet

                        const tokenContract = new ethers.Contract(tokenAddress, ERC20_ABI, signer);
                        tx = await tokenContract.transfer(transferRecipient, ethers.parseUnits(transferAmount.toString(), decimals), gasOverrides);
                    }

                    setStatus(`Transaction submitted... Hash: ${tx.hash.substring(0, 10)}...`);
                    const receipt = await tx.wait();
                    
                    if(receipt.status === 1) {
                        setStatus("Treasury Transfer successful");
                        setWithdrawalHistory(prev => [{
                            id: `tx-${Date.now()}`,
                            date: new Date().toLocaleString(),
                            initiatedBy: "Treasury Safe Signer",
                            type: "Treasury Transfer",
                            asset: transferToken,
                            amount: transferAmount,
                            recipient: `${transferRecipient.substring(0, 6)}...${transferRecipient.substring(transferRecipient.length - 4)}`,
                            txHash: tx.hash,
                            status: "Confirmed"
                        }, ...prev]);
                        
                        // LOG ADMIN ACTIVITY
                        await logAdminActivity(
                            await signer.getAddress(),
                            "TREASURY_TRANSFER",
                            `Transferred ${transferAmount} ${transferToken} to ${transferRecipient}`,
                            "CRITICAL",
                            tx.hash,
                            null, null,
                            adminKey
                        );

                        if (showNotification) showNotification(`✅ Treasury Transfer of ${Number(sanitizedAmt).toLocaleString()} ${transferToken} successful.`, "success");
                        setTransferAmount("");
                        setTransferRecipient("");
                        fetchTreasuryBalances(); // refresh after transferring out
                    }
                } catch (error) {
                    console.error(error);
                    setStatus("Error executing Treasury Transfer: " + (error.reason || error.message));
                }
            }
        });
    };

    // Modal Component
    const ConfirmationModal = () => {
        if (!modalConfig.isOpen) return null;

        return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-fade-in">
                <div className="bg-[#111] border border-red-500/30 rounded-2xl w-full max-w-md overflow-hidden shadow-[0_0_40px_rgba(239,68,68,0.2)]">
                    <div className="bg-red-500/10 p-4 border-b border-red-500/20 flex justify-between items-center">
                        <div className="flex items-center gap-2 text-red-500 font-bold">
                            <AlertTriangle size={20} />
                            {modalConfig.title}
                        </div>
                        <button onClick={() => setModalConfig({ ...modalConfig, isOpen: false })} className="text-gray-400 hover:text-white transition-colors">
                            <X size={20} />
                        </button>
                    </div>

                    <div className="p-6 space-y-4">
                        <p className="text-sm text-gray-300">You are about to move funds out of treasury-controlled custody. Please review the details carefully.</p>

                        <div className="bg-black/50 p-4 rounded-xl border border-white/5 space-y-3 font-mono text-sm">
                            <div className="flex justify-between items-center border-b border-white/5 pb-2">
                                <span className="text-gray-500">Amount:</span>
                                <span className="text-white font-bold">{modalConfig.amount}</span>
                            </div>
                            <div className="flex flex-col gap-1 pt-1">
                                <span className="text-gray-500">Destination:</span>
                                <span className="text-accent-pink text-xs break-all">{modalConfig.destination}</span>
                            </div>
                        </div>

                        <div className="flex gap-3 pt-4">
                            <button
                                onClick={() => setModalConfig({ ...modalConfig, isOpen: false })}
                                className="flex-1 py-3 px-4 rounded-xl border border-white/10 text-white font-bold hover:bg-white/5 transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={() => {
                                    setModalConfig({ ...modalConfig, isOpen: false });
                                    modalConfig.onConfirm();
                                }}
                                className="flex-1 py-3 px-4 rounded-xl bg-red-500 hover:bg-red-600 text-white font-bold flex justify-center items-center gap-2 transition-colors shadow-[0_0_15px_rgba(239,68,68,0.4)]"
                            >
                                <ArrowUpRight size={18} /> Confirm
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        );
    };

    return (
        <div className="space-y-6">
            <ConfirmationModal />
            <SafeProposalModal
                isOpen={safeProposalConfig.isOpen}
                title={safeProposalConfig.title}
                proposals={safeProposalConfig.proposals}
                onClose={() => setSafeProposalConfig({ isOpen: false, title: "", proposals: [] })}
            />
            <div className="glass-panel p-6 border-l-4 border-accent-gold flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <div className="flex items-center gap-3 mb-2">
                        <Landmark className="text-accent-gold" size={24} />
                        <h3 className="text-xl font-bold text-white tracking-wide">Treasury Operations</h3>
                    </div>
                    <p className="text-sm text-gray-400">
                        Manage protocol funds, execute large-scale stablecoin/ETH withdrawals, and transfer core treasury assets. This module is isolated from standard token operations.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <span className={`rounded-full border px-3 py-1 text-xs font-bold uppercase tracking-widest ${safeMode ? "border-accent-gold/30 bg-accent-gold/10 text-accent-gold" : "border-accent-blue/30 bg-accent-blue/10 text-accent-blue"}`}>
                        {getSafeExecutionLabel(addresses)}
                    </span>
                    <button
                        onClick={fetchTreasuryBalances}
                        disabled={isLoadingBalances}
                        className="flex items-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 text-white px-4 py-2 rounded-lg transition-all text-sm font-bold disabled:opacity-50"
                    >
                        <RefreshCw size={16} className={isLoadingBalances ? "animate-spin" : ""} /> Refresh Details
                    </button>
                </div>
            </div>

            <div className={`rounded-2xl border px-5 py-4 text-sm ${safeMode ? "border-accent-gold/20 bg-accent-gold/10 text-accent-gold" : "border-accent-blue/20 bg-accent-blue/10 text-accent-blue"}`}>
                {safeMode
                    ? "High-risk treasury actions are locked to Safe approval. This panel now builds copyable Safe payloads instead of sending transactions directly."
                    : "Direct transfer mode is active. Transactions execute from the connected signer wallet and use that wallet's balances."}
            </div>

            {/* LIVE TREASURY BALANCES */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="glass-panel p-5 border border-white/5 flex flex-col justify-center items-center relative overflow-hidden group">
                    <div className="absolute -right-4 -top-4 text-white/5 group-hover:text-green-500/10 transition-colors duration-500">
                        <Wallet size={100} />
                    </div>
                    <span className="text-gray-400 text-xs font-bold uppercase tracking-widest mb-1 relative z-10">{safeMode ? "Connected Signer ETH" : "Ethereum (ETH)"}</span>
                    <div className="text-3xl font-display font-bold text-white relative z-10">
                        {Number(balances.eth).toFixed(4)} <span className="text-lg text-blue-400">ETH</span>
                    </div>
                </div>

                <div className="glass-panel p-5 border border-white/5 flex flex-col justify-center items-center relative overflow-hidden group">
                    <div className="absolute -right-4 -top-4 text-white/5 group-hover:text-green-400/10 transition-colors duration-500">
                        <DollarSign size={100} />
                    </div>
                    <span className="text-gray-400 text-xs font-bold uppercase tracking-widest mb-1 relative z-10">{safeMode ? "Connected Signer USDT" : "Tether USD"}</span>
                    <div className="text-3xl font-display font-bold text-white relative z-10">
                        {Number(balances.usdt).toLocaleString()} <span className="text-lg text-green-400 font-sans">USDT</span>
                    </div>
                </div>

                <div className="glass-panel p-5 border border-white/5 flex flex-col justify-center items-center relative overflow-hidden group">
                    <div className="absolute -right-4 -top-4 text-white/5 group-hover:text-accent-blue/10 transition-colors duration-500">
                        <DollarSign size={100} />
                    </div>
                    <span className="text-gray-400 text-xs font-bold uppercase tracking-widest mb-1 relative z-10">{safeMode ? "Connected Signer USDC" : "USD Coin"}</span>
                    <div className="text-3xl font-display font-bold text-white relative z-10">
                        {Number(balances.usdc).toLocaleString()} <span className="text-lg text-accent-blue font-sans">USDC</span>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">

                {/* UNSOLD TOKENS WITHDRAWAL CARD */}
                <div className="glass-card p-6 flex flex-col justify-between group hover:shadow-[0_0_20px_rgba(34,197,94,0.15)] transition-all duration-300">
                    <div>
                        <div className="flex items-center gap-2 mb-4">
                            <div className="p-2 bg-green-500/10 rounded-lg text-green-400">
                                <Wallet size={20} />
                            </div>
                            <h4 className="text-lg font-semibold text-white">Withdraw Unsold EIT <span className="text-xs text-green-500 bg-green-500/20 px-2 py-1 rounded ml-2 uppercase">{nativeTokenSymbol} Net</span></h4>
                        </div>
                        <p className="text-xs text-gray-400 mb-6">Extracts all remaining unsold EIT inventory from the <strong>connected network's</strong> Crowdsale contract to the configured treasury safe. <span className="text-red-400">Can only be called after ICO ends.</span></p>
                    </div>
                    <button
                        onClick={handleWithdrawUnsoldEIT}
                        className="mt-6 w-full bg-green-500/10 hover:bg-green-500 text-green-400 hover:text-white border border-green-500/30 p-2.5 rounded-lg flex justify-center items-center gap-2 transition-all duration-300 font-bold text-sm"
                    >
                        <ArrowUpRight size={16} /> {safeMode ? "Build Safe Withdraw" : "Execute Unsold Withdraw"}
                    </button>
                </div>

                {/* EMERGENCY WITHDRAWAL CARD */}
                <div className={`glass-card p-6 flex flex-col justify-between transition-all duration-300 ${(!addresses?.DISTRIBUTOR || addresses?.DISTRIBUTOR === ethers.ZeroAddress) ? 'opacity-50 grayscale' : 'group hover:shadow-[0_0_20px_rgba(239,68,68,0.15)]'}`}>
                    <div>
                        <div className="flex items-center gap-2 mb-4">
                            <div className={`p-2 rounded-lg ${(!addresses?.DISTRIBUTOR || addresses?.DISTRIBUTOR === ethers.ZeroAddress) ? 'bg-gray-500/10 text-gray-500' : 'bg-red-500/10 text-red-500'}`}>
                                <LifeBuoy size={20} />
                            </div>
                            <h4 className="text-lg font-semibold text-white">Emergency Withdraw</h4>
                        </div>
                        {(!addresses?.DISTRIBUTOR || addresses?.DISTRIBUTOR === ethers.ZeroAddress) ? (
                            <div className="bg-red-900/20 border border-red-500/30 p-3 rounded-lg text-xs tracking-wide text-red-400">
                                <ShieldAlert size={14} className="inline mr-1" />
                                <strong>Unavailable on L2:</strong> The EIT Distributor contract only exists on the Polygon canonical network.
                            </div>
                        ) : (
                            <>
                                <p className="text-xs text-gray-400 mb-6">Rescues stuck ERC-20 tokens sent accidentally to the `EITDistributor` rewards contract. In production this should follow the treasury-safe ownership model.</p>

                                <div className="space-y-3">
                                    <div>
                                        <label className="block text-[10px] text-gray-400 uppercase tracking-widest font-semibold mb-1">Stuck Token Address</label>
                                        <input
                                            type="text"
                                            className="w-full bg-black/40 border border-white/10 rounded-lg p-2 text-white font-mono text-xs focus:border-red-500/50 focus:outline-none transition-colors"
                                            placeholder="0x..."
                                            value={emergencyTokenAddress}
                                            onChange={(e) => setEmergencyTokenAddress(e.target.value)}
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] text-gray-400 uppercase tracking-widest font-semibold mb-1">Amount to Rescue</label>
                                        <input
                                            type="text"
                                            className="w-full bg-black/40 border border-white/10 rounded-lg p-2 text-white font-mono text-sm focus:border-red-500/50 focus:outline-none transition-colors"
                                            placeholder="e.g. 100,000"
                                            value={emergencyAmount}
                                            onChange={(e) => setEmergencyAmount(e.target.value)}
                                        />
                                    </div>
                                </div>
                            </>
                        )}
                    </div>
                    <button
                        onClick={handleEmergencyWithdraw}
                        disabled={!addresses?.DISTRIBUTOR || addresses?.DISTRIBUTOR === ethers.ZeroAddress}
                        className={`mt-6 w-full p-2.5 rounded-lg flex justify-center items-center gap-2 transition-all duration-300 font-bold text-sm ${(!addresses?.DISTRIBUTOR || addresses?.DISTRIBUTOR === ethers.ZeroAddress) ? 'bg-gray-800 text-gray-600 cursor-not-allowed' : 'bg-red-500/10 hover:bg-red-500 text-red-400 hover:text-white border border-red-500/30'}`}
                    >
                        {(!addresses?.DISTRIBUTOR || addresses?.DISTRIBUTOR === ethers.ZeroAddress) ? "Wrong Network" : <><ArrowUpRight size={16} /> {safeMode ? "Build Rescue Proposal" : "Rescue Funds (Distributor)"}</>}
                    </button>
                </div>

                {/* TREASURY TRANSFERS CARD */}
                <div className="glass-card p-6 flex flex-col justify-between group hover:shadow-[0_0_20px_rgba(79,70,186,0.15)] transition-all duration-300">
                    <div>
                        <div className="flex items-center gap-2 mb-4">
                            <div className="p-2 bg-accent-purple/10 rounded-lg text-accent-purple">
                                <Landmark size={20} />
                            </div>
                            <h4 className="text-lg font-semibold text-white">Treasury Transfers</h4>
                        </div>
                        <p className="text-xs text-gray-400 mb-6 flex flex-col gap-1">
                            <span>
                                {safeMode
                                    ? `Build a Safe-ready treasury transfer payload for the ${nativeTokenSymbol} network.`
                                    : `Route assets natively on the ${nativeTokenSymbol} network from the connected signer wallet.`}
                            </span>
                            <strong className="text-accent-purple">Transfers operate locally on the connected chain.</strong>
                        </p>

                        <div className="space-y-3">
                            <div>
                                <label className="block text-[10px] text-gray-400 uppercase tracking-widest font-semibold mb-1">Token Selection</label>
                                <select
                                    className="w-full bg-black/40 border border-white/10 rounded-lg p-2 text-white font-mono text-xs focus:border-accent-purple/50 focus:outline-none transition-colors appearance-none"
                                    value={transferToken}
                                    onChange={(e) => setTransferToken(e.target.value)}
                                >
                                    <option value="" disabled>Select Asset</option>
                                    <option value="EIT">EIT (Native Token)</option>
                                    <option value="ETH">ETH (Ethereum)</option>
                                    <option value="USDT">USDT</option>
                                    <option value="USDC">USDC</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-[10px] text-gray-400 uppercase tracking-widest font-semibold mb-1">Recipient Address</label>
                                <input
                                    type="text"
                                    className="w-full bg-black/40 border border-white/10 rounded-lg p-2 text-white font-mono text-xs focus:border-accent-purple/50 focus:outline-none transition-colors"
                                    placeholder="0x..."
                                    value={transferRecipient}
                                    onChange={(e) => setTransferRecipient(e.target.value)}
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] text-gray-400 uppercase tracking-widest font-semibold mb-1">Amount</label>
                                <input
                                    type="text"
                                    className="w-full bg-black/40 border border-white/10 rounded-lg p-2 text-white font-mono text-sm focus:border-accent-purple/50 focus:outline-none transition-colors"
                                    placeholder="e.g. 5,000"
                                    value={transferAmount}
                                    onChange={(e) => setTransferAmount(e.target.value)}
                                />
                            </div>
                        </div>
                    </div>
                    <button
                        onClick={handleTreasuryTransfer}
                        className="mt-6 w-full bg-accent-purple/10 hover:bg-accent-purple text-accent-purple hover:text-white border border-accent-purple/30 p-2.5 rounded-lg flex justify-center items-center gap-2 transition-all duration-300 font-bold text-sm"
                    >
                        <ArrowUpRight size={16} /> {safeMode ? `Build ${nativeTokenSymbol} Safe Transfer` : `Execute ${nativeTokenSymbol} Transfer`}
                    </button>
                </div>

                {/* CROSS-CHAIN BUCKET REFILL CARD */}
                <div className="glass-card p-6 flex flex-col justify-between group hover:shadow-[0_0_20px_rgba(59,130,246,0.15)] transition-all duration-300">
                    <div>
                        <div className="flex items-center gap-2 mb-4">
                            <div className="p-2 bg-accent-blue/10 rounded-lg text-accent-blue">
                                <RefreshCw size={20} />
                            </div>
                            <h4 className="text-lg font-semibold text-white">Bucket Refill (LZ)</h4>
                        </div>
                        <p className="text-xs text-gray-400 mb-4">
                            Replenish EIT inventory on Base or Arbitrum. This moves tokens from the Polygon hub to the destination crowdsale bucket via LayerZero OFT.
                        </p>
                        {refillTargetChain && (
                            <div className="p-2 bg-white/5 border border-white/10 rounded-lg mb-4">
                                <div className="text-[10px] text-gray-400 uppercase tracking-widest font-semibold mb-1">Target Crowdsale</div>
                                <div className="text-[11px] text-accent-gold font-mono break-all">{TARGET_CROWDSALES[refillTargetChain]}</div>
                            </div>
                        )}

                        <div className="space-y-3">
                            <div>
                                <label className="block text-[10px] text-gray-400 uppercase tracking-widest font-semibold mb-1">Target Network</label>
                                <select
                                    className="w-full bg-black/40 border border-white/10 rounded-lg p-2 text-white font-mono text-xs focus:border-accent-blue/50 focus:outline-none transition-colors appearance-none"
                                    value={refillTargetChain}
                                    onChange={(e) => { setRefillTargetChain(e.target.value); setRefillQuote(null); }}
                                >
                                    <option value="" disabled>Select Chain</option>
                                    <option value="Base">Base Sepolia</option>
                                    <option value="Arbitrum">Arbitrum Sepolia</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-[10px] text-gray-400 uppercase tracking-widest font-semibold mb-1">EIT Amount</label>
                                <input
                                    type="text"
                                    className="w-full bg-black/40 border border-white/10 rounded-lg p-2 text-white font-mono text-sm focus:border-accent-blue/50 focus:outline-none transition-colors"
                                    placeholder="e.g. 100,000"
                                    value={refillAmount}
                                    onChange={(e) => { setRefillAmount(e.target.value); setRefillQuote(null); }}
                                />
                            </div>

                            {currentChainId && currentChainId !== 80002 && (
                                <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg flex flex-col gap-2">
                                    <div className="flex items-center gap-2 text-red-400 text-[11px] font-bold">
                                        <ShieldAlert size={14} />
                                        WRONG NETWORK FOR REFILL
                                    </div>
                                    <p className="text-[10px] text-gray-400">Refills must be initiated from the Polygon Hub. Please switch network to continue.</p>
                                    <button
                                        onClick={handleSwitchToPolygon}
                                        disabled={isSwitching}
                                        className="w-full py-1.5 bg-red-500/20 hover:bg-red-500/40 text-red-400 rounded-md text-[10px] font-bold uppercase tracking-wider transition-all flex justify-center items-center gap-2"
                                    >
                                        {isSwitching ? <RefreshCw size={12} className="animate-spin" /> : <Zap size={12} />}
                                        Switch to Polygon Amoy
                                    </button>
                                </div>
                            )}
                            
                            {refillQuote && (
                                <div className="p-2 bg-blue-500/10 border border-blue-500/20 rounded-lg">
                                    <div className="flex justify-between items-center text-[10px]">
                                        <span className="text-blue-400 font-bold uppercase">Estimated Fee:</span>
                                        <span className="text-white font-mono">{ethers.formatEther(refillQuote)} POL</span>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                    
                    {refillError && (
                        <div className="p-2 mt-2 bg-red-500/10 border border-red-500/20 rounded-lg">
                            <p className="text-[11px] text-red-400 font-mono break-all">{refillError}</p>
                        </div>
                    )}

                    <div className="flex gap-2 mt-6">
                        <button
                            onClick={getRefillQuote}
                            disabled={isQuoting || !refillAmount || !refillTargetChain}
                            className="flex-1 bg-white/5 hover:bg-white/10 text-white border border-white/10 p-2.5 rounded-lg flex justify-center items-center gap-2 transition-all duration-300 font-bold text-xs disabled:opacity-50"
                        >
                            {isQuoting ? <RefreshCw size={14} className="animate-spin" /> : <DollarSign size={14} />}
                            {isQuoting ? "Quoting..." : "Fetch Quote"}
                        </button>
                        <button
                            onClick={handleRefill}
                            disabled={!refillQuote}
                            className="flex-1 bg-accent-blue/10 hover:bg-accent-blue text-accent-blue hover:text-white border border-accent-blue/30 p-2.5 rounded-lg flex justify-center items-center gap-2 transition-all duration-300 font-bold text-xs disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                            <ArrowUpRight size={14} /> {safeMode ? "Build Refill Proposal" : "Refill Bucket"}
                        </button>
                    </div>
                </div>
            </div>

            {/* WITHDRAWAL HISTORY AUDIT TRAIL */}
            <div className="glass-panel p-6 mt-6">
                <div className="flex items-center gap-3 mb-6 border-b border-white/10 pb-4">
                    <History className="text-gray-400" size={24} />
                    <h3 className="text-xl font-bold text-white tracking-wide">Withdrawal Audit History</h3>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="border-b border-white/10 text-[10px] text-gray-400 uppercase tracking-widest bg-black/20">
                                <th className="p-4 font-semibold rounded-tl-lg">Date</th>
                                <th className="p-4 font-semibold">Initiated By</th>
                                <th className="p-4 font-semibold">Type</th>
                                <th className="p-4 font-semibold">Asset</th>
                                <th className="p-4 font-semibold">Amount</th>
                                <th className="p-4 font-semibold">Recipient</th>
                                <th className="p-4 font-semibold">Transaction Hash</th>
                            </tr>
                        </thead>
                        <tbody className="text-sm font-mono tracking-wide">
                            {withdrawalHistory.map((tx) => (
                                <tr key={tx.id} className="border-b border-white/5 hover:bg-white/5 transition-colors">
                                    <td className="p-4 text-gray-300 whitespace-nowrap">{tx.date}</td>
                                    <td className="p-4 text-gray-300 font-sans">{tx.initiatedBy}</td>
                                    <td className="p-4 text-gray-400 font-sans">{tx.type}</td>
                                    <td className="p-4">
                                        <span className={`px-2 py-1 rounded inline-block text-xs font-bold ${tx.asset.includes("POL") ? "bg-green-500/10 text-green-400 border border-green-500/20" :
                                            tx.asset.includes("USDT") ? "bg-accent-blue/10 text-accent-blue border border-accent-blue/20" :
                                                "bg-accent-gold/10 text-accent-gold border border-accent-gold/20"
                                            }`}>
                                            {tx.asset}
                                        </span>
                                    </td>
                                    <td className="p-4 text-white font-bold">{tx.amount}</td>
                                    <td className="p-4 text-gray-400">{tx.recipient}</td>
                                    <td className="p-4 text-accent-blue flex items-center gap-2 hover:text-white cursor-pointer transition-colors">
                                        {tx.txHash.substring(0, 10)}... <ExternalLink size={14} />
                                    </td>
                                </tr>
                            ))}
                            {withdrawalHistory.length === 0 && (
                                <tr>
                                    <td colSpan="7" className="p-8 text-center text-gray-500 italic">No treasury withdrawals found for this session.</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};

export default TreasuryPanel;
