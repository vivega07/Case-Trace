import { useEffect, useMemo, useState } from 'react';
import { Archive, Edit3, FolderOpen, FolderPlus, Search, X } from 'lucide-react';
import {
  APP_LIMITS,
  type AppSection,
  type CaseRecord,
  type CaseStatus,
} from '../types/forensic';
import { formatFirestoreTimestamp } from '../lib/forensics';

interface CasesViewProps {
  cases: CaseRecord[];
  activeCaseId: string | null;
  busy: boolean;
  openCreateInitially?: boolean;
  onCloseCreateInitially?: () => void;
  onCreateCase: (data: {
    title: string;
    description: string;
    incidentDate: string;
    status: CaseStatus;
    investigatorNotes: string;
  }) => Promise<void>;
  onUpdateCase: (
    caseRecord: CaseRecord,
    updates: {
      title: string;
      description: string;
      incidentDate: string;
      status: CaseStatus;
      investigatorNotes: string;
    }
  ) => Promise<void>;
  onSelectCase: (caseId: string, navigateTo?: AppSection) => void;
}

export function CasesView({
  cases,
  activeCaseId,
  busy,
  openCreateInitially,
  onCloseCreateInitially,
  onCreateCase,
  onUpdateCase,
  onSelectCase,
}: CasesViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CaseStatus>('all');
  const [showCreateForm, setShowCreateForm] = useState(Boolean(openCreateInitially));
  const [editingCase, setEditingCase] = useState<CaseRecord | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [incidentDate, setIncidentDate] = useState(new Date().toISOString().slice(0, 10));
  const [status, setStatus] = useState<CaseStatus>('active');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (openCreateInitially) {
      setEditingCase(null);
      setTitle('');
      setDescription('');
      setIncidentDate(new Date().toISOString().slice(0, 10));
      setStatus('active');
      setNotes('');
      setFormError(null);
      setShowCreateForm(true);
    }
  }, [openCreateInitially]);

  const filteredCases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cases.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.caseId.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
      );
    });
  }, [cases, search, statusFilter]);

  const openCreate = () => {
    setEditingCase(null);
    setTitle('');
    setDescription('');
    setIncidentDate(new Date().toISOString().slice(0, 10));
    setStatus('active');
    setNotes('');
    setFormError(null);
    setShowCreateForm(true);
  };

  const openEdit = (c: CaseRecord) => {
    setShowCreateForm(false);
    setEditingCase(c);
    setTitle(c.title);
    setDescription(c.description);
    setIncidentDate(c.incidentDate);
    setStatus(c.status);
    setNotes(c.investigatorNotes);
    setFormError(null);
  };

  const closeModal = () => {
    setShowCreateForm(false);
    setEditingCase(null);
    setFormError(null);
    onCloseCreateInitially?.();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('Case title is required.');
      return;
    }
    setFormError(null);
    try {
      if (editingCase) {
        await onUpdateCase(editingCase, {
          title,
          description,
          incidentDate,
          status,
          investigatorNotes: notes,
        });
      } else {
        await onCreateCase({
          title,
          description,
          incidentDate,
          status,
          investigatorNotes: notes,
        });
      }
      closeModal();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save case.');
    }
  };

  const handleArchive = async (c: CaseRecord) => {
    await onUpdateCase(c, {
      title: c.title,
      description: c.description,
      incidentDate: c.incidentDate,
      status: 'archived',
      investigatorNotes: c.investigatorNotes,
    });
  };

  const isModalOpen = showCreateForm || Boolean(editingCase);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">Case Management</h1>
          <p className="text-sm text-slate-400 mt-1">
            Create, search, edit, and archive investigation cases. Real cases are archived rather than erased.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          New Case
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by case ID, title, or description…"
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#111827] border border-[#1E2D45] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#111827] border border-[#1E2D45] rounded-md overflow-x-auto">
          {(['all', 'active', 'under_review', 'closed', 'archived'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                statusFilter === st
                  ? 'bg-[#1E2D45] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {st === 'all' ? 'All' : st.replace('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase())}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-[#111827] border border-[#1E2D45] rounded-lg overflow-hidden">
        {filteredCases.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm text-slate-200">
              {cases.length === 0 ? 'No cases created yet' : 'No cases match the active filter'}
            </p>
            <p className="text-xs text-slate-500">
              {cases.length === 0
                ? 'Click "New Case" to generate a unique Case ID and start uploading evidence.'
                : 'Try clearing the search query or selecting a different status filter.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0F172A] text-slate-400 border-b border-[#1E2D45]">
                <tr>
                  <th className="py-3 px-4 font-medium">Case ID</th>
                  <th className="py-3 px-4 font-medium">Title &amp; Origin</th>
                  <th className="py-3 px-4 font-medium">Incident Date</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Evidence</th>
                  <th className="py-3 px-4 font-medium text-right">Events</th>
                  <th className="py-3 px-4 font-medium text-right">Pending Flags</th>
                  <th className="py-3 px-4 font-medium">Updated</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2D45]">
                {filteredCases.map((c) => {
                  const isActive = c.caseId === activeCaseId;
                  return (
                    <tr
                      key={c.caseId}
                      className={`${isActive ? 'bg-blue-950/20' : 'hover:bg-[#151E31]'} transition-colors`}
                    >
                      <td className="py-3 px-4 font-mono text-blue-400 whitespace-nowrap">
                        {c.caseId}
                      </td>
                      <td className="py-3 px-4 max-w-[300px]">
                        <p className="text-slate-100 font-medium truncate">{c.title}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                          {c.isDemo ? 'Synthetic Demo · ' : ''}
                          {c.description || 'No description'}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                        {c.incidentDate || '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={
                            c.status === 'active'
                              ? 'text-emerald-400 font-medium'
                              : c.status === 'under_review'
                              ? 'text-amber-400 font-medium'
                              : c.status === 'archived'
                              ? 'text-slate-500'
                              : 'text-slate-300'
                          }
                        >
                          {c.status.replace('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase())}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                        {c.evidenceCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                        {c.eventCount}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums ${
                          c.pendingFlagCount > 0 ? 'text-amber-400' : 'text-slate-400'
                        }`}
                      >
                        {c.pendingFlagCount}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatFirestoreTimestamp(c.updatedAt)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectCase(c.caseId, 'evidence')}
                            title="Open Case Workspace"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-200 bg-[#151E31] hover:bg-[#1E2D45] border border-[#25344F] rounded transition-colors"
                          >
                            <FolderOpen className="w-3 h-3" />
                            Open
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(c)}
                            title="Edit Case"
                            className="p-1.5 text-slate-400 hover:text-slate-100 rounded hover:bg-[#1E2D45] transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {c.status !== 'archived' && (
                            <button
                              type="button"
                              onClick={() => void handleArchive(c)}
                              title="Archive Case"
                              className="p-1.5 text-slate-400 hover:text-amber-400 rounded hover:bg-[#1E2D45] transition-colors"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#111827] border border-[#25344F] rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-[#1E2D45] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">
                {editingCase ? `Edit Case · ${editingCase.caseId}` : 'Create New Investigation Case'}
              </h2>
              <button
                type="button"
                onClick={closeModal}
                className="text-slate-400 hover:text-slate-100 p-1"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
              {formError && (
                <div className="p-3 text-xs text-rose-200 bg-rose-950/50 border border-rose-800/60 rounded-md">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Case Title *
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={APP_LIMITS.CASE_TITLE_MAX}
                  required
                  placeholder="e.g., North Depot Unauthorized Access Review"
                  className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Incident Reference Date
                  </label>
                  <input
                    type="date"
                    value={incidentDate}
                    onChange={(e) => setIncidentDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as CaseStatus)}
                    className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 focus:outline-none focus:border-blue-500"
                  >
                    <option value="active">Active</option>
                    <option value="under_review">Under Review</option>
                    <option value="closed">Closed</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Description / Scope
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={APP_LIMITS.CASE_DESC_MAX}
                  rows={3}
                  placeholder="Summarize the scope, sources expected, and investigative objective."
                  className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Investigator Notes (Kept Separate From Raw Evidence)
                </label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={APP_LIMITS.NOTES_MAX}
                  rows={3}
                  placeholder="Record hypotheses, follow-up actions, or timezone verification notes."
                  className="w-full px-3 py-2 text-xs bg-[#0B1120] border border-[#25344F] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>

              {!editingCase && (
                <p className="text-[11px] text-slate-400">
                  A unique Case ID (format <span className="font-mono">CT-YYYY-XXXXXX</span>) will be generated automatically upon creation.
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1E2D45]">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-slate-100 rounded-md transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-60 rounded-md transition-colors"
                >
                  {busy ? 'Saving…' : editingCase ? 'Save Changes' : 'Create Case'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
