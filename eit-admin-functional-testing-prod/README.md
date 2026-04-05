# EIT Admin Production Functional Testing Pack

This folder contains the production-oriented validation pack for the Safe-gated admin changes.

Purpose:
- validate that high-risk actions no longer execute directly when Safe addresses are configured
- confirm that fast-path actions still execute directly where intentionally allowed
- provide a repeatable UAT checklist before production go-live

Use this together with:
- `/Users/ramki/Desktop/eit-final-v2/production-multi-sig.md`
- `/Users/ramki/Desktop/eit-final-v2/production-deployment-checklist.md`

Expected production mode:
- `ADMIN_SAFE`, `TREASURY_SAFE`, `DISTRIBUTOR_OWNER` and related keys are present in admin `frontend-config.json`
- Safe-gated panels show proposal-building UX instead of direct transaction execution
- pause/resume, Vesting / HR, whitelist ops remain on the direct operational path
