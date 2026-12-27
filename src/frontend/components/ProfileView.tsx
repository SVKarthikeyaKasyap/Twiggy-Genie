import React, { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, MapPin, Trash2 } from 'lucide-react';
import { apiFetch } from '../api.ts';
import type { ApiTokenMeta, Diet, UserAddress, UserProfileData } from '../types.ts';

interface ProfileViewProps {
  user: UserProfileData;
  onProfileUpdated: (updated: UserProfileData) => void;
}

const DIET_OPTIONS: Array<{ value: Diet; label: string }> = [
  { value: 'veg', label: 'Vegetarian (no egg/meat)' },
  { value: 'jain', label: 'Jain (verified only)' },
  { value: 'eggetarian', label: 'Eggetarian (veg + egg)' },
  { value: 'nonveg', label: 'Non-vegetarian' },
];

const ALLERGEN_OPTIONS = [
  { code: 'peanut', label: 'Peanuts' },
  { code: 'tree_nut', label: 'Tree Nuts' },
  { code: 'dairy', label: 'Dairy' },
  { code: 'egg', label: 'Egg' },
  { code: 'gluten', label: 'Gluten' },
  { code: 'soy', label: 'Soy' },
  { code: 'shellfish', label: 'Shellfish' },
];

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];

export const ProfileView: React.FC<ProfileViewProps> = ({ user, onProfileUpdated }) => {
  const [diet, setDiet] = useState<Diet>(user.profile.diet);
  const [city, setCity] = useState(user.profile.city);
  const [budget, setBudget] = useState(String(user.profile.budgetRupees));
  const [allergens, setAllergens] = useState<string[]>(user.profile.allergens);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const [addresses, setAddresses] = useState<UserAddress[]>([]);
  const [line1, setLine1] = useState('');
  const [area, setArea] = useState('');
  const [pincode, setPincode] = useState('');
  const [addrCity, setAddrCity] = useState(user.profile.city);

  const [tokens, setTokens] = useState<ApiTokenMeta[]>([]);
  const [mcpPublicUrl, setMcpPublicUrl] = useState('');
  const [newTokenLabel, setNewTokenLabel] = useState('Claude Desktop');
  const [newlyIssuedToken, setNewlyIssuedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const loadExtras = async () => {
      const res = await apiFetch('/api/profile');
      if (res.ok) {
        const data = await res.json();
        setAddresses(data.addresses ?? []);
        setTokens(data.tokens ?? []);
      }
      const tokRes = await apiFetch('/api/tokens');
      if (tokRes.ok) {
        const tData = await tokRes.json();
        setMcpPublicUrl(tData.mcpPublicUrl ?? `${window.location.origin}/mcp`);
      }
    };
    loadExtras();
  }, []);

  const toggleAllergen = (code: string) => {
    setAllergens((prev) =>
      prev.includes(code) ? prev.filter((a) => a !== code) : [...prev, code],
    );
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await apiFetch('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({
          diet,
          city,
          budget: Math.max(50, Number(budget) || 500),
          allergens,
        }),
      });
      if (!res.ok) throw new Error('Failed to save profile.');
      const data = await res.json();
      onProfileUpdated(data.user);
      setSaveMessage('Preferences saved and active across Genie and MCP.');
    } catch (err) {
      setSaveMessage(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!line1.trim()) return;
    const res = await apiFetch('/api/addresses', {
      method: 'POST',
      body: JSON.stringify({
        label: 'Delivery',
        line1: line1.trim(),
        area: area.trim() || undefined,
        city: addrCity,
        pincode: pincode.trim() || undefined,
        isDefault: true,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setAddresses((prev) => [data.address, ...prev.map((a) => ({ ...a, isDefault: false }))]);
      setLine1('');
      setArea('');
      setPincode('');
      const refreshed = await apiFetch('/api/profile');
      if (refreshed.ok) {
        const rData = await refreshed.json();
        onProfileUpdated(rData.user);
      }
    }
  };

  const handleIssueToken = async () => {
    const res = await apiFetch('/api/tokens', {
      method: 'POST',
      body: JSON.stringify({ label: newTokenLabel }),
    });
    if (res.ok) {
      const data = await res.json();
      setNewlyIssuedToken(data.token);
      setMcpPublicUrl(data.mcpPublicUrl ?? `${window.location.origin}/mcp`);
      setTokens((prev) => [
        {
          id: data.id,
          tokenPrefix: data.tokenPrefix,
          label: data.label,
          lastUsedAt: null,
          revokedAt: null,
          expiresAt: data.expiresAt,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
    }
  };

  const handleRevokeToken = async (id: number) => {
    const res = await apiFetch(`/api/tokens/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setTokens((prev) => prev.filter((t) => t.id !== id));
    }
  };

  const copyToken = async (val: string) => {
    await navigator.clipboard.writeText(val);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const effectiveMcpUrl = mcpPublicUrl || `${window.location.origin}/mcp`;

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-[#E8EDF2]">Profile & Preferences</h1>
        <p className="text-sm text-[#8B98A5] mt-1">
          {user.displayName || user.email} · Authenticated via{' '}
          {user.authMethod === 'firebase' ? 'Google Sign-In' : 'Bearer Token'}
        </p>
      </div>

      {/* Dietary & Allergen Preferences */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-xl border border-[#1F262E] bg-[#11161C] p-6 space-y-5"
      >
        <h2 className="text-base font-semibold text-[#E8EDF2]">Dietary Guardrails</h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs text-[#9AA7B4]">Diet</label>
            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value as Diet)}
              className="w-full h-10 px-3 rounded-lg bg-[#0B0E11] border border-[#232B34] text-sm text-[#E8EDF2]"
            >
              {DIET_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-[#9AA7B4]">Default City</label>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#0B0E11] border border-[#232B34] text-sm text-[#E8EDF2]"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-[#9AA7B4]">Default Budget (₹)</label>
            <input
              type="number"
              min={50}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#0B0E11] border border-[#232B34] text-sm text-[#E8EDF2] font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs text-[#9AA7B4]">Excluded Allergens</p>
          <div className="flex flex-wrap gap-2">
            {ALLERGEN_OPTIONS.map((opt) => {
              const active = allergens.includes(opt.code);
              return (
                <button
                  type="button"
                  key={opt.code}
                  onClick={() => toggleAllergen(opt.code)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-[#2A1416] border-[#B91C1C] text-[#FECACA]'
                      : 'bg-[#0B0E11] border-[#232B34] text-[#9AA7B4] hover:text-[#E8EDF2]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-[#10B981]">{saveMessage ?? ''}</span>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-lg text-xs font-semibold text-[#0B0E11] bg-[#10B981] hover:bg-[#34D399] disabled:opacity-50 transition-colors"
          >
            {saving ? 'Saving…' : 'Save Preferences'}
          </button>
        </div>
      </form>

      {/* Delivery Addresses */}
      <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-6 space-y-4">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-[#14B8A6]" />
          <h2 className="text-base font-semibold text-[#E8EDF2]">Delivery Addresses</h2>
        </div>

        {addresses.length > 0 && (
          <div className="divide-y divide-[#192028]">
            {addresses.map((a) => (
              <div key={a.id} className="py-2.5 text-sm flex justify-between">
                <span className="text-[#DCE4EC]">
                  {a.line1}
                  {a.area ? `, ${a.area}` : ''}, {a.city}
                  {a.pincode ? ` ${a.pincode}` : ''}
                </span>
                {a.isDefault && (
                  <span className="text-xs text-[#10B981] font-medium">Default</span>
                )}
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleAddAddress} className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-2">
          <input
            type="text"
            placeholder="Street / Flat / Building"
            value={line1}
            onChange={(e) => setLine1(e.target.value)}
            className="md:col-span-2 h-10 px-3 rounded-lg bg-[#0B0E11] border border-[#232B34] text-sm text-[#E8EDF2]"
          />
          <select
            value={addrCity}
            onChange={(e) => setAddrCity(e.target.value)}
            className="h-10 px-3 rounded-lg bg-[#0B0E11] border border-[#232B34] text-sm text-[#E8EDF2]"
          >
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="h-10 px-4 rounded-lg text-xs font-semibold text-[#E8EDF2] border border-[#2A3440] hover:bg-[#192028] transition-colors"
          >
            Add Address
          </button>
        </form>
      </div>

      {/* Personal Remote MCP Access Tokens */}
      <div className="rounded-xl border border-[#1F262E] bg-[#11161C] p-6 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-[#10B981]" />
          <h2 className="text-base font-semibold text-[#E8EDF2]">External MCP Access Tokens</h2>
        </div>
        <p className="text-xs text-[#8B98A5] leading-relaxed">
          Connect Claude Desktop, MCP Inspector, or any Streamable HTTP client to{' '}
          <span className="font-mono text-[#14B8A6]">{effectiveMcpUrl}</span> using a personal
          Bearer token. Only token hashes are stored in PostgreSQL.
        </p>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newTokenLabel}
            onChange={(e) => setNewTokenLabel(e.target.value)}
            placeholder="Token label"
            className="flex-1 min-w-[200px] h-10 px-3 rounded-lg bg-[#0B0E11] border border-[#232B34] text-sm text-[#E8EDF2]"
          />
          <button
            type="button"
            onClick={handleIssueToken}
            className="h-10 px-4 rounded-lg text-xs font-semibold text-[#0B0E11] bg-[#10B981] hover:bg-[#34D399] transition-colors whitespace-nowrap"
          >
            Generate Token
          </button>
        </div>

        {newlyIssuedToken && (
          <div className="rounded-lg border border-[#1E3B31] bg-[#0D1A15] p-3 space-y-2">
            <p className="text-xs text-[#34D399] font-medium">
              Copy this token now — it will not be shown again:
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono text-[#E8EDF2] bg-[#090C10] px-3 py-2 rounded overflow-x-auto">
                {newlyIssuedToken}
              </code>
              <button
                onClick={() => copyToken(newlyIssuedToken)}
                className="h-9 px-3 rounded-lg border border-[#2E4C41] text-xs text-[#34D399] hover:bg-[#142921] flex items-center gap-1"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        )}

        {tokens.length > 0 && (
          <div className="divide-y divide-[#192028]">
            {tokens.map((t) => (
              <div key={t.id} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <span className="font-medium text-[#E8EDF2]">{t.label}</span>
                  <span className="ml-2 font-mono text-[#7F8C99]">{t.tokenPrefix}</span>
                </div>
                <button
                  onClick={() => handleRevokeToken(t.id)}
                  className="text-[#8B98A5] hover:text-[#F87171] p-1"
                  aria-label={`Revoke token ${t.label}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
