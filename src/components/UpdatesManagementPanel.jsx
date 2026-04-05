import React, { useState, useEffect } from 'react';
import { Megaphone, Plus, Edit, Trash2, CheckCircle2, XCircle, AlertCircle, RefreshCw } from 'lucide-react';
import ConfirmModal from './ConfirmModal';
import addresses from '../frontend-config.json';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';

const UpdatesManagementPanel = ({ adminKey, setStatus }) => {
    const [announcements, setAnnouncements] = useState([]);
    const [auditLogs, setAuditLogs] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [pendingDeleteId, setPendingDeleteId] = useState(null);
    
    // Form State
    const [editingId, setEditingId] = useState(null);
    const [formData, setFormData] = useState({ title: '', content: '', isActive: true, isImportant: false });

    const fetchAnnouncements = async () => {
        setIsLoading(true);
        setStatus?.("Loading Announcements...");
        try {
            const [resActive, resAudit] = await Promise.all([
                fetch(`${API_URL}/announcements`),
                fetch(`${API_URL}/announcements?audit=true`)
            ]);
            if (resActive.ok && resAudit.ok) {
                setAnnouncements(await resActive.json());
                setAuditLogs(await resAudit.json());
                setStatus?.("SYSTEM SECURE & READY");
            } else {
                setStatus?.("Error Loading Announcements");
            }
        } catch (e) {
            console.error(e);
            setStatus?.("Network Error: Failed to load announcements");
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchAnnouncements();
    }, []);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setStatus?.("Saving Announcement...");
        try {
            const headers = { 
                'Content-Type': 'application/json',
                'x-admin-key': adminKey 
            };
            
            let res;
            if (editingId) {
                res = await fetch(`${API_URL}/admin/announcements/${editingId}`, {
                    method: 'PUT',
                    headers,
                    body: JSON.stringify(formData)
                });
            } else {
                res = await fetch(`${API_URL}/admin/announcements`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify(formData)
                });
            }

            if (res.ok) {
                setStatus?.("Announcement Saved Successfully");
                setIsModalOpen(false);
                fetchAnnouncements();
            } else {
                setStatus?.("Error Saving Announcement");
            }
        } catch (error) {
            setStatus?.("Network Error: Failed to save");
            console.error(error);
        }
    };

    const requestDelete = (id) => {
        setPendingDeleteId(id);
    };

    const handleDelete = async (id) => {
        
        setStatus?.("Deleting Announcement...");
        try {
            const res = await fetch(`${API_URL}/admin/announcements/${id}`, {
                method: 'DELETE',
                headers: { 'x-admin-key': adminKey }
            });
            if (res.ok) {
                setStatus?.("Announcement Deleted");
                fetchAnnouncements();
            } else {
                setStatus?.("Error Deleting Announcement");
            }
        } catch (error) {
            console.error(error);
            setStatus?.("Network Error: Failed to delete");
        }
    };

    const toggleStatus = async (announcement, field) => {
        setStatus?.(`Updating ${field}...`);
        try {
            const res = await fetch(`${API_URL}/admin/announcements/${announcement.id}`, {
                method: 'PUT',
                headers: { 
                    'Content-Type': 'application/json',
                    'x-admin-key': adminKey 
                },
                body: JSON.stringify({ [field]: !announcement[field] })
            });
            if (res.ok) {
                setStatus?.("Update Successful");
                fetchAnnouncements();
            } else {
                setStatus?.("Error Updating");
            }
        } catch (error) {
            console.error(error);
            setStatus?.("Network Error: Failed to update");
        }
    };

    const openCreateModal = () => {
        setEditingId(null);
        setFormData({ title: '', content: '', isActive: true, isImportant: false });
        setIsModalOpen(true);
    };

    const openEditModal = (ann) => {
        setEditingId(ann.id);
        setFormData({ title: ann.title, content: ann.content, isActive: ann.isActive, isImportant: ann.isImportant });
        setIsModalOpen(true);
    };

    return (
        <div className="space-y-6">
            {/* Header Actions */}
            <div className="flex justify-between items-center bg-white/5 border border-white/10 p-6 rounded-3xl backdrop-blur-xl">
                <div>
                    <h3 className="text-xl font-bold text-white mb-1 tracking-tight">Platform Updates & Announements</h3>
                    <p className="text-sm font-medium text-gray-400">Manage what users see on their dashboard.</p>
                </div>
                <div className="flex gap-3">
                    <button 
                        onClick={fetchAnnouncements}
                        className="p-3 bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 rounded-xl transition flex items-center justify-center"
                        title="Refresh Data"
                    >
                        <RefreshCw size={20} className={isLoading ? "animate-spin" : ""} />
                    </button>
                    <button 
                        onClick={openCreateModal}
                        className="px-5 py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold rounded-xl shadow-lg shadow-blue-500/25 transition-all flex items-center gap-2"
                    >
                        <Plus size={20} />
                        New Announcement
                    </button>
                </div>
            </div>

            {/* List */}
            <div className="bg-black/40 border border-white/10 rounded-3xl overflow-hidden backdrop-blur-md">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                        <thead className="bg-white/5 border-b border-white/10">
                            <tr>
                                <th className="px-6 py-4 font-bold text-gray-400 uppercase tracking-wider text-xs">Update Details</th>
                                <th className="px-6 py-4 font-bold text-gray-400 uppercase tracking-wider text-xs text-center">Status</th>
                                <th className="px-6 py-4 font-bold text-gray-400 uppercase tracking-wider text-xs text-center">Prioritized</th>
                                <th className="px-6 py-4 font-bold text-gray-400 uppercase tracking-wider text-xs text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                            {announcements.length === 0 ? (
                                <tr>
                                    <td colSpan="4" className="px-6 py-12 text-center text-gray-500 font-medium">
                                        <Megaphone size={32} className="mx-auto mb-3 opacity-20" />
                                        No announcements found. Create one to notify your users.
                                    </td>
                                </tr>
                            ) : (
                                announcements.map((ann) => (
                                    <tr key={ann.id} className="hover:bg-white/[0.02] transition">
                                        <td className="px-6 py-4">
                                            <div className="font-bold text-white text-base mb-1">{ann.title}</div>
                                            <div className="text-gray-400 text-xs line-clamp-1 max-w-lg">{ann.content}</div>
                                            <div className="text-[10px] text-gray-500 mt-2 font-mono">
                                                Published Date: {ann.publishedAt ? new Date(ann.publishedAt).toLocaleString() : new Date(ann.createdAt).toLocaleString()}
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 text-center">
                                            <button 
                                                onClick={() => toggleStatus(ann, 'isActive')}
                                                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-all ${ann.isActive ? 'bg-green-500/10 text-green-400 border border-green-500/30' : 'bg-gray-500/10 text-gray-400 border border-gray-500/30'}`}
                                            >
                                                {ann.isActive ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                                                {ann.isActive ? 'Published' : 'Draft'}
                                            </button>
                                        </td>
                                        <td className="px-6 py-4 text-center">
                                            <button 
                                                onClick={() => toggleStatus(ann, 'isImportant')}
                                                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-all ${ann.isImportant ? 'bg-rose-500/10 text-rose-400 border border-rose-500/30' : 'bg-gray-500/10 text-gray-400 border border-gray-500/30'}`}
                                            >
                                                {ann.isImportant ? <AlertCircle size={12} /> : '-'}
                                                {ann.isImportant ? 'Prioritized' : 'Normal'}
                                            </button>
                                        </td>
                                        <td className="px-6 py-4 text-right">
                                            <div className="flex justify-end gap-2">
                                                <button 
                                                    onClick={() => openEditModal(ann)}
                                                    className="p-2 bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 rounded-lg transition"
                                                    title="Edit"
                                                >
                                                    <Edit size={16} />
                                                </button>
                                                <button 
                                                    onClick={() => requestDelete(ann.id)}
                                                    className="p-2 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-lg transition"
                                                    title="Delete"
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Audit Log / Deleted Announcements */}
            <div className="bg-black/40 border border-white/10 rounded-3xl overflow-hidden backdrop-blur-md">
                <details className="group">
                    <summary className="px-6 py-4 cursor-pointer font-bold text-gray-400 hover:text-white flex justify-between items-center transition bg-white/5">
                        <span className="flex items-center gap-2"><Trash2 size={16} /> Deleted Announcements (Audit Log)</span>
                        <span className="transition transform group-open:rotate-180">▼</span>
                    </summary>
                    <div className="border-t border-white/10 p-6">
                        {auditLogs.length === 0 ? (
                            <p className="text-sm text-gray-500 text-center py-4">No deleted records in the audit log.</p>
                        ) : (
                            <div className="space-y-4">
                                {auditLogs.map((log) => (
                                    <div key={log.id} className="p-4 bg-white/[0.02] border border-white/5 rounded-xl opacity-60 hover:opacity-100 transition">
                                        <div className="flex items-start justify-between mb-2">
                                            <div>
                                                <h4 className="font-bold text-red-400 text-sm line-through decoration-red-500/50">{log.title}</h4>
                                                <p className="text-xs text-gray-400 mt-1 line-clamp-2">{log.content}</p>
                                            </div>
                                            <span className="text-[10px] text-gray-500 font-mono bg-white/5 px-2 py-1 rounded">ID: {log.id}</span>
                                        </div>
                                        <div className="text-[10px] text-gray-500 font-mono flex gap-4 mt-3 pt-3 border-t border-white/5">
                                            <span>Created: {new Date(log.createdAt).toLocaleString()}</span>
                                            {log.publishedAt && <span>Published: {new Date(log.publishedAt).toLocaleString()}</span>}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </details>
            </div>

            {/* Modal */}
            {isModalOpen && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
                    <div className="bg-slate-900 border border-white/10 rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl">
                        <div className="px-6 py-4 border-b border-white/10 flex justify-between items-center bg-white/5">
                            <h2 className="text-xl font-bold text-white flex items-center gap-2">
                                <Megaphone size={20} className="text-blue-400" />
                                {editingId ? 'Edit Announcement' : 'Compose Platform Update'}
                            </h2>
                            <button onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-white transition">
                                <XCircle size={24} />
                            </button>
                        </div>
                        
                        <form onSubmit={handleSubmit} className="p-6 space-y-5">
                            <div>
                                <label className="block text-xs font-bold uppercase tracking-widest text-gray-400 mb-2">Title</label>
                                <input 
                                    type="text" 
                                    required
                                    value={formData.title} 
                                    onChange={e => setFormData({...formData, title: e.target.value})}
                                    className="w-full bg-black/50 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-gray-600 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition"
                                    placeholder="E.g., Token Distribution Event Delayed"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-bold uppercase tracking-widest text-gray-400 mb-2 flex justify-between">
                                    Message Content
                                    <span className="text-[10px] text-blue-400 bg-blue-400/10 px-2 py-0.5 rounded">Markdown Supported</span>
                                </label>
                                <textarea 
                                    required
                                    rows={8}
                                    value={formData.content}
                                    onChange={e => setFormData({...formData, content: e.target.value})}
                                    className="w-full bg-black/50 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-gray-600 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition font-mono text-sm leading-relaxed"
                                    placeholder="Write your announcement here. You can use **bold**, *italics*, and [links](url)."
                                />
                            </div>

                            <div className="flex gap-6 p-4 bg-white/5 rounded-2xl border border-white/5">
                                <label className="flex items-center gap-3 cursor-pointer group">
                                    <div className="relative">
                                        <input 
                                            type="checkbox" 
                                            className="sr-only"
                                            checked={formData.isActive}
                                            onChange={e => setFormData({...formData, isActive: e.target.checked})}
                                        />
                                        <div className={`w-10 h-6 bg-black rounded-full border transition-colors ${formData.isActive ? 'border-green-500' : 'border-white/20'}`}></div>
                                        <div className={`absolute left-1 top-1 w-4 h-4 rounded-full transition-transform ${formData.isActive ? 'transform translate-x-4 bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]' : 'bg-gray-400'}`}></div>
                                    </div>
                                    <span className="text-sm font-bold text-gray-200 group-hover:text-white transition">Publish Immediately</span>
                                </label>

                                <label className="flex items-center gap-3 cursor-pointer group">
                                    <div className="relative">
                                        <input 
                                            type="checkbox" 
                                            className="sr-only"
                                            checked={formData.isImportant}
                                            onChange={e => setFormData({...formData, isImportant: e.target.checked})}
                                        />
                                        <div className={`w-10 h-6 bg-black rounded-full border transition-colors ${formData.isImportant ? 'border-rose-500' : 'border-white/20'}`}></div>
                                        <div className={`absolute left-1 top-1 w-4 h-4 rounded-full transition-transform ${formData.isImportant ? 'transform translate-x-4 bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.6)]' : 'bg-gray-400'}`}></div>
                                    </div>
                                    <span className="text-sm font-bold text-gray-200 group-hover:text-white transition flex items-center gap-1">Very important announcement</span>
                                </label>
                            </div>

                            <div className="flex justify-end gap-3 pt-4 border-t border-white/10">
                                <button 
                                    type="button"
                                    onClick={() => setIsModalOpen(false)}
                                    className="px-6 py-2.5 rounded-xl font-bold text-gray-400 hover:text-white hover:bg-white/5 transition"
                                >
                                    Cancel
                                </button>
                                <button 
                                    type="submit"
                                    className="px-8 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl shadow-[0_0_15px_rgba(37,99,235,0.4)] transition-all"
                                >
                                    {editingId ? 'Save Changes' : 'Publish Update'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Delete Confirmation Modal */}
            <ConfirmModal
                isOpen={pendingDeleteId !== null}
                title="Delete Announcement"
                message="Are you sure you want to delete this announcement? This cannot be undone."
                confirmText="Delete"
                cancelText="Cancel"
                variant="danger"
                onConfirm={() => {
                    const id = pendingDeleteId;
                    setPendingDeleteId(null);
                    handleDelete(id);
                }}
                onCancel={() => setPendingDeleteId(null)}
            />
        </div>
    );
};

export default UpdatesManagementPanel;
