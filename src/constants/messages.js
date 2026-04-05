export const MESSAGES = {
  // SYSTEM STATUS
  READY: "System Ready",
  LOADING: "Loading Data...",
  PROCESSING: "Processing Transaction...",
  
  // CONNECTION
  CONNECT_PROMPT: "Connect Wallet",
  CONNECTING: "Connecting...",
  DISCONNECTED: "Logged Out successfully.",
  
  // ERRORS
  ERR_NO_METAMASK: "MetaMask not found! Please install it.",
  ERR_USER_REJECTED: "Connection Cancelled: You rejected the request.",
  ERR_PENDING: "MetaMask is already open! Please check the extension window.",
  ERR_NETWORK: "Network Error: Please check your internet connection.",
  ERR_ACCESS_DENIED: "⛔ ACCESS DENIED: Unauthorized Wallet",
  ERR_GENERIC: "Error: ",

  // SUCCESS
  SUCCESS_PRICE: "✅ Success! Token Price Updated.",
  SUCCESS_SCHEDULE: "✅ Success! Vesting Schedule Created.",
  SUCCESS_BURN: "✅ Success! Tokens Burned & Recycled.",
  SUCCESS_PAUSE: "✅ Sale PAUSED 🛑",
  SUCCESS_UNPAUSE: "✅ Sale LIVE 🟢",
  SUCCESS_GENERIC: "✅ Action Completed Successfully!",

  // ... existing messages ...
  SALE_PAUSED_TITLE: "Sale Temporarily Paused",
  SALE_PAUSED_DESC: "We are currently transitioning between sale phases or performing maintenance. Purchases will resume shortly.",
};