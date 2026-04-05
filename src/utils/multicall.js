import { ethers } from 'ethers';

// Canonical Multicall3 Contract Address (Same on Ethereum, BSC, Polygon, Arbitrum, Optimism, etc.)
export const MULTICALL3_ADDRESS = "0xcA11bde05977b3631167028862bE2a173976CA11";

const MULTICALL3_ABI = [
    // Mark as view so ethers knows to use eth_call instead of sending a tx
    "function aggregate3(tuple(address target, bool allowFailure, bytes callData)[] calls) view returns (tuple(bool success, bytes returnData)[] returnData)",
    "function getEthBalance(address addr) view returns (uint256 balance)"
];

/**
 * Executes a batch of contract calls using Multicall3
 * 
 * @param {ethers.Provider | ethers.Signer} providerOrSigner - The Ethers provider or signer
 * @param {Array} calls - Array of object definitions for each call
 * 
 * call definition object:
 * {
 *   target: string,          // Address of the contract to call
 *   allowFailure: boolean,   // If false, the entire multicall reverts if this call reverts
 *   encode: function,        // Function returning the encoded callData (e.g., () => contract.interface.encodeFunctionData("method", [args]))
 *   decode: function         // Function to decode the return bytes (e.g., (data) => contract.interface.decodeFunctionResult("method", data))
 * }
 * 
 * @returns {Array} - Array of decoded results in the same order as the calls. If a call fails and allowFailure is true, its result will be null.
 */
export async function multicall3(providerOrSigner, calls) {
    if (!calls || calls.length === 0) return [];

    // Force using provider for read-only calls
    const provider = providerOrSigner.provider || providerOrSigner;
    const multicallContract = new ethers.Contract(MULTICALL3_ADDRESS, MULTICALL3_ABI, provider);

    // Prepare the structured calls for the aggregate3 method
    const formattedCalls = calls.map((call, index) => {
        // Safe check for address formatting to prevent "bad address checksum" (value="0") errors in ethers
        let target = (call.target && typeof call.target === 'string' && call.target.startsWith('0x') && call.target.length === 42) 
            ? call.target 
            : null;

        if (!target) {
            console.error(`Multicall3: Invalid or missing target address at index ${index} (received: ${call.target}). Using fallback dummy target.`);
            return {
                target: MULTICALL3_ADDRESS,
                allowFailure: true,
                callData: "0x"
            };
        }

        try {
            return {
                target: target,
                allowFailure: call.allowFailure !== undefined ? call.allowFailure : true,
                callData: call.encode()
            };
        } catch (e) {
            console.error(`Multicall3: Failed to encode call data at index ${index}`, e);
            return {
                target: MULTICALL3_ADDRESS,
                allowFailure: true,
                callData: "0x"
            };
        }
    });

    try {
        // Execute the bulk read
        const results = await multicallContract.aggregate3(formattedCalls);

        // Decode the responses
        return results.map((result, index) => {
            if (result.success && result.returnData !== "0x") {
                try {
                    // If the caller provided a decode function, use it
                    if (calls[index].decode) {
                        const decoded = calls[index].decode(result.returnData);
                        // Ethers decodeFunctionResult returns a Result array/object. If it's a single value, extract it for convenience.
                        return decoded.length === 1 ? decoded[0] : decoded;
                    }
                    return result.returnData; // Fallback to raw bytes
                } catch (e) {
                    console.error(`Error decoding result at index ${index}`, e);
                    return null;
                }
            }
            return null; // Return null if the specific call failed but allowFailure was true
        });
    } catch (error) {
        console.error("Multicall3 Execution Error:", error);
        throw error;
    }
}
