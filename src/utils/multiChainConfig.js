export const MULTI_CHAIN_CONFIG = {
    canonical: {
        id: "137", // Or 80002 for amoy
        name: "Polygon",
        rpc: "https://rpc-amoy.polygon.technology", // fallback
        currency: "POL"
    },
    spokes: [
        {
            id: "84532",
            name: "Base Sepolia",
            rpc: "https://sepolia.base.org",
            currency: "ETH"
        },
        {
            id: "421614",
            name: "Arbitrum Sepolia",
            rpc: "https://sepolia-rollup.arbitrum.io/rpc",
            currency: "ETH"
        }
    ]
};

export const getRpcForChain = (chainIdStr) => {
    if (chainIdStr === MULTI_CHAIN_CONFIG.canonical.id) return MULTI_CHAIN_CONFIG.canonical.rpc;
    const spoke = MULTI_CHAIN_CONFIG.spokes.find(s => s.id === chainIdStr);
    return spoke ? spoke.rpc : MULTI_CHAIN_CONFIG.canonical.rpc;
};
