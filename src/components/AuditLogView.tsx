import { useMemo, useState } from 'react';
import { Lock, Search } from 'lucide-react';
import { type AuditAction, type AuditLogEntry } from '../types/forensic';
import { formatFirestoreTimestamp } from '../lib/forensics';

interface AuditLogViewProps {
  logs: AuditLogEntry[];
  loading: boolean;
}

export function AuditLogView({ logs, loading }: AuditLogViewProps) {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<'all' | AuditAction>('all');

  const uniqueActions = useMemo(() => {
    const s = new Set<AuditAction>();
    for (const l of logs) s.add(l.action);
    return Array.from(s).sort();
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (actionFilter !== 'all' && l.action !== actionFilter) return false;
      if (!q) return true;
      return (
        l.summary.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q) ||
        l.caseId.toLowerCase().includes(q) ||
        l.actorEmail.toLowerCase().includes(q)
      );
    });
  }, [logs, search, actionFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">Audit Log</h1>
          <p className="text-sm text-slate-400 mt-1">
            Append-only history of case actions, uploads, imports, hash checks, analysis runs, and exports.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs text-slate-400 whitespace-nowrap">
          <Lock className="w-3.5 h-3.5 text-emerald-400" />
          Edit &amp; delete blocked by Firestore rules
        </span>
      </div>

      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search summaries, case IDs, SHA-256 notes, actors…"
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#111827] border border-[#1E2D45] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
        </div>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value as 'all' | AuditAction)}
          className="px-3 py-2 text-xs bg-[#111827] border border-[#1E2D45] rounded-md text-slate-200 focus:outline-none focus:border-blue-500"
        >
          <option value="all">All Action Types ({logs.length})</option>
          {uniqueActions.map((act) => (
            <option key={act} value={act}>
              {act}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-[#111827] border border-[#1E2D45] rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading audit history…</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <p className="text-sm text-slate-300">No audit entries match the current filter</p>
            <p className="text-xs text-slate-500">
              Actions performed in CaseTrace are automatically recorded as immutable records.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0F172A] text-slate-400 border-b border-[#1E2D45]">
                <tr>
                  <th className="py-3 px-4 font-medium">Timestamp</th>
                  <th className="py-3 px-4 font-medium">Action</th>
                  <th className="py-3 px-4 font-medium">Case</th>
                  <th className="py-3 px-4 font-medium">Summary &amp; Details</th>
                  <th className="py-3 px-4 font-medium">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2D45]">
                {filtered.map((log) => (
                  <tr key={log.logId} className="hover:bg-[#151E31] transition-colors">
                    <td className="py-3 px-4 font-mono text-[11px] tabular-nums text-slate-400 whitespace-nowrap">
                      {formatFirestoreTimestamp(log.createdAt)}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] whitespace-nowrap">
                      <span
                        className={
                          log.action === 'HASH_MISMATCH'
                            ? 'text-rose-400'
                            : log.action === 'HASH_VERIFIED'
                            ? 'text-emerald-400'
                            : log.action === 'DEMO_LOADED' || log.action === 'DEMO_DELETED'
                            ? 'text-amber-400'
                            : 'text-blue-400'
                        }
                      >
                        {log.action}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                      {log.caseId || '—'}
                    </td>
                    <td className="py-3 px-4 max-w-[420px]">
                      <p className="text-slate-100">{log.summary}</p>
                      {log.details && (
                        <p className="text-[11px] text-slate-400 mt-0.5 break-all">{log.details}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-400 whitespace-nowrap">
                      {log.actorEmail || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
