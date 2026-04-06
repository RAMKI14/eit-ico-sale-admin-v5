import { ethers } from 'ethers';

const serializeValue = (value) => {
    if (typeof value === "bigint") return value.toString();
    if (Array.isArray(value)) return value.map(serializeValue);
    if (value && typeof value === "object") {
        return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, serializeValue(entry)]));
    }
    return value;
};

export const isSafeControlledMode = (addresses = {}) => {
    const isValid = (addr) => Boolean(addr && addr !== ethers.ZeroAddress && addr !== "0x0000000000000000000000000000000000000000");
    return isValid(addresses.ADMIN_SAFE) || isValid(addresses.TREASURY_SAFE);
};

export const getSafeExecutionLabel = (addresses = {}) => (
    isSafeControlledMode(addresses) ? "Safe Proposal Mode" : "Connected Signer Mode"
);

export const createSafeProposal = ({
    title,
    summary,
    target,
    abi,
    method,
    args = [],
    value = 0n,
    safeAddress = "",
    safeLabel = "Configured Safe",
}) => {
    const iface = abi ? new ethers.Interface(abi) : null;
    const data = iface && method ? iface.encodeFunctionData(method, args) : "0x";

    return {
        title,
        summary,
        safeAddress,
        safeLabel,
        target,
        method: method || "nativeTransfer",
        args: serializeValue(args),
        value: serializeValue(value),
        data,
        createdAt: new Date().toISOString(),
    };
};

export const safeProposalBundleToJson = (proposals) => JSON.stringify({
    generatedAt: new Date().toISOString(),
    totalTransactions: proposals.length,
    transactions: proposals,
}, null, 2);
