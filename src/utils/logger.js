export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';

const ACTION_POLICY = {
    LOGIN: { severity: 'INFO', audit: true },
    LOGOUT: { severity: 'INFO', audit: true },
    CREATE_VESTING: { severity: 'WARNING', audit: true },
    REVENUE_BURN: { severity: 'WARNING', audit: true },
    ENABLE_CLAIM: { severity: 'WARNING', audit: true },
    UPDATE_REFERRAL_SETTINGS: { severity: 'WARNING', audit: true },
    ADD_PHASES: { severity: 'WARNING', audit: true },
    PANEL_VIEW: { severity: 'INFO', audit: false },

    PAUSE_SALE: { severity: 'WARNING', audit: true },
    RESUME_SALE: { severity: 'WARNING', audit: true },
    WHITELIST_ADD: { severity: 'WARNING', audit: true },
    WHITELIST_REMOVE: { severity: 'WARNING', audit: true },
    WHITELIST_BATCH_ADD: { severity: 'WARNING', audit: true },
    WHITELIST_BATCH_REMOVE: { severity: 'WARNING', audit: true },
    REVOKE_VESTING: { severity: 'WARNING', audit: true },
    DISTRIBUTE_REFERRAL_REWARDS: { severity: 'WARNING', audit: true },
    PAUSE_SYSTEM: { severity: 'WARNING', audit: true },
    RESUME_SYSTEM: { severity: 'WARNING', audit: true },
    WHITELIST_MODE_ENABLED: { severity: 'WARNING', audit: true },
    EXPORT_DATA: { severity: 'WARNING', audit: true },

    ENABLE_REFUNDS: { severity: 'CRITICAL', audit: true },
    FINALIZE_SALE: { severity: 'CRITICAL', audit: true },
    TRIGGER_REFUNDS: { severity: 'CRITICAL', audit: true },
    EMERGENCY_WITHDRAW: { severity: 'CRITICAL', audit: true },
    GRANT_ROLE: { severity: 'CRITICAL', audit: true },
    REVOKE_ROLE: { severity: 'CRITICAL', audit: true },
    STRATEGIC_BURN: { severity: 'CRITICAL', audit: true },
    WHITELIST_MODE_DISABLED: { severity: 'CRITICAL', audit: true },
    WITHDRAW_UNSOLD: { severity: 'CRITICAL', audit: true },
};

// Cache geo info so we only fetch once per session
let _geoCache = null;

/**
 * Fetch the current public IP + country from ipapi.co.
 * Returns { ip, location } or nulls on failure.
 */
const fetchGeoInfo = async () => {
    if (_geoCache) return _geoCache;
    try {
        const res = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(4000) });
        const data = await res.json();
        _geoCache = {
            ipAddress: data.ip || null,
            location: data.city ? `${data.city}, ${data.country_name}` : (data.country_name || null),
        };
        return _geoCache;
    } catch {
        return { ipAddress: null, location: null };
    }
};

/**
 * Logs an admin action to the backend database.
 *
 * @param {string} admin    - The wallet address of the admin
 * @param {string} action   - Action key (e.g. "PAUSE_SALE")
 * @param {string} details  - Optional human-readable context
 * @param {string} severity - Optional severity level
 * @param {string} ipAddress - Optional IP address
 * @param {string} location - Optional location
 * @param {string} txHash   - Optional blockchain transaction hash
 * @param {string} adminKey - The Admin API security key
 */
export const logAdminActivity = async (admin, action, details = '', severity = null, ipAddress = null, location = null, txHash = null, adminKey = null) => {
    try {
        if (!admin) return;
        const policy = ACTION_POLICY[action];
        if (policy && policy.audit === false) return;

        const sev = severity || policy?.severity || 'INFO';

        // Only collect IP/geo for login and data export events if not provided
        let ip = ipAddress;
        let loc = location;
        if (!ip && (action === 'LOGIN' || action === 'EXPORT_DATA')) {
            const geo = await fetchGeoInfo();
            ip = geo.ipAddress;
            loc = geo.location;
        }

        const headers = { 'Content-Type': 'application/json' };
        if (adminKey) headers['x-admin-key'] = adminKey;

        await fetch(`${API_URL}/activity-logs`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ admin, action, details, severity: sev, ipAddress: ip, location: loc, txHash }),
        });
    } catch (error) {
        console.error('Failed to log admin activity:', error);
    }
};
