/**
 * Multi-Chain Configuration for EIT Admin Dashboard
 * This file maps Chain IDs to their respective contract deployments.
 */

export const MULTICHAIN_CONFIG = {
    // Polygon Amoy
    80002: {
        name: "Polygon Amoy",
        nativeToken: "POL",
        addresses: {
            EIT: "0x51177f760c2a12d87Fa9aF8Fd09f14457723C831",
            CROWDSALE: "0x42f3D5d199c9E3267521AEFC41A428deB947F0eA",
            USDT: "0x88E2fCC2B3cCF3B47e4f5344132B766E50e8A331",
            USDC: "0x3e6F4632C78eD5205e14B3669ae1acB75F2F254c",
            VESTING_VAULT: "0x01498fFF238C9b48A551134B891077384c5D11C3",
            MANAGER: "0xda1794fdc6FFC9aADba5005BecA59B09A1aF5ceE",
            DISTRIBUTOR: "0xCBBB9c0302A2B34D3D30Cdd041a39bD2e69aa7ad",
            STAKING: "0xf65AA3Cd86F5BE9E58467c1aE25f402483c69fee",
            OWNER_ADDRESS: "0x9ae21AA27282f615661C1aF7Ba14Cb561ec6A40c",
            ADMIN_SAFE: "0x0000000000000000000000000000000000000000",
            DEPLOYMENT_BLOCK: 36134487
        }
    },
    // Base Sepolia
    84532: {
        name: "Base Sepolia",
        nativeToken: "ETH",
        addresses: {
            EIT: "0xb3BaE83f8206Ba1785796Cc6DCB0cA63904704c9",
            CROWDSALE: "0xdCBFd70a8bB2Eb3Ed4F4b7133d3b822b5793F53B",
            USDT: "0x8EFE3D515d914590bb244abF337f74F064C3B2DE",
            USDC: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
            VESTING_VAULT: "0x0000000000000000000000000000000000000000",
            MANAGER: "0x0000000000000000000000000000000000000000",
            DISTRIBUTOR: "0x0000000000000000000000000000000000000000",
            STAKING: "0x0000000000000000000000000000000000000000",
            OWNER_ADDRESS: "0x9ae21AA27282f615661C1aF7Ba14Cb561ec6A40c",
            ADMIN_SAFE: "0x0000000000000000000000000000000000000000"
        }
    },
    // Arbitrum Sepolia
    421614: {
        name: "Arbitrum Sepolia",
        nativeToken: "ETH",
        addresses: {
            EIT: "0xb3BaE83f8206Ba1785796Cc6DCB0cA63904704c9",
            CROWDSALE: "0xdCBFd70a8bB2Eb3Ed4F4b7133d3b822b5793F53B",
            USDT: "0x454b6CfaB48a60D27F5994A143cbCd32130c25a0",
            USDC: "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d",
            VESTING_VAULT: "0x0000000000000000000000000000000000000000",
            MANAGER: "0x0000000000000000000000000000000000000000",
            DISTRIBUTOR: "0x0000000000000000000000000000000000000000",
            STAKING: "0x0000000000000000000000000000000000000000",
            OWNER_ADDRESS: "0x9ae21AA27282f615661C1aF7Ba14Cb561ec6A40c",
            ADMIN_SAFE: "0x0000000000000000000000000000000000000000"
        }
    }
};

export const DEFAULT_CHAIN_ID = 80002;

export const getChainConfig = (chainId) => {
    return MULTICHAIN_CONFIG[Number(chainId)] || MULTICHAIN_CONFIG[DEFAULT_CHAIN_ID];
};

/**
 * When multiple wallet extensions are installed (e.g. TronLink + MetaMask),
 * window.ethereum may point to the WRONG provider. This finds the real MetaMask.
 */
export const getEthereumProvider = () => {
    if (typeof window === 'undefined' || !window.ethereum) return null;
    if (window.ethereum.providers?.length) {
        const mm = window.ethereum.providers.find(p => p.isMetaMask && !p.isBraveWallet);
        if (mm) return mm;
    }
    return window.ethereum;
};
