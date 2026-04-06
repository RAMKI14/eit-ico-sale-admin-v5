import { ethers } from 'ethers';

// 1. Optimized Chunked Fetcher with Parallelization and Progress
export const fetchEventsInChunks = async (filter, from, to, contract, bridgeContract, setStatus) => {
    const CHUNK_SIZE = 2000; // Kept low to avoid dRPC 10k limit on parallel batches
    const BATCH_SIZE = 3;    // Parallel fetching
    let allEvents = [];
    let currentFrom = from;

    while (currentFrom <= to) {
        const batchRanges = [];
        for (let i = 0; i < BATCH_SIZE && currentFrom <= to; i++) {
            const nextTo = Math.min(currentFrom + CHUNK_SIZE, to);
            batchRanges.push({ from: currentFrom, to: nextTo });
            currentFrom = nextTo + 1;
        }

        try {
            const percent = Math.min(100, Math.round(((batchRanges[batchRanges.length-1].to - from) / (to - from)) * 100));
            if (setStatus) setStatus(`Synchronizing Ledger: ${percent}%`);
            
            const results = await Promise.all(
                batchRanges.map(range => bridgeContract.queryFilter(filter, range.from, range.to))
            );
            allEvents = [...allEvents, ...results.flat()];
        } catch (e) {
            console.warn(`[BlockchainSync] Parallel batch failed, falling back to slow sequential for this segment...`);
            // Fallback: process the batch ranges one by one
            for (const range of batchRanges) {
                try {
                    const chunk = await bridgeContract.queryFilter(filter, range.from, range.to);
                    if (chunk.length > 0) allEvents = [...allEvents, ...chunk];
                } catch (inner) {
                    try {
                        const chunk = await contract.queryFilter(filter, range.from, range.to);
                        if (chunk.length > 0) allEvents = [...allEvents, ...chunk];
                    } catch (err) {
                        console.error(`[BlockchainSync] Critical chunk skip at ${range.from}`, err);
                    }
                }
            }
        }
    }
    return allEvents;
};
