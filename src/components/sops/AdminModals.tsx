'use client';

import { useState, useEffect, useMemo } from 'react';
import { Save, Loader2, Check, Copy, AlertCircle, Trash2 } from 'lucide-react';
import { Modal, FormField, inputCls } from './Modal';
import type {
  SopOngoing, SopCeoVault, SopRole, SopTeamMember,
  Department, Offer, LinkType,
} from '@/lib/sop/types';

const DEPARTMENTS: { value: Department; label: string }[] = [
  { value: 'ceo',        label: 'CEO' },
  { value: 'ops',        label: 'Ops' },
  { value: 'sales',      label: 'Sales' },
  { value: 'creative',   label: 'Creative' },
  { value: 'client',     label: 'Client' },
  { value: 'marketing',  label: 'Marketing' },
];

const OFFERS: { value: Offer; label: string }[] = [
  { value: 'all',             label: 'All' },
  { value: 'ai_installation', label: 'AI Installation' },
  { value: 'coaching',        label: 'Coaching' },
];

const LINK_TYPES: { value: LinkType; label: string }[] = [
  { value: 'google_doc', label: 'Google Doc' },
  { value: 'loom',       label: 'Loom' },
  { value: 'notion',     label: 'Notion' },
  { value: 'other',      label: 'Other' },
];

const POSITIONS = [
  'CEO', 'Director of Ops', 'Social Media Manager', 'Creative Director', 'Copywriter',
  'Media Buyer', 'Phone Setter', 'Closer', 'IG DM Setter', 'Client Success Manager',
  'Event Coordinator', 'Content Manager',
];

const SOFTWARE = [
  'Airtable', 'Slack', 'Telegram', 'Google Sheets', 'Google Docs', 'GHL',
  'Etsy', 'Ingage', 'Instagram', 'Stripe', 'ChatGPT', 'Midjourney', 'LinkedIn', 'Canva', 'Loom',
];

const VAULT_CATEGORIES = ['Strategy', 'Finance', 'HR', 'Events', 'Product'];

const EMOJI_OPTIONS = ['👤','📊','📞','🎯','🎬','💛','⚙️','🤝','💼','🚀','🧭','🛠️','✨','🔥','🎨','📝'];
const COLOR_OPTIONS = [
  '#3b82f6','#8b5cf6','#f59e0b','#ec4899','#eab308','#6366f1',
  '#22c55e','#06b6d4','#ef4444','#10b981',
];

