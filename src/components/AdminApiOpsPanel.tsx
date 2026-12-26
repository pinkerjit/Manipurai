/**
 * SAYOL AI – Admin Unified API Operations Panel
 * Manages hashed API keys, rate limits/quotas, request tracing & cache monitoring,
 * index rebuilds, and dictionary backup/restore snapshots.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  KeyRound,
  Activity,
  Database,
  RefreshCw,
  Copy,
  Check,
  ShieldAlert,
  Trash2,
  Plus,
  RotateCcw,
  ExternalLink,
  CheckCircle2,
  Clock,
  Zap,
  Save,
} from 'lucide-react';

interface AdminApiOpsPanelProps {
  onStatusMessage: (msg: string) => void;
  onRefreshParent: () => void;
  onOpenDeveloperPortal?: () => void;
}

const SCOPE_OPTIONS = [
  'dictionary:read',
  'lookup:read',
  'translation:read',
  'speech:read',
  'feedback:write',
  'admin:manage',
];

export const AdminApiOpsPanel: React.FC<AdminApiOpsPanelProps> = ({
  onStatusMessage,
  onRefreshParent,
  onOpenDeveloperPortal,
}) => {
  const [subTab, setSubTab] = useState<'keys' | 'monitoring' | 'backups'>('keys');
  const [loading, setLoading] = useState(false);

  // API Keys State
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [keyName, setKeyName] = useState('');
  const [keyOwner, setKeyOwner] = useState('dev@sayol.ai');
  const [keyEnv, setKeyEnv] = useState<'live' | 'test'>('live');
  const [keyRateLimit, setKeyRateLimit] = useState(60);
  const [keyQuota, setKeyQuota] = useState(50000);
  const [keyExpiryDays, setKeyExpiryDays] = useState(90);
  const [selectedScopes, setSelectedScopes] = useState<string[]>([
    'dictionary:read',
    'lookup:read',
    'translation:read',
    'speech:read',
  ]);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<{ rawKey: string; prefix: string; name: string } | null>(null);
  const [copiedNewKey, setCopiedNewKey] = useState(false);
  const [editingKeyId, setEditingKeyId] = useState<string | null>(null);
  const [editRate, setEditRate] = useState<number>(60);
  const [editQuota, setEditQuota] = useState<number>(50000);

  // Monitoring State
  const [monitoring, setMonitoring] = useState<any>(null);

  // Backups State
  const [backups, setBackups] = useState<any[]>([]);
  const [backupLabel, setBackupLabel] = useState('');

  const loadOpsData = useCallback(async () => {
    setLoading(true);
    try {
      const [keysRes, monRes, bkpRes] = await Promise.all([
        fetch('/api/v1/admin/api-keys'),
        fetch('/api/v1/admin/monitoring'),
        fetch('/api/v1/admin/backups'),
      ]);
      if (keysRes.ok) {
        const kd = await keysRes.json();
        setApiKeys(kd.keys || []);
      }
      if (monRes.ok) {
        setMonitoring(await monRes.json());
      }
      if (bkpRes.ok) {
        const bd = await bkpRes.json();
        setBackups(bd.backups || []);
      }
    } catch (e) {
      console.error('Failed to load API ops data:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOpsData();
  }, [loadOpsData]);

  const toggleScope = (scope: string) => {
    setSelectedScopes(prev =>
      prev.includes(scope) ? prev.filter(s => s !== scope) : [...prev, scope]
    );
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName.trim()) return;
    try {
      const res = await fetch('/api/v1/admin/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: keyName.trim(),
          ownerEmail: keyOwner.trim() || 'dev@sayol.ai',
          scopes: selectedScopes.length > 0 ? selectedScopes : ['dictionary:read', 'lookup:read'],
          rateLimitPerMin: Number(keyRateLimit) || 60,
          monthlyQuota: Number(keyQuota) || 50000,
          expiresInDays: Number(keyExpiryDays) || 90,
          env: keyEnv,
        }),
      });
      const data = await res.json();
      if (res.ok && data.rawKey) {
        setNewlyCreatedKey({
          rawKey: data.rawKey,
          prefix: data.key.keyPrefix,
          name: data.key.name,
        });
        setKeyName('');
        onStatusMessage(`Issued new API key "${data.key.name}" (${data.key.keyPrefix}). Only its SHA-256 hash is stored.`);
        await loadOpsData();
      }
    } catch (err) {
      console.error('Create key failed:', err);
    }
  };

  const handleCopyNewKey = async () => {
    if (!newlyCreatedKey) return;
    try {
      await navigator.clipboard.writeText(newlyCreatedKey.rawKey);
      setCopiedNewKey(true);
      setTimeout(() => setCopiedNewKey(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSaveKeyLimits = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/admin/api-keys/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rateLimitPerMin: Number(editRate) || 60,
          monthlyQuota: Number(editQuota) || 50000,
        }),
      });
      if (res.ok) {
        setEditingKeyId(null);
        onStatusMessage('Updated API key rate limit and monthly quota.');
        await loadOpsData();
      }
    } catch (err) {
      console.error('Update key limits failed:', err);
    }
  };

  const handleRevokeKey = async (id: string, prefix: string) => {
    try {
      const res = await fetch(`/api/v1/admin/api-keys/${id}/revoke`, { method: 'POST' });
      if (res.ok) {
        onStatusMessage(`Revoked API key ${prefix}. Immediate rejection (403) is now active.`);
        await loadOpsData();
      }
    } catch (err) {
      console.error('Revoke key failed:', err);
    }
  };

  const handleInvalidateCache = async () => {
    try {
      const res = await fetch('/api/v1/admin/cache/invalidate', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        onStatusMessage(
          `Invalidated ${data.invalidatedEntries} cached responses and rebuilt lexical indexes (${data.indexes?.publishedWords ?? 0} words).`
        );
        await loadOpsData();
      }
    } catch (err) {
      console.error('Cache invalidation failed:', err);
    }
  };

  const handleCreateBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/v1/admin/backups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: backupLabel.trim() || undefined }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setBackupLabel('');
        onStatusMessage(`Created snapshot backup "${data.backup.label}".`);
        await loadOpsData();
      }
    } catch (err) {
      console.error('Backup creation failed:', err);
    }
  };

  const handleRestoreBackup = async (id: string, label: string) => {
    try {
      const res = await fetch(`/api/v1/admin/backups/${id}/restore`, { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        onStatusMessage(`Restored dictionary snapshot "${label}" (${data.restoredVersion}). Indexes rebuilt.`);
        await loadOpsData();
        onRefreshParent();
      }
    } catch (err) {
      console.error('Backup restore failed:', err);
    }
  };

  return (
    <div className="glass-panel rounded-3xl p-6 md:p-8 border border-[#D4EAF8] dark:border-[#213652] space-y-6">
      {/* Header & Sub-tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#E6F3FC] dark:border-[#213652]">
        <div>
          <h3 className="text-lg font-extrabold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2">
            <KeyRound size={18} className="text-[#3BB273]" />
            <span>Unified API Access, Monitoring & Backups</span>
          </h3>
          <p className="text-xs text-[#4D657C] dark:text-[#8FB0CE] mt-0.5">
            Issue hashed API keys, enforce quotas & scopes, trace live requests, manage cache, and restore backups.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-2xl bg-[#EBF6FE] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652]">
            {[
              { id: 'keys', label: 'API Keys', icon: KeyRound },
              { id: 'monitoring', label: 'Monitoring & Traces', icon: Activity },
              { id: 'backups', label: 'Backups & Cache', icon: Database },
            ].map(tab => {
              const Icon = tab.icon;
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setSubTab(tab.id as any)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                    active
                      ? 'bg-white dark:bg-[#142238] text-[#142333] dark:text-[#F0F8FF] shadow-xs'
                      : 'text-[#4D657C] dark:text-[#8FB0CE] hover:bg-[#DCF0FD]'
                  }`}
                >
                  <Icon size={13} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <button
            onClick={loadOpsData}
            disabled={loading}
            className="p-2 rounded-xl border border-[#D4EAF8] dark:border-[#213652] bg-white dark:bg-[#0F1B2E] text-[#4D657C] hover:bg-[#EBF6FE]"
            title="Refresh API metrics"
            aria-label="Refresh API metrics"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>

          {onOpenDeveloperPortal && (
            <button
              onClick={onOpenDeveloperPortal}
              className="px-3 py-2 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] text-xs font-bold flex items-center gap-1.5"
            >
              <ExternalLink size={13} />
              <span>API Docs</span>
            </button>
          )}
        </div>
      </div>

      {/* 1. API KEYS MANAGEMENT */}
      {subTab === 'keys' && (
        <div className="space-y-6">
          {/* One-Time Key Reveal Banner */}
          {newlyCreatedKey && (
            <div className="p-4 rounded-2xl bg-[#EBF6FE] dark:bg-[#1B2A1B] border-2 border-[#3BB273] space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#142333] dark:text-[#F0F8FF]">
                  <ShieldAlert size={16} className="text-[#3BB273]" />
                  <span>Save API key for "{newlyCreatedKey.name}" now — it will not be shown again</span>
                </div>
                <button
                  onClick={() => setNewlyCreatedKey(null)}
                  className="text-xs text-[#4D657C] hover:text-[#142333] font-bold"
                >
                  Dismiss
                </button>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <code className="flex-1 px-3 py-2 rounded-xl bg-[#0B1422] text-[#DDF2FF] font-mono text-xs break-all select-all">
                  {newlyCreatedKey.rawKey}
                </code>
                <button
                  onClick={handleCopyNewKey}
                  className="px-4 py-2 rounded-xl bg-[#3BB273] hover:bg-[#329b64] text-white font-bold text-xs flex items-center justify-center gap-1.5 shrink-0"
                >
                  {copiedNewKey ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedNewKey ? 'Copied' : 'Copy Key'}</span>
                </button>
              </div>
              <p className="text-[11px] text-[#4D657C] dark:text-[#8FB0CE]">
                Only a SHA-256 cryptographic hash is retained on the server.
              </p>
            </div>
          )}

          {/* Create API Key Form */}
          <form
            onSubmit={handleCreateKey}
            className="p-5 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] space-y-4"
          >
            <div className="text-xs font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-1.5">
              <Plus size={14} className="text-[#3BB273]" />
              <span>Issue New API Key</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-[#4D657C] dark:text-[#8FB0CE] mb-1">Key Name</label>
                <input
                  type="text"
                  required
                  value={keyName}
                  onChange={e => setKeyName(e.target.value)}
                  placeholder="e.g. Mobile App Prod"
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[#142333] dark:text-[#F0F8FF]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4D657C] dark:text-[#8FB0CE] mb-1">Owner Email</label>
                <input
                  type="email"
                  value={keyOwner}
                  onChange={e => setKeyOwner(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[#142333] dark:text-[#F0F8FF]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4D657C] dark:text-[#8FB0CE] mb-1">Environment</label>
                <select
                  value={keyEnv}
                  onChange={e => setKeyEnv(e.target.value as 'live' | 'test')}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[#142333] dark:text-[#F0F8FF]"
                >
                  <option value="live">Live (sayol_live_...)</option>
                  <option value="test">Test (sayol_test_...)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-[#4D657C] dark:text-[#8FB0CE] mb-1">Rate Limit / min</label>
                <input
                  type="number"
                  min={5}
                  max={10000}
                  value={keyRateLimit}
                  onChange={e => setKeyRateLimit(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[#142333] dark:text-[#F0F8FF]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4D657C] dark:text-[#8FB0CE] mb-1">Monthly Quota</label>
                <input
                  type="number"
                  min={100}
                  max={10000000}
                  value={keyQuota}
                  onChange={e => setKeyQuota(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[#142333] dark:text-[#F0F8FF]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4D657C] dark:text-[#8FB0CE] mb-1">Expires In (days)</label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={keyExpiryDays}
                  onChange={e => setKeyExpiryDays(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-[#142333] dark:text-[#F0F8FF]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-[#4D657C] dark:text-[#8FB0CE]">Permission Scopes</div>
              <div className="flex flex-wrap gap-2">
                {SCOPE_OPTIONS.map(scope => {
                  const checked = selectedScopes.includes(scope);
                  return (
                    <button
                      key={scope}
                      type="button"
                      onClick={() => toggleScope(scope)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border transition-colors ${
                        checked
                          ? 'bg-[#DDF2FF] border-[#49B5FF] text-[#142333]'
                          : 'bg-white dark:bg-[#142238] border-[#D4EAF8] dark:border-[#213652] text-[#768EA4]'
                      }`}
                    >
                      {scope}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold text-xs flex items-center gap-1.5 shadow-xs"
              >
                <KeyRound size={14} />
                <span>Generate API Key</span>
              </button>
            </div>
          </form>

          {/* Issued API Keys Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-[#D4EAF8] dark:border-[#213652] text-[#768EA4]">
                  <th className="py-2.5 font-bold">Name & Owner</th>
                  <th className="py-2.5 font-bold">Prefix (Hashed)</th>
                  <th className="py-2.5 font-bold">Scopes</th>
                  <th className="py-2.5 font-bold">Rate / Quota</th>
                  <th className="py-2.5 font-bold">Usage</th>
                  <th className="py-2.5 font-bold">Status</th>
                  <th className="py-2.5 font-bold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                {apiKeys.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#768EA4]">
                      No external API keys issued yet. Create one above to grant scoped access.
                    </td>
                  </tr>
                ) : (
                  apiKeys.map(k => {
                    const isEditing = editingKeyId === k.id;
                    return (
                      <tr key={k.id}>
                        <td className="py-3 pr-3">
                          <div className="font-bold text-[#142333] dark:text-[#F0F8FF]">{k.name}</div>
                          <div className="text-[10px] text-[#768EA4]">{k.ownerEmail}</div>
                        </td>
                        <td className="py-3 pr-3 font-mono text-[11px] text-[#4D657C] dark:text-[#5EC8FF]">
                          {k.keyPrefix}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="flex flex-wrap gap-1 max-w-[200px]">
                            {(k.scopes || []).map((s: string) => (
                              <span
                                key={s}
                                className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-[#EBF6FE] dark:bg-[#142238] text-[#4D657C] dark:text-[#5EC8FF]"
                              >
                                {s}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          {isEditing ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                value={editRate}
                                onChange={e => setEditRate(Number(e.target.value))}
                                className="w-16 px-2 py-1 rounded border border-[#49B5FF] bg-white dark:bg-[#0F1B2E] text-[11px]"
                                aria-label="Edit rate limit per minute"
                              />
                              <input
                                type="number"
                                value={editQuota}
                                onChange={e => setEditQuota(Number(e.target.value))}
                                className="w-24 px-2 py-1 rounded border border-[#49B5FF] bg-white dark:bg-[#0F1B2E] text-[11px]"
                                aria-label="Edit monthly quota"
                              />
                            </div>
                          ) : (
                            <div>
                              <div>{k.rateLimitPerMin}/min</div>
                              <div className="text-[10px] text-[#768EA4]">
                                {Number(k.monthlyQuota).toLocaleString()}/mo
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-semibold">{k.requestsThisMonth} / {k.totalRequests}</div>
                          <div className="text-[10px] text-[#768EA4]">mo / total</div>
                        </td>
                        <td className="py-3 pr-3">
                          <span
                            className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full ${
                              k.status === 'active'
                                ? 'bg-[#3BB273]/20 text-[#227e4c] dark:text-[#6fd99f]'
                                : k.status === 'revoked'
                                ? 'bg-[#E25D5D]/20 text-[#b83737] dark:text-[#f28b8b]'
                                : 'bg-[#F4B740]/20 text-[#9c6f16]'
                            }`}
                          >
                            {k.status}
                          </span>
                        </td>
                        <td className="py-3 text-right whitespace-nowrap space-x-1.5">
                          {k.status === 'active' && (
                            <>
                              {isEditing ? (
                                <button
                                  onClick={() => handleSaveKeyLimits(k.id)}
                                  className="px-2.5 py-1 rounded-lg bg-[#3BB273] text-white font-bold text-[11px] inline-flex items-center gap-1"
                                >
                                  <Save size={12} /> Save
                                </button>
                              ) : (
                                <button
                                  onClick={() => {
                                    setEditingKeyId(k.id);
                                    setEditRate(k.rateLimitPerMin);
                                    setEditQuota(k.monthlyQuota);
                                  }}
                                  className="px-2.5 py-1 rounded-lg border border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] hover:bg-[#EBF6FE] font-bold text-[11px]"
                                >
                                  Limits
                                </button>
                              )}
                              <button
                                onClick={() => handleRevokeKey(k.id, k.keyPrefix)}
                                className="px-2.5 py-1 rounded-lg border border-[#E25D5D] text-[#E25D5D] hover:bg-[#E25D5D]/10 font-bold text-[11px] inline-flex items-center gap-1"
                              >
                                <Trash2 size={12} /> Revoke
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2. MONITORING & TRACES */}
      {subTab === 'monitoring' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="p-4 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652]">
              <div className="text-[10px] uppercase font-bold text-[#768EA4]">Traced Requests</div>
              <div className="text-2xl font-black text-[#142333] dark:text-[#F0F8FF] mt-1">
                {monitoring?.totalTracedRequests ?? 0}
              </div>
              <div className="text-[10px] text-[#768EA4]">Error rate: {monitoring?.errorRatePercent ?? 0}%</div>
            </div>
            <div className="p-4 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652]">
              <div className="text-[10px] uppercase font-bold text-[#768EA4]">Cache Hit Rate</div>
              <div className="text-2xl font-black text-[#3BB273] mt-1">
                {monitoring?.cache?.hitRatePercent ?? 0}%
              </div>
              <div className="text-[10px] text-[#768EA4]">
                {monitoring?.cache?.hits ?? 0} hits / {monitoring?.cache?.misses ?? 0} misses
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652]">
              <div className="text-[10px] uppercase font-bold text-[#768EA4]">Avg / P95 Latency</div>
              <div className="text-2xl font-black text-[#142333] dark:text-[#F0F8FF] mt-1">
                {monitoring?.avgLatencyMs ?? 0}ms
              </div>
              <div className="text-[10px] text-[#768EA4]">p95: {monitoring?.p95LatencyMs ?? 0}ms</div>
            </div>
            <div className="p-4 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652]">
              <div className="text-[10px] uppercase font-bold text-[#768EA4]">Indexed Words</div>
              <div className="text-2xl font-black text-[#142333] dark:text-[#F0F8FF] mt-1">
                {monitoring?.indexes?.publishedWords ?? 0}
              </div>
              <div className="text-[10px] text-[#768EA4]">
                {monitoring?.indexes?.publishedPhrases ?? 0} phrases • {monitoring?.indexes?.publishedSentences ?? 0} sent.
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652]">
              <div className="text-[10px] uppercase font-bold text-[#768EA4]">Cache Items</div>
              <div className="text-2xl font-black text-[#4F8EF7] mt-1">
                {monitoring?.cache?.size ?? 0}
              </div>
              <div className="text-[10px] text-[#768EA4]">
                {monitoring?.cache?.invalidations ?? 0} invalidations
              </div>
            </div>
          </div>

          {/* Breakdown Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] space-y-2">
              <div className="text-xs font-bold text-[#142333] dark:text-[#F0F8FF]">By Endpoint</div>
              <div className="space-y-1 text-[11px]">
                {Object.entries(monitoring?.byEndpoint || {}).slice(0, 6).map(([ep, count]) => (
                  <div key={ep} className="flex justify-between gap-2">
                    <span className="font-mono text-[#4D657C] dark:text-[#5EC8FF] truncate">{ep}</span>
                    <span className="font-bold">{String(count)}</span>
                  </div>
                ))}
                {Object.keys(monitoring?.byEndpoint || {}).length === 0 && (
                  <div className="text-[#768EA4]">No traced calls yet.</div>
                )}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] space-y-2">
              <div className="text-xs font-bold text-[#142333] dark:text-[#F0F8FF]">Retrieval Tiers</div>
              <div className="space-y-1 text-[11px]">
                {Object.entries(monitoring?.byTier || {}).map(([tier, count]) => (
                  <div key={tier} className="flex justify-between gap-2">
                    <span className="font-mono text-[#4D657C] dark:text-[#5EC8FF] truncate">{tier}</span>
                    <span className="font-bold">{String(count)}</span>
                  </div>
                ))}
                {Object.keys(monitoring?.byTier || {}).length === 0 && (
                  <div className="text-[#768EA4]">No lookup traces yet.</div>
                )}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] space-y-2">
              <div className="text-xs font-bold text-[#142333] dark:text-[#F0F8FF]">Top Queried Terms</div>
              <div className="space-y-1 text-[11px]">
                {(monitoring?.topQueries || []).map((item: any) => (
                  <div key={item.query} className="flex justify-between gap-2">
                    <span className="text-[#4D657C] dark:text-[#5EC8FF] truncate">"{item.query}"</span>
                    <span className="font-bold">{item.count}</span>
                  </div>
                ))}
                {(monitoring?.topQueries || []).length === 0 && (
                  <div className="text-[#768EA4]">No queries recorded yet.</div>
                )}
              </div>
            </div>
          </div>

          {/* Recent Trace Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#142333] dark:text-[#F0F8FF]">Recent Request Traces</span>
              <span className="text-[10px] text-[#768EA4]">Latest 40 requests</span>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-[#D4EAF8] dark:border-[#213652]">
              <table className="w-full text-[11px] text-left">
                <thead>
                  <tr className="bg-[#EBF6FE] dark:bg-[#0F1B2E] border-b border-[#D4EAF8] dark:border-[#213652] text-[#4D657C] dark:text-[#8FB0CE]">
                    <th className="p-2.5 font-bold">Request ID</th>
                    <th className="p-2.5 font-bold">Method & Path</th>
                    <th className="p-2.5 font-bold">Status</th>
                    <th className="p-2.5 font-bold">Cache</th>
                    <th className="p-2.5 font-bold">Latency</th>
                    <th className="p-2.5 font-bold">Caller</th>
                    <th className="p-2.5 font-bold">Tier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6F3FC] dark:divide-[#213652]">
                  {(monitoring?.recentTraces || []).length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-[#768EA4]">
                        No API requests traced yet.
                      </td>
                    </tr>
                  ) : (
                    (monitoring?.recentTraces || []).map((t: any) => (
                      <tr key={t.requestId} className="bg-white dark:bg-[#111F33]">
                        <td className="p-2.5 font-mono text-[#768EA4] whitespace-nowrap">{t.requestId}</td>
                        <td className="p-2.5 font-mono font-semibold text-[#142333] dark:text-[#F0F8FF] whitespace-nowrap">
                          {t.method} {t.path}
                        </td>
                        <td className="p-2.5">
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold ${
                              t.statusCode < 400
                                ? 'bg-[#3BB273]/15 text-[#227e4c] dark:text-[#6fd99f]'
                                : 'bg-[#E25D5D]/15 text-[#b83737] dark:text-[#f28b8b]'
                            }`}
                          >
                            {t.statusCode}
                          </span>
                        </td>
                        <td className="p-2.5 font-mono">{t.cacheStatus}</td>
                        <td className="p-2.5 font-mono flex items-center gap-1">
                          <Clock size={10} className="text-[#768EA4]" /> {t.latencyMs}ms
                        </td>
                        <td className="p-2.5 font-mono text-[#768EA4]">
                          {t.callerType === 'api_key' ? t.keyPrefix || 'api_key' : 'internal'}
                        </td>
                        <td className="p-2.5 font-mono text-[#4D657C] dark:text-[#5EC8FF]">
                          {t.retrievalTier || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. BACKUPS & CACHE CONTROLS */}
      {subTab === 'backups' && (
        <div className="space-y-6">
          {/* Cache Invalidation Action Card */}
          <div className="p-5 rounded-2xl bg-[#F2FAFF] dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-sm font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-1.5">
                <Zap size={16} className="text-[#3BB273]" />
                <span>Response Cache & Lexical Indexes</span>
              </div>
              <p className="text-xs text-[#4D657C] dark:text-[#8FB0CE] mt-0.5">
                Current cache holds {monitoring?.cache?.size ?? 0} entries ({monitoring?.cache?.hitRatePercent ?? 0}% hit rate).
                Rebuild immediately after bulk edits or external imports.
              </p>
            </div>
            <button
              onClick={handleInvalidateCache}
              className="px-4 py-2.5 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold text-xs flex items-center gap-2 shrink-0 shadow-xs"
            >
              <RefreshCw size={14} />
              <span>Invalidate Cache & Rebuild Indexes</span>
            </button>
          </div>

          {/* Create Backup Form */}
          <form
            onSubmit={handleCreateBackup}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 p-4 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652]"
          >
            <input
              type="text"
              value={backupLabel}
              onChange={e => setBackupLabel(e.target.value)}
              placeholder="Snapshot label (e.g. Pre-Release v2.2)"
              className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#F2FAFF] dark:bg-[#142238] border border-[#D4EAF8] dark:border-[#213652] text-xs text-[#142333] dark:text-[#F0F8FF]"
            />
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-[#DDF2FF] hover:bg-[#CBEAFF] text-[#142333] font-bold text-xs flex items-center justify-center gap-1.5 shrink-0"
            >
              <Database size={14} />
              <span>Create Backup Snapshot</span>
            </button>
          </form>

          {/* Backup List */}
          <div className="space-y-2">
            {backups.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#768EA4] rounded-2xl border border-[#D4EAF8] dark:border-[#213652]">
                No database backups created yet.
              </div>
            ) : (
              backups.map(bkp => (
                <div
                  key={bkp.id}
                  className="p-4 rounded-2xl bg-white dark:bg-[#0F1B2E] border border-[#D4EAF8] dark:border-[#213652] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-bold text-[#142333] dark:text-[#F0F8FF] flex items-center gap-2">
                      <CheckCircle2 size={14} className="text-[#3BB273]" />
                      <span>{bkp.label}</span>
                      <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#EBF6FE] dark:bg-[#142238] text-[#4D657C] dark:text-[#5EC8FF]">
                        {bkp.dictionaryVersion}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#768EA4] mt-0.5">
                      {bkp.counts?.words ?? 0} words • {bkp.counts?.phrases ?? 0} phrases • {bkp.counts?.sentences ?? 0} sentences •{' '}
                      By {bkp.createdBy} on {new Date(bkp.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <button
                    onClick={() => handleRestoreBackup(bkp.id, bkp.label)}
                    className="px-3.5 py-2 rounded-xl border border-[#F4B740] text-[#9c6f16] dark:text-[#F4B740] hover:bg-[#F4B740]/10 font-bold text-xs flex items-center gap-1.5 shrink-0"
                  >
                    <RotateCcw size={13} />
                    <span>Restore Snapshot</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
