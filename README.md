🛡️ EIT Admin Panel (Operations Dashboard)

1. Overview
This is the internal "Mission Control" for the Ensure Insured Ecosystem. It is a secure React application that allows the Administrator (Owner) to manage the Token Sale, Employee Vesting, and Deflationary Burn operations.

Warning: This application connects to the OPERATOR and OWNER roles on the blockchain. Do not host this on a public URL without strict IP whitelisting or password protection.

2. Prerequisites
Node.js (v18+)
MetaMask (Logged in with the Deployer/Admin Wallet)
Smart Contract Deployment (The eit-final project must be deployed first)
3. Installation & Setup
Install Dependencies:
code
Bash
npm install
Sync with Smart Contracts:
This project requires the addresses and ABIs from our deployed contracts.
Copy frontend-config.json from eit-final/ to src/.
Copy all .json ABI files (e.g., EnsureInsuredToken.json) from eit-final/artifacts/contracts/... to src/.
Configure Admin Access:
Open src/frontend-config.json.
Ensure OWNER_ADDRESS matches our specific wallet address.
Note: Any wallet other than this one will see an "ACCESS DENIED" screen.
Run Locally:
code
Bash
npm run dev
4. Operational Modules

📊 Dashboard (Overview)
Total Supply: Real-time on-chain supply.
Crowdsale Stock: Tokens remaining for public sale.
Vesting Vault: Tokens locked for team/partners.
Company Inventory: Operational capital available for burning.
💰 Crowdsale Management
Set Token Price: Updates the USD price per EIT token on the Oracle-based Sales Contract.
Emergency Pause: Instantly halts all public sales (BUY buttons on the public site will disable).
👥 Vesting / HR (Vault)
Create Schedule: Locks tokens for a new beneficiary with 5 configured presets:
- Seed Investor: 2-Year Vesting, 6-Month Cliff (Irrevocable).
- Private Investor: 1.5-Year Vesting, 3-Month Cliff (Irrevocable).
- Team Member: 3-Year Vesting, 6-Month Cliff (Revocable).
- Strategic Partner: 2-Year Vesting, 3-Month Cliff (Revocable).
- Founder: 4-Year Vesting, 12-Month Cliff (Irrevocable).
Revoke: Terminates a revocable vesting schedule for Team/Partners (returns unvested tokens to the pool). Seed, Private, and Founder schedules are legally irrevocable.
Total Vault Capacity: 20.5B (Founders, Team, Partners + Seed/Private allocations transferred from Crowdsale).
🔥 Ops / Burn (Platform Engine)
Manual Revenue Settlement:
Input the Fiat Revenue collected (after cancellation period).
Input the Exchange Rate (Fiat to EIT).
Process: The system calculates the EIT equivalent, Burns 25%, and Recycles 75% back to the treasury.
5. Security Best Practices
Hardware Wallet: Always connect to this dashboard using a Ledger/Trezor.
Multi-Sig Transition: In production, transfer ownership to a Gnosis Safe. This dashboard will then propose transactions that must be signed by other board members.
Private Hosting: Deploy this to Vercel/Netlify with Password Protection enabled.
6. Troubleshooting
"Access Denied" Error:

Check that our MetaMask is connected to the address listed in frontend-config.json.
"Token Not Supported" Error:

We redeployed the contracts but forgot to update the USDT address in frontend-config.json inside this admin project.
"Execution Reverted" Error:

We might be trying to create a schedule for an address that already has one.
We might be trying to burn more tokens than are available in the Company Inventory.

© 2025 Ensure Insured. Internal Use Only.