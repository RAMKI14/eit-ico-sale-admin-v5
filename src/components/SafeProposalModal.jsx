import React, { useState } from 'react';
import { Shield, Copy, Check, X } from 'lucide-react';
import { safeProposalBundleToJson } from '../utils/safeExecution';

const copyText = async (text, onDone) => {
    try {
        await navigator.clipboard.writeText(text);
        onDone();
    } catch (error) {
        console.error("Clipboard copy failed", error);
    }
};

const SafeProposalModal = ({ isOpen, proposals = [], title = "Safe Approval Required", onClose }) => {
    const [copiedKey, setCopiedKey] = useState("");

    if (!isOpen || proposals.length === 0) return null;

    const markCopied = (key) => {
        setCopiedKey(key);
        window.setTimeout(() => setCopiedKey(""), 1600);
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4 animate-fade-in">
            <div className="w-full max-w-4xl rounded-2xl border border-accent-gold/30 bg-[#0b0f16] shadow-[0_0_50px_rgba(217,161,30,0.18)] overflow-hidden">
                <div className="flex items-center justify-between border-b border-accent-gold/20 bg-accent-gold/10 px-6 py-4">
                    <div className="flex items-center gap-3">
                        <div className="rounded-xl border border-accent-gold/30 bg-accent-gold/10 p-2 text-accent-gold">
                            <Shield size={22} />
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-white">{title}</h3>
                            <p className="text-xs text-gray-400">Direct execution is disabled. Copy this payload into your Safe workflow.</p>
                        </div>
                    </div>
                    <button onClick={onClose} className="text-gray-400 transition hover:text-white">
                        <X size={22} />
                    </button>
                </div>

                <div className="space-y-5 p-6 max-h-[80vh] overflow-y-auto">
                    <div className="flex flex-wrap items-center gap-3">
                        <span className="rounded-full border border-accent-gold/30 bg-accent-gold/10 px-3 py-1 text-xs font-bold uppercase tracking-widest text-accent-gold">
                            {proposals.length} Safe Tx{proposals.length > 1 ? "s" : ""}
                        </span>
                        <button
                            onClick={() => copyText(safeProposalBundleToJson(proposals), () => markCopied("bundle"))}
                            className="inline-flex items-center gap-2 rounded-lg border border-accent-blue/30 bg-accent-blue/10 px-3 py-2 text-sm font-bold text-accent-blue transition hover:bg-accent-blue hover:text-black"
                        >
                            {copiedKey === "bundle" ? <Check size={16} /> : <Copy size={16} />}
                            Copy Full Bundle
                        </button>
                    </div>

                    {proposals.map((proposal, index) => {
                        const proposalKey = `proposal-${index}`;
                        const calldataKey = `calldata-${index}`;

                        return (
                            <div key={proposalKey} className="rounded-2xl border border-white/8 bg-black/25 p-5">
                                <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                                    <div>
                                        <div className="text-sm font-bold uppercase tracking-widest text-accent-gold">
                                            Tx {index + 1}
                                        </div>
                                        <h4 className="mt-1 text-lg font-bold text-white">{proposal.title}</h4>
                                        <p className="mt-1 text-sm text-gray-400">{proposal.summary}</p>
                                    </div>
                                    <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-gray-300">
                                        <div className="font-bold text-white">{proposal.safeLabel}</div>
                                        <div className="mt-1 break-all font-mono">{proposal.safeAddress || "Configure safe address"}</div>
                                    </div>
                                </div>

                                <div className="grid gap-3 md:grid-cols-2">
                                    <div className="rounded-xl border border-white/8 bg-[#0a0d13] p-3">
                                        <div className="text-[10px] font-bold uppercase tracking-widest text-gray-500">Target</div>
                                        <div className="mt-1 break-all font-mono text-sm text-white">{proposal.target}</div>
                                    </div>
                                    <div className="rounded-xl border border-white/8 bg-[#0a0d13] p-3">
                                        <div className="text-[10px] font-bold uppercase tracking-widest text-gray-500">Method / Value</div>
                                        <div className="mt-1 font-mono text-sm text-white">{proposal.method}</div>
                                        <div className="mt-1 font-mono text-xs text-gray-400">value: {proposal.value}</div>
                                    </div>
                                </div>

                                <div className="mt-3 rounded-xl border border-white/8 bg-[#0a0d13] p-3">
                                    <div className="mb-2 text-[10px] font-bold uppercase tracking-widest text-gray-500">Calldata</div>
                                    <textarea
                                        readOnly
                                        value={proposal.data}
                                        className="h-24 w-full resize-none rounded-lg border border-white/8 bg-black/30 p-3 font-mono text-xs text-gray-300 outline-none"
                                    />
                                </div>

                                <div className="mt-3 flex flex-wrap gap-3">
                                    <button
                                        onClick={() => copyText(JSON.stringify(proposal, null, 2), () => markCopied(proposalKey))}
                                        className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm font-bold text-white transition hover:bg-white hover:text-black"
                                    >
                                        {copiedKey === proposalKey ? <Check size={16} /> : <Copy size={16} />}
                                        Copy Tx JSON
                                    </button>
                                    <button
                                        onClick={() => copyText(proposal.data, () => markCopied(calldataKey))}
                                        className="inline-flex items-center gap-2 rounded-lg border border-accent-gold/30 bg-accent-gold/10 px-3 py-2 text-sm font-bold text-accent-gold transition hover:bg-accent-gold hover:text-black"
                                    >
                                        {copiedKey === calldataKey ? <Check size={16} /> : <Copy size={16} />}
                                        Copy Calldata
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};

export default SafeProposalModal;
