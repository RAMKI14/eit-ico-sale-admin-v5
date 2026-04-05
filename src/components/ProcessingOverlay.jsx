import React, { useState, useEffect } from 'react';
import { Loader2, CheckCircle2, XCircle, Clock } from 'lucide-react';
import { MESSAGES } from '../constants/messages';

const ProcessingOverlay = ({ isOpen, status, message, onDismiss }) => {
  const [stage, setStage] = useState('initiating'); // initiating -> processing -> result
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setVisible(true);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen && !visible) {
      setStage('initiating');
      return;
    }

    const lowerMsg = (message || "").toLowerCase();
    const isError = lowerMsg.includes('error') || lowerMsg.includes('failed') || lowerMsg.includes('cancelled') || lowerMsg.includes('rejected');
    const isSuccess = lowerMsg.includes('✅') || lowerMsg.includes('success') || lowerMsg.includes('live') || lowerMsg.includes('paused') || lowerMsg.includes('locked') || lowerMsg.includes('revoked') || lowerMsg.includes('updated');

    if (isError || isSuccess) {
      setStage('result');
    } else if (lowerMsg.includes('processing') || lowerMsg.includes('confirming') || lowerMsg.includes('pending') || lowerMsg.includes('creating') || lowerMsg.includes('saving') || lowerMsg.includes('revoking') || lowerMsg.includes('whitelisting')) {
      setStage('processing');
    }
  }, [isOpen, visible, message]);

  // Auto-dismiss: when processing ends (isOpen goes false) but we have a result, keep showing for 3s
  useEffect(() => {
    if (!isOpen && visible && stage === 'result') {
      const timer = setTimeout(() => {
        setVisible(false);
        setStage('initiating');
        if (onDismiss) onDismiss();
      }, 6000);
      return () => clearTimeout(timer);
    }
    if (!isOpen && visible && stage !== 'result') {
      // No result stage reached, just close
      setVisible(false);
      setStage('initiating');
    }
  }, [isOpen, visible, stage]);

  const handleClose = () => {
    setVisible(false);
    setStage('initiating');
    if (onDismiss) onDismiss();
  };

  if (!visible) return null;

  const lowerMsg = (message || "").toLowerCase();
  const isError = lowerMsg.includes('error') || lowerMsg.includes('failed') || lowerMsg.includes('cancelled') || lowerMsg.includes('rejected');
  const isSuccess = lowerMsg.includes('✅') || lowerMsg.includes('success') || lowerMsg.includes('live') || lowerMsg.includes('paused') || lowerMsg.includes('locked') || lowerMsg.includes('revoked') || lowerMsg.includes('updated');

  // Pick a message from the MESSAGES constants if we detect a known pattern
  const getResultMessage = () => {
    if (message) return message;
    if (isSuccess) return MESSAGES.SUCCESS_GENERIC;
    if (isError) return MESSAGES.ERR_GENERIC + "Transaction failed";
    return "ESTABLISHING SECURE PROTOCOL...";
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center animate-fade-in-blur bg-black/80">
      <div className="max-w-md w-full mx-4 glass-panel p-8 border-white/10 flex flex-col items-center text-center relative">
        
        {/* CLOSE BUTTON (only on result stage) */}
        {stage === 'result' && (
          <button
            onClick={handleClose}
            className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-gray-400 hover:text-white transition-all border border-white/10 hover:border-white/20"
            title="Close"
          >
            ✕
          </button>
        )}
        
        {/* ANIMATION SECTION */}
        <div className="mb-8 relative h-20 flex items-center justify-center">
          {stage === 'initiating' && (
            <div className="w-12 h-12 bg-blue-500 rounded-full animate-process-pulse shadow-[0_0_20px_rgba(59,130,246,0.5)]"></div>
          )}

          {stage === 'processing' && (
            <div className="flex flex-col items-center">
              <Loader2 className="w-12 h-12 text-blue-500 animate-spin mb-4" />
              <div className="animate-dots-flow text-blue-500">
                <span></span><span></span><span></span>
              </div>
            </div>
          )}

          {stage === 'result' && (
            <div className="animate-in zoom-in duration-300">
              {isSuccess ? (
                <CheckCircle2 className="w-16 h-16 text-green-500 drop-shadow-[0_0_10px_rgba(34,197,94,0.5)]" />
              ) : (
                <XCircle className="w-16 h-16 text-red-500 drop-shadow-[0_0_10px_rgba(239,68,68,0.5)]" />
              )}
            </div>
          )}
        </div>

        {/* TEXT SECTION */}
        <div className="space-y-3">
          <h3 className="text-xl font-bold tracking-tight text-white uppercase">
            {stage === 'result' ? (isSuccess ? "COMPLETE" : "ACTION FAILED") : "SYSTEM PROCESSING"}
          </h3>
          
          <div className="py-2 px-4 rounded-lg bg-white/5 border border-white/10 inline-block">
            <p className={`text-sm font-mono tracking-wider ${stage === 'result' ? (isSuccess ? 'text-green-400' : 'text-red-400') : 'text-blue-400'}`}>
              {getResultMessage()}
            </p>
          </div>

          {stage === 'result' && !isOpen && (
            <p className="text-xs text-gray-500 uppercase tracking-widest font-black flex items-center justify-center gap-2 animate-pulse">
              Auto-closing...
            </p>
          )}

          {stage !== 'result' && (
            <p className="text-xs text-gray-500 uppercase tracking-widest font-black flex items-center justify-center gap-2">
              <Clock size={12} />
              DO NOT REFRESH OR CLOSE COMMAND CENTER
            </p>
          )}
        </div>

        {/* DECORATIVE ELEMENTS */}
        <div className="mt-8 flex gap-1">
          <div className={`w-8 h-1 rounded-full ${stage === 'result' ? (isSuccess ? 'bg-green-500/30' : 'bg-red-500/30') : 'bg-blue-500/30'}`}></div>
          <div className={`w-2 h-1 rounded-full ${stage === 'result' ? (isSuccess ? 'bg-green-500' : 'bg-red-500') : 'bg-blue-500'}`}></div>
          <div className={`w-12 h-1 rounded-full ${stage === 'result' ? (isSuccess ? 'bg-green-500/30' : 'bg-red-500/30') : 'bg-blue-500/30'}`}></div>
        </div>
      </div>
    </div>
  );
};

export default ProcessingOverlay;
