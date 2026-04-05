# EIT Admin Exhaustive Test Cases

This document defines the test cases for the EIT Administrative Panel.

## 1. Authentication & Security
- [ ] **TC-01: Unauthorized Login Denial**: Connect a wallet NOT in `frontend-config.json`. Expect: `ACCESS DENIED` screen.
- [ ] **TC-02: Authorized Login Approval**: Connect the `OWNER_ADDRESS`. Expect: Redirect to Dashboard.
- [ ] **TC-03: Session Auto-Timeout**: Leave page idle for 10 minutes. Expect: Automatic logout and system notification.
- [ ] **TC-04: Secure Logout**: Click Logout button. Expect: Immediate disconnection and cleanup of `localStorage`.

## 2. Dashboard Monitoring
- [ ] **TC-05: Real-Time Stats Load**: Verify Total Supply, Treasury ETH/USD, and Rewards Pool balances fetch correctly.
- [ ] **TC-06: Target Allocation Sync**: Check that the progress bars for Founder, Team, and ICO match backend/on-chain reality.
- [ ] **TC-07: Oracle Health Status**: Verify if the Oracle card shows 'Green/Yellow/Red' correctly based on feed staleness.

## 3. Crowdsale Lifecycle
- [ ] **TC-08: Phase 1 Activation**: If Phase 1 is pending, click Activate. Expect: Blockchain transaction pop-up.
- [ ] **TC-09: Pause/Resume Logic**: Toggle 'Pause' on active phase. Expect: Purchase functions blocked on-chain.
- [ ] **TC-10: Force Advance Safety**: Click 'Force Advance' on a future phase. Expect: Red Danger Modal requiring typed phrase `ADVANCE`.
- [ ] **TC-11: CSV Phase Upload**: Drag and drop a valid phase CSV. Expect: 7 public phases staged in the UI.

## 4. Treasury Operations
- [ ] **TC-12: Milestone Release Check**: Simulate a purchase crossing a $1M milestone. Verify: Funds moved to the Admin Wallet.
- [ ] **TC-13: Unsold Token Withdrawal**: Click `withdrawUnsoldTokens` post-ICO. Expect: Remaining balance returns to treasury.
- [ ] **TC-14: Emergency ERC20 Recovery**: Use `withdrawEmergency`. Expect: Recover non-EIT tokens from the distributor.

## 5. Whitelist & Compliance
- [ ] **TC-15: Manual Whitelisting**: Add a new address manually. Verify: `isWhitelisted` on-chain status update.
- [ ] **TC-16: Whitelist Persistence**: Refresh page. Verify: State is recovered from `WhitelistUpdated` events.
- [ ] **TC-17: Auto-Sync Locking**: Check an investor from the Vesting tab. Verify: 'AUTO' tag in Whitelist panel (Disable blocked).

## 6. Vesting & HR
- [ ] **TC-18: Schedule Creation (Irrevocable)**: Create a Founder schedule. Verify: Revocation button hidden.
- [ ] **TC-19: Schedule Creation (Revocable)**: Create a Team schedule. Verify: Revocation button visible.
- [ ] **TC-20: Revocation Logic**: Revoke a team member. Verify: Unvested tokens are returned/cancelled in the contract.

## 7. Ops & Burn
- [ ] **TC-21: Strategic Burn Safety**: Try to burn without the phrase. Expect: Button disabled.
- [ ] **TC-22: Permanent Burn Execution**: Type `PERMANENT BURN` and execute. Verify: On-chain Total Supply decrease.
- [ ] **TC-23: Revenue Settlement**: Click 'Stage Revenue' (25/75 split). Verify: Math matches calculation before execution.

## 8. Referral System
- [ ] **TC-24: Global Switch Toggle**: Change Referral system to 'Inactive'. Verify: Sales no longer trigger rewards.
- [ ] **TC-25: Batch Distribution Chunking**: Select 51 entries. Verify: 2 blockchain transactions triggered (50 + 1).

## 9. Logs & Forensics
- [ ] **TC-26: Panel View Logging**: Switch tabs. Verify: New `PANEL_VIEW` entry in Activity Log.
- [ ] **TC-27: Data Export Logging**: Click 'Export CSV' in Ops. Verify: New `EXPORT_DATA` log entry with IP & Geo info.
- [ ] **TC-28: Audit-of-the-Auditor**: Export the Activity Log. Verify: Action is logged self-referentially.

## 10. Load Testing (Scalability)
- [ ] **TC-29: High-Volume Purchases**: Simulate 100 simultaneous purchase event detections. Verify: Dashboard and Sales Log process without lag/crash.
- [ ] **TC-30: Massive Whitelist**: Inject 1000 addresses into the Whitelist UI. Verify: Table scroll performance and memory stability.
- [ ] **TC-31: Large Referral Batch**: Prepare a batch of 500 wallets. Verify: Batch chunking logic handles 10 distinct transactions (50 per batch).

## 11. Edge Case Tests (Boundary Logic)
- [ ] **TC-32: Multi-Milestone Whale**: Purchase jumps from $900k to $3.2M raised. Verify: 3 milestones ($1M, $2M, $3M) released proportionally.
- [ ] **TC-33: Minimum Purchase ($1)**: Execute a $1 purchase. Verify: Correct fraction of EIT assigned and no rounding errors in treasury.
- [ ] **TC-34: Maximum Phase Purchase**: Purchase the entire remaining supply of a $5M phase in one tx. Verify: Phase transition triggers correctly.

## 12. Failure Scenario Tests (Resilience)
- [ ] **TC-35: Oracle Failure/Staleness**: Simulated stale Oracle price. Verify: Crowdsale UI shows "Oracle Error" or red indicator and blocks buys.
- [ ] **TC-36: RPC Node Latency**: Insert a 15-second delay in RPC responses. Verify: Global Header shows "Red pulse" and "High Latency" warning.
- [ ] **TC-37: Wallet Rejection (User Cancel)**: Initiate a transaction and cancel in MetaMask. Verify: Status Bar shows "Transaction Cancelled" and resets without stuck loading.
- [ ] **TC-38: Gas Estimation Revert**: Simulate a transaction that would fail on-chain. Verify: Admin panel displays the human-readable revert reason instead of a generic error.
