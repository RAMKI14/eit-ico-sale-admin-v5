# EIT Admin Production Safe-Mode Test Cases

## Scope
These test cases cover the production-only behavior introduced for Safe-controlled execution.

## 1. Configuration Detection
- [ ] **PROD-01: Safe Mode Detection**  
  Update `eit-admin-v2/frontend-config.json` with non-empty `ADMIN_SAFE` and `TREASURY_SAFE`.  
  Expect: Treasury, System Controls, Ops, Referral, and Crowdsale governance sections display Safe/proposal-mode messaging.

- [ ] **PROD-02: Local Mode Backward Compatibility**  
  Clear `ADMIN_SAFE` and `TREASURY_SAFE` in a local copy of config.  
  Expect: Existing direct signer execution UI remains available for local testing.

## 2. Treasury Safe Controls
- [ ] **PROD-03: Treasury Transfer Builds Proposal**  
  In Treasury panel, enter token, recipient, amount.  
  Expect: `Build Safe Transfer` opens proposal modal. No wallet transaction is requested.

- [ ] **PROD-04: Unsold Withdraw Builds Proposal**  
  Click Unsold Withdraw.  
  Expect: proposal modal with `withdrawUnsoldTokens()` targeting crowdsale, safe label = Admin Safe.

- [ ] **PROD-05: Distributor Rescue Builds Proposal**  
  Enter stuck token address and trigger rescue.  
  Expect: proposal modal with `withdrawEmergency(token)` targeting distributor, safe label = Treasury Safe / Distributor Owner.

- [ ] **PROD-06: Connected Signer Balances Are Read-Only Context**  
  Treasury balances card still refreshes.  
  Expect: card labels clearly indicate `Connected Signer` balances in safe mode.

## 3. System Controls Safe Gate
- [ ] **PROD-07: Pause Remains Direct**  
  Click Pause / Resume.  
  Expect: real wallet transaction prompt still opens from pauser wallet path.

- [ ] **PROD-08: Refunds Build Proposal**  
  Click Enable Refunds.  
  Expect: no immediate tx request; Safe proposal modal opens for `enableRefunds()`.

- [ ] **PROD-09: Unsold Withdraw Builds Proposal**  
  Click Withdraw Unsold Tokens in System Controls.  
  Expect: Safe proposal modal opens.

- [ ] **PROD-10: Role Grant Builds Proposal**  
  Enter address and click Grant Role.  
  Expect: proposal modal opens with `grantRole(role,address)`.

- [ ] **PROD-11: Role Revoke Builds Proposal**  
  Enter address and click Revoke Role.  
  Expect: proposal modal opens with `revokeRole(role,address)`.

## 4. Referral Distribution Safe Gate
- [ ] **PROD-12: Batch Distribution Builds Chunked Proposals**  
  Select pending referral rows and click batch action.  
  Expect: Safe proposal modal opens with one `distribute(...)` tx per 50 recipients max.

- [ ] **PROD-13: No Direct Distributor Tx In Safe Mode**  
  During referral distribution, MetaMask should not request direct execution from hot wallet.  
  Expect: proposal-only flow.

## 5. Ops Safe Gate
- [ ] **PROD-14: Revenue Settlement Builds Proposal**  
  Stage revenue batch, type `PERMANENT BURN`, execute.  
  Expect: Safe proposal modal for `processRevenueBatch(...)`.

- [ ] **PROD-15: Strategic Burn Builds Proposal**  
  Enter strategic burn amount, type phrase, execute.  
  Expect: Safe proposal modal for token `burn(amount)`.

## 6. Crowdsale Governance Safe Gate
- [ ] **PROD-16: Crowdsale Refund Action Builds Proposal**  
  Trigger refund action from Crowdsale panel.  
  Expect: Safe proposal modal opens.

- [ ] **PROD-17: Force Finalize Builds Proposal**  
  Trigger force end sale from Crowdsale panel.  
  Expect: Safe proposal modal opens for `finalizeSale()`.

- [ ] **PROD-18: Phase Ops Stay Direct**  
  Add phases, enable claim, toggle whitelist mode.  
  Expect: these remain direct operational actions in current model.

## 7. Logging and Audit
- [ ] **PROD-19: Proposal Creation Logged**  
  Build any Safe proposal.  
  Expect: backend activity log contains `CREATE_SAFE_PROPOSAL`.

- [ ] **PROD-20: Legacy Direct Execution Paths Still Log**  
  Run pause/resume or whitelist direct action.  
  Expect: existing audit events still log correctly.

## 8. UX Regression Checks
- [ ] **PROD-21: Safe Proposal Modal Copy Buttons Work**  
  Copy full bundle, tx JSON, calldata.  
  Expect: clipboard actions succeed and visual checkmark appears.

- [ ] **PROD-22: No Layout Regression**  
  Open Safe proposal modal from Treasury, System, Referral, Ops.  
  Expect: modal overlays correctly and closes without leaving UI in broken state.
