import React from 'react';
import { AlertTriangle, XCircle } from 'lucide-react';

/**
 * Corporate-styled confirmation modal that replaces browser-native window.confirm().
 * Matches the admin dashboard's glassmorphism design language.
 *
 * @param {boolean}  isOpen      - Whether the modal is visible
 * @param {string}   title       - Modal heading (e.g., "Confirm Deletion")
 * @param {string}   message     - Descriptive body text
 * @param {string}   confirmText - Label for the destructive action button (default: "Confirm")
 * @param {string}   cancelText  - Label for the cancel button (default: "Cancel")
 * @param {string}   variant     - Color theme: "danger" (red) | "warning" (amber) — default: "danger"
 * @param {function} onConfirm   - Callback when user confirms
 * @param {function} onCancel    - Callback when user cancels
 */
const ConfirmModal = ({
    isOpen,
    title = 'Are you sure?',
    message = '',
    confirmText = 'Confirm',
    cancelText = 'Cancel',
    variant = 'danger',
    onConfirm,
    onCancel,
}) => {
    if (!isOpen) return null;

    const colors = variant === 'warning'
        ? {
            border: 'border-amber-500/30',
            iconBg: 'bg-amber-500/10',
            iconText: 'text-amber-500',
            btnBg: 'bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500',
            btnShadow: 'shadow-[0_0_20px_rgba(245,158,11,0.3)]',
            glow: 'shadow-amber-500/10',
        }
        : {
            border: 'border-red-500/30',
            iconBg: 'bg-red-500/10',
            iconText: 'text-red-500',
            btnBg: 'bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500',
            btnShadow: 'shadow-[0_0_20px_rgba(239,68,68,0.3)]',
            glow: 'shadow-red-500/10',
        };

    return (
        <div
            className="fixed inset-0 z-[200] flex items-center justify-center p-4"
            style={{ animation: 'fadeIn 0.2s ease' }}
        >
            {/* Backdrop */}
            <div
                className="absolute inset-0 bg-black/70 backdrop-blur-sm"
                onClick={onCancel}
            />

            {/* Modal Card */}
            <div
                className={`relative bg-[#0F0F13]/95 border ${colors.border} rounded-[28px] w-full max-w-md overflow-hidden shadow-2xl ${colors.glow} backdrop-blur-3xl`}
                style={{ animation: 'scaleIn 0.25s ease' }}
            >
                {/* Header */}
                <div className="px-7 pt-7 pb-0 flex items-start gap-4">
                    <div className={`p-3 rounded-2xl ${colors.iconBg} flex-shrink-0`}>
                        <AlertTriangle size={24} className={colors.iconText} />
                    </div>
                    <div className="flex-1">
                        <h3 className="text-lg font-bold text-white tracking-tight">{title}</h3>
                        <p className="text-sm text-gray-400 mt-1.5 leading-relaxed">{message}</p>
                    </div>
                    <button
                        onClick={onCancel}
                        className="p-1.5 hover:bg-white/5 rounded-full transition-colors text-white/20 hover:text-white flex-shrink-0"
                    >
                        <XCircle size={20} />
                    </button>
                </div>

                {/* Actions */}
                <div className="flex justify-end gap-3 px-7 py-5 mt-4 border-t border-white/5">
                    <button
                        onClick={onCancel}
                        className="px-6 py-2.5 rounded-xl font-bold text-gray-400 hover:text-white hover:bg-white/5 transition-all border border-transparent hover:border-white/10"
                    >
                        {cancelText}
                    </button>
                    <button
                        onClick={onConfirm}
                        className={`px-8 py-2.5 ${colors.btnBg} text-white font-bold rounded-xl ${colors.btnShadow} transition-all`}
                    >
                        {confirmText}
                    </button>
                </div>
            </div>

            {/* Inline keyframe animations */}
            <style>{`
                @keyframes fadeIn {
                    from { opacity: 0; }
                    to   { opacity: 1; }
                }
                @keyframes scaleIn {
                    from { opacity: 0; transform: scale(0.92); }
                    to   { opacity: 1; transform: scale(1); }
                }
            `}</style>
        </div>
    );
};

export default ConfirmModal;