/* ── 1. Add / Edit SOP modal ───────────────────────────────────────── */
export function SopFormModal({
  open, onClose, onSaved, editing,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  editing?: SopOngoing | null;
}) {
  const isEdit = !!editing;
  const [name, setName]               = useState('');
  const [position, setPosition]       = useState<string>('');
  const [department, setDepartment]   = useState<Department>('ops');
  const [offer, setOffer]             = useState<Offer>('all');
  const [link, setLink]               = useState('');
  const [linkType, setLinkType]       = useState<LinkType>('google_doc');
  const [software, setSoftware]       = useState<string>('');
  const [busy, setBusy]               = useState(false);
  const [err, setErr]                 = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    if (editing) {
      setName(editing.name);
      setPosition(editing.position ?? '');
      setDepartment(editing.department);
      setOffer(editing.offer);
      setLink(editing.link ?? '');
      setLinkType((editing.link_type ?? 'google_doc') as LinkType);
      setSoftware(editing.software ?? '');
    } else {
      setName(''); setPosition(''); setDepartment('ops'); setOffer('all');
      setLink(''); setLinkType('google_doc'); setSoftware('');
    }
  }, [open, editing]);

  // Auto-detect link_type from URL
  useEffect(() => {
    if (!link) return;
    if (link.includes('loom.com'))         setLinkType('loom');
    else if (link.includes('docs.google')) setLinkType('google_doc');
    else if (link.includes('notion.'))     setLinkType('notion');
  }, [link]);

  const save = async () => {
    if (!name.trim()) { setErr('Name is required.'); return; }
    setBusy(true); setErr(null);
    try {
      const payload = {
        name: name.trim(),
        position: position || null,
        department,
        offer,
        link: link.trim() || null,
        link_type: linkType,
        software: software || null,
      };
      const res = isEdit
        ? await fetch(`/api/sops/ongoing/${editing!.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
        : await fetch('/api/sops/ongoing',                 { method: 'POST',  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { setErr((await res.json()).error ?? 'Save failed'); setBusy(false); return; }
      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'unknown_error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? 'Edit SOP' : 'Add SOP'}
      subtitle={isEdit ? editing?.name : 'Add a new SOP to the directory.'}
      footer={
        <>
          <button onClick={onClose} className="text-gray-400 hover:text-white text-sm px-3 py-2">Cancel</button>
          <button
            onClick={save}
            disabled={busy || !name.trim()}
            className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 text-white text-sm font-semibold px-4 py-2 rounded-lg"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {isEdit ? 'Save changes' : 'Add SOP'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label="SOP name">
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Onboarding Process" />
        </FormField>

        <div className="grid grid-cols-2 gap-3">
          <FormField label="Position">
            <select className={inputCls} value={position} onChange={(e) => setPosition(e.target.value)}>
              <option value="">— None —</option>
              {POSITIONS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </FormField>
          <FormField label="Department">
            <select className={inputCls} value={department} onChange={(e) => setDepartment(e.target.value as Department)}>
              {DEPARTMENTS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
            </select>
          </FormField>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <FormField label="Software">
            <select className={inputCls} value={software} onChange={(e) => setSoftware(e.target.value)}>
              <option value="">— None —</option>
              {SOFTWARE.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </FormField>
          <FormField label="Offer">
            <select className={inputCls} value={offer} onChange={(e) => setOffer(e.target.value as Offer)}>
              {OFFERS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </FormField>
        </div>

        <FormField label="Link" hint="Auto-detects link type from the URL.">
          <input className={inputCls} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/… or https://www.loom.com/…" />
        </FormField>

        <FormField label="Link type">
          <div className="flex gap-1 p-1 bg-gray-900/40 border border-gray-800 rounded-lg">
            {LINK_TYPES.map((lt) => (
              <button
                key={lt.value}
                type="button"
                onClick={() => setLinkType(lt.value)}
                className={`flex-1 text-xs font-medium py-1.5 rounded transition-colors ${
                  linkType === lt.value ? 'bg-gray-800 text-white' : 'text-gray-400 hover:text-white'
                }`}
              >
                {lt.label}
              </button>
            ))}
          </div>
        </FormField>

        {err && <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded px-3 py-2">⚠ {err}</div>}
      </div>
    </Modal>
  );
}

/* ── 2. CSV bulk-import modal ──────────────────────────────────────── */
const CSV_TEMPLATE = `name,position,department,offer,link,link_type,software,tags
Example Onboarding,Director of Ops,ops,all,https://docs.google.com/example,google_doc,Slack,onboarding;new-client
Example Loom Walkthrough,Media Buyer,marketing,ai_installation,https://www.loom.com/share/abc,loom,Airtable,`;

export function CsvImportModal({
  open, onClose, onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: (summary: { inserted: number; upserted: number; skipped: number; errors: string[] }) => void;
}) {
  const [csv, setCsv]   = useState('');
  const [mode, setMode] = useState<'upsert' | 'append'>('upsert');
  const [busy, setBusy] = useState(false);
  const [err, setErr]   = useState<string | null>(null);

  useEffect(() => { if (!open) { setCsv(''); setErr(null); } }, [open]);

  const submit = async () => {
    if (!csv.trim()) { setErr('Paste a CSV first.'); return; }
    setBusy(true); setErr(null);
    try {
      const res = await fetch('/api/sops/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csv, mode }),
      });
      const data = await res.json();
      if (!res.ok) { setErr(data.error ?? 'Import failed'); setBusy(false); return; }
      onImported({
        inserted: data.inserted ?? 0,
        upserted: data.upserted ?? 0,
        skipped:  data.skipped  ?? 0,
        errors:   data.errors   ?? [],
      });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'unknown_error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Bulk import SOPs from CSV"
      subtitle="Paste from Google Sheets or any CSV editor."
      size="2xl"
      footer={
        <>
          <button onClick={() => navigator.clipboard.writeText(CSV_TEMPLATE)} className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1">
            <Copy size={11} /> Copy template
          </button>
          <div className="flex-1" />
          <button onClick={onClose} className="text-gray-400 hover:text-white text-sm px-3 py-2">Cancel</button>
          <button
            onClick={submit}
            disabled={busy || !csv.trim()}
            className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 text-white text-sm font-semibold px-4 py-2 rounded-lg"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            Import {mode === 'upsert' ? '(upsert by name+dept)' : '(append)'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="text-xs text-gray-400">
          Required columns: <code className="bg-gray-900 px-1 rounded">name</code>,
          {' '}<code className="bg-gray-900 px-1 rounded">department</code>.
          Optional: position, offer, link, link_type, software, tags (semicolon-separated).
        </div>

        <FormField label="Mode">
          <div className="flex gap-1 p-1 bg-gray-900/40 border border-gray-800 rounded-lg">
            <button
              type="button"
              onClick={() => setMode('upsert')}
              className={`flex-1 text-xs font-medium py-2 rounded transition-colors ${mode === 'upsert' ? 'bg-gray-800 text-white' : 'text-gray-400 hover:text-white'}`}
            >
              Upsert <span className="text-[10px] text-gray-500">— update existing rows by name+dept</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('append')}
              className={`flex-1 text-xs font-medium py-2 rounded transition-colors ${mode === 'append' ? 'bg-gray-800 text-white' : 'text-gray-400 hover:text-white'}`}
            >
              Append <span className="text-[10px] text-gray-500">— always insert (allows dupes)</span>
            </button>
          </div>
        </FormField>

        <FormField label="CSV / TSV content">
          <textarea
            value={csv}
            onChange={(e) => setCsv(e.target.value)}
            rows={14}
            className={`${inputCls} font-mono text-[11px]`}
            placeholder={CSV_TEMPLATE}
            spellCheck={false}
          />
        </FormField>

        {err && <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded px-3 py-2">⚠ {err}</div>}
      </div>
    </Modal>
  );
}

/* ── 3. Add / Edit CEO Vault modal ─────────────────────────────────── */
export function VaultFormModal({
  open, onClose, onSaved, editing,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  editing?: SopCeoVault | null;
}) {
  const isEdit = !!editing;
  const [name, setName]         = useState('');
  const [category, setCategory] = useState<string>('Strategy');
  const [link, setLink]         = useState('');
  const [linkType, setLinkType] = useState<LinkType>('google_doc');
  const [busy, setBusy]         = useState(false);
  const [err, setErr]           = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    if (editing) {
      setName(editing.name);
      setCategory(editing.category);
      setLink(editing.link ?? '');
      setLinkType((editing.link_type ?? 'google_doc') as LinkType);
    } else {
      setName(''); setCategory('Strategy'); setLink(''); setLinkType('google_doc');
    }
  }, [open, editing]);

  const save = async () => {
    if (!name.trim()) { setErr('Name is required.'); return; }
    setBusy(true); setErr(null);
    try {
      const payload = { name: name.trim(), category, link: link.trim() || null, link_type: linkType };
      const res = isEdit
        ? await fetch(`/api/sops/ceo-vault/${editing!.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
        : await fetch('/api/sops/ceo-vault',                 { method: 'POST',  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { setErr((await res.json()).error ?? 'Save failed'); setBusy(false); return; }
      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'unknown_error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? 'Edit Vault Entry' : 'Add Vault Entry'}
      subtitle="CEO-only personal SOP."
      footer={
        <>
          <button onClick={onClose} className="text-gray-400 hover:text-white text-sm px-3 py-2">Cancel</button>
          <button
            onClick={save}
            disabled={busy || !name.trim()}
            className="inline-flex items-center gap-2 bg-amber-600 hover:bg-amber-500 disabled:bg-gray-700 text-white text-sm font-semibold px-4 py-2 rounded-lg"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {isEdit ? 'Save' : 'Add'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label="Name">
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label="Category">
          <select className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
            {VAULT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </FormField>
        <FormField label="Link">
          <input className={inputCls} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/…" />
        </FormField>
        <FormField label="Link type">
          <select className={inputCls} value={linkType} onChange={(e) => setLinkType(e.target.value as LinkType)}>
            {LINK_TYPES.map((lt) => <option key={lt.value} value={lt.value}>{lt.label}</option>)}
          </select>
        </FormField>
        {err && <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded px-3 py-2">⚠ {err}</div>}
      </div>
    </Modal>
  );
}

/* ── 4. Add / Edit Role modal ──────────────────────────────────────── */
export function RoleFormModal({
  open, onClose, onSaved, editing,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  editing?: SopRole | null;
}) {
  const isEdit = !!editing;
  const [name, setName]                 = useState('');
  const [department, setDepartment]     = useState<Department>('ops');
  const [bootcampName, setBootcampName] = useState('');
  const [visibleDepts, setVisibleDepts] = useState<Department[]>([]);
  const [offers, setOffers]             = useState<Offer[]>(['all']);
  const [icon, setIcon]                 = useState('👤');
  const [color, setColor]               = useState('#3b82f6');
  const [busy, setBusy]                 = useState(false);
  const [err, setErr]                   = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    if (editing) {
      setName(editing.name);
      setDepartment(editing.department);
      setBootcampName(editing.bootcamp_name ?? '');
      setVisibleDepts(editing.visible_departments);
      setOffers(editing.offers);
      setIcon(editing.icon || '👤');
      setColor(editing.color || '#3b82f6');
    } else {
      setName(''); setDepartment('ops'); setBootcampName(''); setVisibleDepts([]); setOffers(['all']); setIcon('👤'); setColor('#3b82f6');
    }
  }, [open, editing]);

  // Auto-fill bootcamp name from role name
  useEffect(() => {
    if (!isEdit && name && !bootcampName) {
      setBootcampName(`${name} Bootcamp`);
    }
  }, [name, bootcampName, isEdit]);

  const toggleDept = (d: Department) =>
    setVisibleDepts((prev) => prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]);

  const toggleOffer = (o: Offer) =>
    setOffers((prev) => prev.includes(o) ? prev.filter((x) => x !== o) : [...prev, o]);

  const save = async () => {
    if (!name.trim()) { setErr('Name is required.'); return; }
    setBusy(true); setErr(null);
    try {
      const payload = {
        name: name.trim(),
        department,
        bootcamp_name: bootcampName.trim() || null,
        visible_departments: visibleDepts,
        offers,
        icon,
        color,
      };
      const res = isEdit
        ? await fetch(`/api/sops/roles/${editing!.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
        : await fetch('/api/sops/roles',                 { method: 'POST',  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { setErr((await res.json()).error ?? 'Save failed'); setBusy(false); return; }
      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'unknown_error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? 'Edit Role' : 'Add Role'}
      subtitle={isEdit ? editing?.name : 'New role assignable to team members.'}
      footer={
        <>
          <button onClick={onClose} className="text-gray-400 hover:text-white text-sm px-3 py-2">Cancel</button>
          <button
            onClick={save}
            disabled={busy || !name.trim()}
            className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 text-white text-sm font-semibold px-4 py-2 rounded-lg"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {isEdit ? 'Save' : 'Create role'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Icon">
            <div className="flex flex-wrap gap-1">
              {EMOJI_OPTIONS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => setIcon(e)}
                  className={`size-9 rounded-lg border text-lg ${icon === e ? 'border-indigo-500 bg-indigo-500/10' : 'border-gray-700 hover:border-gray-600'}`}
                >
                  {e}
                </button>
              ))}
            </div>
          </FormField>
          <FormField label="Color">
            <div className="flex flex-wrap gap-1">
              {COLOR_OPTIONS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`size-9 rounded-lg border ${color === c ? 'ring-2 ring-white' : 'border-gray-700'}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </FormField>
        </div>

        <FormField label="Role name">
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Media Buyer" />
        </FormField>

        <div className="grid grid-cols-2 gap-3">
          <FormField label="Primary department">
            <select className={inputCls} value={department} onChange={(e) => setDepartment(e.target.value as Department)}>
              {DEPARTMENTS.filter((d) => d.value !== 'ceo').map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
            </select>
          </FormField>
          <FormField label="Bootcamp name" hint="Auto-fills from role name.">
            <input className={inputCls} value={bootcampName} onChange={(e) => setBootcampName(e.target.value)} />
          </FormField>
        </div>

        <FormField label="Visible SOP departments" hint="Which Directory tabs this role sees.">
          <div className="flex flex-wrap gap-1.5">
            {DEPARTMENTS.filter((d) => d.value !== 'ceo').map((d) => {
              const on = visibleDepts.includes(d.value);
              return (
                <button
                  key={d.value}
                  type="button"
                  onClick={() => toggleDept(d.value)}
                  className={`text-xs font-medium px-2.5 py-1.5 rounded-md border ${on ? 'bg-blue-500/15 text-blue-300 border-blue-500/30' : 'border-gray-700 text-gray-400 hover:border-gray-600'}`}
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        </FormField>

        <FormField label="Offer access">
          <div className="flex gap-1.5">
            {OFFERS.map((o) => {
              const on = offers.includes(o.value);
              return (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => toggleOffer(o.value)}
                  className={`flex-1 text-xs font-medium px-2.5 py-1.5 rounded-md border ${on ? 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30' : 'border-gray-700 text-gray-400 hover:border-gray-600'}`}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
        </FormField>

        {err && <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded px-3 py-2">⚠ {err}</div>}
      </div>
    </Modal>
  );
}

/* ── 5. Add Team Member modal ──────────────────────────────────────── */
export function TeamMemberAddModal({
  open, onClose, onSaved, roles, presetRoleId,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  roles: SopRole[];
  presetRoleId?: string | null;
}) {
  const [name, setName]   = useState('');
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState<string>('');
  const [busy, setBusy]   = useState(false);
  const [err, setErr]     = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setName(''); setEmail(''); setRoleId(presetRoleId ?? '');
  }, [open, presetRoleId]);

  const save = async () => {
    if (!name.trim() || !email.trim()) { setErr('Name + email required.'); return; }
    setBusy(true); setErr(null);
    try {
      const res = await fetch('/api/sops/team-members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          role_id: roleId || null,
          user_type: 'team_member',
          status: 'active',
        }),
      });
      if (!res.ok) { setErr((await res.json()).error ?? 'Save failed'); setBusy(false); return; }
      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'unknown_error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add Team Member"
      footer={
        <>
          <button onClick={onClose} className="text-gray-400 hover:text-white text-sm px-3 py-2">Cancel</button>
          <button
            onClick={save}
            disabled={busy || !name.trim() || !email.trim()}
            className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 text-white text-sm font-semibold px-4 py-2 rounded-lg"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            Add member
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label="Full name">
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label="Email">
          <input type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} />
        </FormField>
        <FormField label="Role">
          <select className={inputCls} value={roleId} onChange={(e) => setRoleId(e.target.value)}>
            <option value="">— No role —</option>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.icon} {r.name}</option>)}
          </select>
        </FormField>
        {err && <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded px-3 py-2">⚠ {err}</div>}
      </div>
    </Modal>
  );
}

/* ── 6. Invite link modal ──────────────────────────────────────────── */
export function InviteLinkModal({
  open, onClose, role,
}: {
  open: boolean;
  onClose: () => void;
  role: SopRole | null;
}) {
  const [copied, setCopied] = useState(false);

  const url = useMemo(() => {
    if (!role || typeof window === 'undefined') return '';
    const code = role.invite_code ?? role.id;
    return `${window.location.origin}/invite/${code}?role=${encodeURIComponent(role.name)}`;
  }, [role]);

  const copy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  if (!role) return null;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Invite link — ${role.name}`}
      subtitle="Anyone with this link gets the role's view automatically when they sign up."
      footer={
        <>
          <button onClick={onClose} className="text-gray-400 hover:text-white text-sm px-3 py-2">Close</button>
          <button onClick={copy} className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold px-4 py-2 rounded-lg">
            {copied ? <Check size={14} className="text-emerald-300" /> : <Copy size={14} />}
            {copied ? 'Copied!' : 'Copy link'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="bg-gray-900/40 border border-gray-800 rounded-lg p-3">
          <div className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold mb-1">What they&apos;ll see</div>
          <ul className="text-xs text-gray-300 space-y-1">
            <li>• Bootcamp: {role.bootcamp_name ?? '—'}</li>
            <li>• Departments: {role.visible_departments.length > 0 ? role.visible_departments.join(', ') : '—'}</li>
            <li>• Offers: {role.offers.join(', ')}</li>
          </ul>
        </div>

        <FormField label="Invite URL">
          <input className={`${inputCls} font-mono text-[11px]`} value={url} readOnly onClick={(e) => e.currentTarget.select()} />
        </FormField>

        <div className="flex items-start gap-2 text-[11px] text-amber-300 bg-amber-500/5 border border-amber-500/20 rounded px-3 py-2">
          <AlertCircle size={12} className="flex-shrink-0 mt-0.5" />
          <div>
            The /invite redemption flow lands when real per-user auth ships. For now, share the link
            and add the team member manually via the role&apos;s &quot;+ Add member&quot; button.
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ── 7. Confirm-delete modal ───────────────────────────────────────── */
export function ConfirmDeleteModal({
  open, onClose, onConfirm, busy, title, message,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  busy?: boolean;
  title: string;
  message: string;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <button onClick={onClose} className="text-gray-400 hover:text-white text-sm px-3 py-2">Cancel</button>
          <button
            onClick={onConfirm}
            disabled={busy}
            className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-500 disabled:bg-gray-700 text-white text-sm font-semibold px-4 py-2 rounded-lg"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
            Delete
          </button>
        </>
      }
    >
      <p className="text-sm text-gray-300">{message}</p>
    </Modal>
  );
}
