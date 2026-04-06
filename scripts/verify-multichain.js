import { ethers } from 'ethers';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { MULTICHAIN_CONFIG } from '../src/multichain-config.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Load ABIs
const crowdsaleAbi = JSON.parse(readFileSync(join(__dirname, '../src/EITCrowdsale.json'))).abi;
const tokenAbi = JSON.parse(readFileSync(join(__dirname, '../src/EnsureInsuredToken.json'))).abi;

async function verifyChain(chainId, config) {
    console.log(`\n\n━━━ ${config.name} (ID: ${chainId}) ━━━`);
    const provider = new ethers.JsonRpcProvider(config.rpc);
    
    try {
        const network = await provider.getNetwork();
        console.log(`  ✓ RPC Connected (Chain ID: ${network.chainId})`);
    } catch (e) {
        console.log(`  ✗ RPC Connection Failed: ${e.message}`);
        return;
    }

    const { addresses } = config;

    // 1. Check Crowdsale
    if (addresses.CROWDSALE && addresses.CROWDSALE !== ethers.ZeroAddress) {
        try {
            const code = await provider.getCode(addresses.CROWDSALE);
            if (code === '0x') throw new Error("No contract code found");
            
            const contract = new ethers.Contract(addresses.CROWDSALE, crowdsaleAbi, provider);
            const phaseCount = await contract.getPhaseCount().catch(() => -1n);
            const owner = await contract.owner ? await contract.owner().catch(() => "Unknown") : "N/A";
            
            console.log(`  ✓ Crowdsale Verified: ${addresses.CROWDSALE}`);
            console.log(`    - Phases: ${phaseCount >= 0 ? phaseCount.toString() : "Error reading"}`);
            console.log(`    - Owner: ${owner}`);
        } catch (e) {
            console.log(`  ✗ Crowdsale Error (${addresses.CROWDSALE}): ${e.message}`);
        }
    }

    // 2. Check EIT Token & LZ Peers
    if (addresses.EIT && addresses.EIT !== ethers.ZeroAddress) {
        try {
            const code = await provider.getCode(addresses.EIT);
            if (code === '0x') throw new Error("No contract code found");
            
            const token = new ethers.Contract(addresses.EIT, tokenAbi, provider);
            console.log(`  ✓ EIT Token Verified: ${addresses.EIT}`);

            // Check Peers for other chains
            console.log(`    - LayerZero Peers:`);
            for (const [otherId, otherConfig] of Object.entries(MULTICHAIN_CONFIG)) {
                if (Number(otherId) === Number(chainId)) continue;
                
                const remoteEid = otherConfig.layerZeroEid;
                const expectedPeer = otherConfig.addresses.EIT;
                
                try {
                    const peerBytes32 = await token.peers(remoteEid);
                    const peerAddress = ethers.stripZerosLeft(peerBytes32).toLowerCase();
                    const isSet = peerAddress === expectedPeer.toLowerCase();
                    
                    if (isSet) {
                        console.log(`      ✓ Peer ${otherConfig.name} (EID ${remoteEid}) set correctly`);
                    } else if (peerAddress === ethers.ZeroAddress || peerAddress === "0x") {
                        console.log(`      ✗ Peer ${otherConfig.name} (EID ${remoteEid}) NOT SET`);
                    } else {
                        console.log(`      ⚠️ Peer ${otherConfig.name} (EID ${remoteEid}) MISMATCH!`);
                        console.log(`        Expected: ${expectedPeer}`);
                        console.log(`        Found:    ${peerAddress}`);
                    }
                } catch (e) {
                    console.log(`      ✗ Error checking peer ${remoteEid}: ${e.message}`);
                }
            }
        } catch (e) {
            console.log(`  ✗ EIT Token Error (${addresses.EIT}): ${e.message}`);
        }
    }
}

async function main() {
    console.log(`╔══════════════════════════════════════════╗`);
    console.log(`║   MULTI-CHAIN DEPLOYMENT VERIFICATOR     ║`);
    console.log(`╚══════════════════════════════════════════╝`);

    const chains = Object.entries(MULTICHAIN_CONFIG);
    for (const [chainId, config] of chains) {
        await verifyChain(chainId, config);
    }
    
    console.log(`\n\nVerification Complete.`);
}

main().catch(console.error);
