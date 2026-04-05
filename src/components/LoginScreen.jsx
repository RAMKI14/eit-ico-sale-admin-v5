import React, { useState } from 'react';
import { Shield, Key } from 'lucide-react';

const LoginScreen = ({ onLogin, isLoading, showNotification }) => {
  const [key, setKey] = useState("");

  const handleLogin = (e) => {
    e.preventDefault();
    if (!key.trim()) {
      showNotification("Please enter your Admin API Key to proceed.", "warning");
      return;
    }
    onLogin(key);
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 shadow-2xl">
        <div className="flex flex-col items-center text-center space-y-4 mb-8">
          <div className="p-4 bg-amber-500/10 rounded-full">
            <Shield className="w-12 h-12 text-amber-500" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white">EIT Admin</h1>
            <p className="text-slate-400 text-sm mt-1">Connect wallet and provide Admin Key</p>
          </div>
        </div>

        <div className="space-y-6">
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-400 uppercase tracking-wider flex items-center gap-2">
              <Key className="w-3 h-3" />
              Admin API Key
            </label>
            <input
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="Enter security key..."
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-4 py-3 text-white placeholder:text-slate-600 focus:outline-none focus:border-amber-500/50 transition-colors"
            />
          </div>

          <button
            onClick={handleLogin}
            disabled={isLoading}
            className="w-full bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold py-4 rounded-xl shadow-lg shadow-amber-500/10 transition-all active:scale-[0.98] flex items-center justify-center gap-2"
          >
            {isLoading ? (
              <div className="w-5 h-5 border-2 border-slate-950/20 border-t-slate-950 rounded-full animate-spin" />
            ) : (
              "Connect Wallet"
            )}
          </button>
        </div>

        <p className="mt-8 text-center text-slate-500 text-xs text-slate-400 font-mono">
          System: Locked <br/>
          Access: Restricted to authorized production signers
        </p>
      </div>
    </div>
  );
};

export default LoginScreen;
