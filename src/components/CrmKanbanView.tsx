import React, { useRef, useState } from 'react';
import { Check, Download, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type { CrmContact, CrmDeal, DealStage, Organization } from '../lib/types';
import { createDocInOrg, deleteDocInOrg, getTodayPtClient, updateDocInOrg } from '../lib/workspaceData';
import { buildCsv } from '../lib/csv';

const STAGES: Array<{ id: DealStage; label: string }> = [
  { id: 'new', label: 'New' },
  { id: 'contacted', label: 'Contacted' },
  { id: 'proposal', label: 'Proposal' },
  { id: 'won', label: 'Won' },
  { id: 'lost', label: 'Lost' },
];

interface Props {
  org: Organization;
  contacts: CrmContact[];
  deals: CrmDeal[];
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function CrmKanbanView({ org, contacts, deals, onNotify }: Props) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const [contactMode, setContactMode] = useState<'new' | 'existing'>('new');
  const [selectedContactId, setSelectedContactId] = useState('');
  const [newName, setNewName] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newValue, setNewValue] = useState('2500');
  const [adding, setAdding] = useState(false);

  const [editingDealId, setEditingDealId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editValue, setEditValue] = useState('');

  const [contactSearch, setContactSearch] = useState('');

  const totalPipeline = deals
    .filter((d) => d.stage !== 'lost')
    .reduce((acc, d) => acc + d.valueCents, 0);
  const wonTotal = deals
    .filter((d) => d.stage === 'won')
    .reduce((acc, d) => acc + d.valueCents, 0);

  const q = contactSearch.trim().toLowerCase();
  const filteredContacts = q
    ? contacts.filter(
        (c) =>
          c.displayName.toLowerCase().includes(q) ||
          c.triggerEventId.toLowerCase().includes(q) ||
          c.lastMessage.toLowerCase().includes(q) ||
          c.platform.toLowerCase().includes(q),
      )
    : contacts;

  async function handleAddDeal(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) {
      onNotify('Enter a deal title.', 'err');
      return;
    }
    const numericVal = Number(newValue);
    if (!Number.isFinite(numericVal) || numericVal < 0 || numericVal > 10000000) {
      onNotify('Enter a valid USD deal value between $0 and $10,000,000.', 'err');
      return;
    }

    setAdding(true);
    try {
      let contactId = '';
      let contactName = '';

      if (contactMode === 'existing' && contacts.length > 0) {
        const found = contacts.find((c) => c.id === selectedContactId) || contacts[0];
        contactId = found.id;
        contactName = found.displayName;
      } else {
        if (!newName.trim()) {
          onNotify('Enter a contact name.', 'err');
          setAdding(false);
          return;
        }
        contactName = newName.trim().slice(0, 120);
        contactId = await createDocInOrg(
          org.id,
          'crmContacts',
          'cnt',
          {
            platform: 'manual',
            externalUserId: '',
            displayName: contactName,
            source: 'manual',
            triggerEventId: '',
            lastMessage: 'Added manually from CRM Pipeline.',
          },
          ['createdAt'],
        );
      }

      const valueCents = Math.min(1000000000, Math.max(0, Math.round(numericVal * 100)));
      await createDocInOrg(
        org.id,
        'crmDeals',
        'deal',
        {
          contactId,
          contactName,
          title: newTitle.trim().slice(0, 160),
          stage: 'new',
          valueCents,
        },
        ['updatedAt'],
      );
      setNewName('');
      setNewTitle('');
      onNotify('Deal added to CRM Pipeline.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create deal.', 'err');
    } finally {
      setAdding(false);
    }
  }

  async function handleMoveStage(dealId: string, stage: DealStage) {
    try {
      await updateDocInOrg(org.id, 'crmDeals', dealId, { stage });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update stage.', 'err');
    }
  }

  function startEditDeal(deal: CrmDeal) {
    setEditingDealId(deal.id);
    setEditTitle(deal.title);
    setEditValue(String(deal.valueCents / 100));
  }

  async function saveEditDeal(dealId: string) {
    if (!editTitle.trim()) {
      onNotify('Deal title cannot be empty.', 'err');
      return;
    }
    const parsed = Number(editValue);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10000000) {
      onNotify('Enter a valid USD deal value between $0 and $10,000,000.', 'err');
      return;
    }
    try {
      await updateDocInOrg(org.id, 'crmDeals', dealId, {
        title: editTitle.trim().slice(0, 160),
        valueCents: Math.min(1000000000, Math.round(parsed * 100)),
      });
      setEditingDealId(null);
      onNotify('Deal updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update deal.', 'err');
    }
  }

  async function handleDeleteDeal(dealId: string) {
    try {
      await deleteDocInOrg(org.id, 'crmDeals', dealId);
      onNotify('Deal removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to remove deal.', 'err');
    }
  }

  async function handleDeleteContact(contactId: string) {
    try {
      await deleteDocInOrg(org.id, 'crmContacts', contactId);
      onNotify('Contact removed from ledger.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to remove contact.', 'err');
    }
  }

  function handleStartDealForContact(contact: CrmContact) {
    setContactMode('existing');
    setSelectedContactId(contact.id);
    if (!newTitle.trim()) {
      setNewTitle(`${contact.platform} follow-up — ${contact.displayName}`.slice(0, 120));
    }
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function handleExportCrmCsv() {
    const csv = buildCsv([
      ['Type', 'Name / Title', 'Platform / Contact', 'Stage / Source', 'Value (USD)', 'Trigger Event ID', 'Notes'],
      ...deals.map((d) => [
        'deal',
        d.title,
        d.contactName,
        d.stage,
        (d.valueCents / 100).toFixed(2),
        '',
        '',
      ]),
      ...contacts.map((c) => [
        'contact',
        c.displayName,
        c.platform,
        c.source,
        '',
        c.triggerEventId || 'manual_entry',
        c.lastMessage,
      ]),
    ]);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `clearline-crm-${getTodayPtClient()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    onNotify('CRM pipeline & contacts CSV exported.');
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 tabular-nums">
            {contacts.length} contacts · Active pipeline ${(totalPipeline / 100).toLocaleString()} · Won $
            {(wonTotal / 100).toLocaleString()}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">CRM Pipeline</h1>
        </div>
        {(deals.length > 0 || contacts.length > 0) && (
          <button
            type="button"
            onClick={handleExportCrmCsv}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            Export CRM CSV
          </button>
        )}
      </div>

      {/* Add Lead & Deal */}
      <form
        ref={formRef}
        onSubmit={(e) => void handleAddDeal(e)}
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Create Deal</h2>
          {contacts.length > 0 && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md text-xs">
              <button
                type="button"
                onClick={() => setContactMode('new')}
                className={`px-2.5 py-1 rounded font-medium ${
                  contactMode === 'new' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                New contact
              </button>
              <button
                type="button"
                onClick={() => setContactMode('existing')}
                className={`px-2.5 py-1 rounded font-medium ${
                  contactMode === 'existing' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Existing contact
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          {contactMode === 'existing' && contacts.length > 0 ? (
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Select Contact</span>
              <select
                value={selectedContactId || contacts[0]?.id || ''}
                onChange={(e) => setSelectedContactId(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
              >
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName} ({c.platform})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Contact Name</span>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Alex Rivera"
                className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
              />
            </label>
          )}
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Deal Title</span>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Q1 Social Retainer"
              className="mt-1 w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md"
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-600">Value (USD)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={newValue}
              onChange={(e) => setNewValue(e.target.value)}
              className="mt-1 w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-md"
            />
          </label>
          <button
            type="submit"
            disabled={adding}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            {adding ? 'Adding...' : 'Add Deal'}
          </button>
        </div>
      </form>

      {/* Kanban Columns */}
      <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4">
        {STAGES.map((col) => {
          const colDeals = deals.filter((d) => d.stage === col.id);
          const colTotal = colDeals.reduce((sum, d) => sum + d.valueCents, 0);
          return (
            <div key={col.id} className="bg-white border border-slate-200 rounded-lg flex flex-col min-h-[260px]">
              <div className="px-4 py-3 border-b border-slate-200">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900">{col.label}</span>
                  <span className="text-xs font-mono tabular-nums text-slate-500">{colDeals.length}</span>
                </div>
                <p className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                  ${(colTotal / 100).toLocaleString()}
                </p>
              </div>
              <div className="p-3 space-y-3 flex-1">
                {colDeals.length === 0 ? (
                  <p className="text-xs text-slate-400 p-2">No deals in {col.label.toLowerCase()}</p>
                ) : (
                  colDeals.map((deal) => {
                    const isEditing = editingDealId === deal.id;
                    return (
                      <div key={deal.id} className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2">
                        {isEditing ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                              className="w-full px-2 py-1 text-xs bg-white border border-slate-300 rounded"
                            />
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={editValue}
                              onChange={(e) => setEditValue(e.target.value)}
                              className="w-full px-2 py-1 text-xs font-mono bg-white border border-slate-300 rounded"
                            />
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void saveEditDeal(deal.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[#1D4ED8] text-white rounded"
                              >
                                <Check className="w-3 h-3" /> Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingDealId(null)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-600 bg-white border border-slate-200 rounded"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-slate-900 break-words">{deal.title}</p>
                                <p className="text-xs text-slate-500 mt-0.5 truncate">{deal.contactName}</p>
                              </div>
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => startEditDeal(deal)}
                                  className="p-1 text-slate-400 hover:text-slate-700"
                                  aria-label={`Edit ${deal.title}`}
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteDeal(deal.id)}
                                  className="p-1 text-slate-400 hover:text-red-700"
                                  aria-label={`Delete ${deal.title}`}
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                            <p className="text-xs font-mono tabular-nums font-medium text-slate-700">
                              ${(deal.valueCents / 100).toLocaleString()}
                            </p>
                            <select
                              value={deal.stage}
                              onChange={(e) => void handleMoveStage(deal.id, e.target.value as DealStage)}
                              aria-label={`Move ${deal.title} stage`}
                              className="w-full px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                            >
                              {STAGES.map((s) => (
                                <option key={s.id} value={s.id}>
                                  Stage: {s.label}
                                </option>
                              ))}
                            </select>
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Contacts Traceability Ledger (INV-1) */}
      <section className="bg-white border border-slate-200 rounded-lg">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">Lead Traceability Ledger (INV-1)</h2>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
              placeholder="Search contacts or trigger ID..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          {filteredContacts.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No matching CRM contacts found.
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-6 whitespace-nowrap">Contact</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Source</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">triggerEventId</th>
                  <th className="py-2.5 px-4">Last Message</th>
                  <th className="py-2.5 px-6 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredContacts.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-6 font-medium text-slate-900 whitespace-nowrap">
                      {c.displayName} · <span className="text-slate-500 capitalize font-normal">{c.platform}</span>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{c.source}</td>
                    <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                      {c.triggerEventId || 'manual_entry'}
                    </td>
                    <td className="py-3 px-4 text-slate-600 max-w-md truncate">{c.lastMessage}</td>
                    <td className="py-3 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleStartDealForContact(c)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#1D4ED8] bg-white border border-[#1D4ED8]/30 rounded hover:bg-blue-50 whitespace-nowrap"
                        >
                          <Plus className="w-3 h-3" />
                          Deal
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteContact(c.id)}
                          className="p-1 text-slate-400 hover:text-red-700"
                          aria-label={`Delete ${c.displayName}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
