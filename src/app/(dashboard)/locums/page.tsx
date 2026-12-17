'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { LocumForm, type LocumRow } from '@/components/shifts/locum-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { PROFESSIONS } from '@/lib/shifts/types';
import { createClient } from '@/lib/supabase/client';

const daysUntil = (date: string) => Math.ceil((Date.parse(`${date}T23:59:59+02:00`) - Date.now()) / 864e5);

/** Expiry with a warning once it is missing, past, or under 30 days away. */
function Expiry({ date }: { date: string | null }) {
  if (!date) return <span className="font-medium text-destructive">Missing</span>;
  const days = daysUntil(date);
  return (
    <span className={days < 30 ? 'font-medium text-destructive' : ''}>
      {date}
      {days < 1 ? ' (expired)' : days < 30 ? ` (${days} ${days === 1 ? 'day' : 'days'})` : ''}
    </span>
  );
}

export default function LocumsPage() {
  const { accountId } = useAuth();
  const canEdit = useCan('send-messages');
  const [locums, setLocums] = useState<LocumRow[] | null>(null);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<LocumRow | 'new' | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await createClient().from('locum_profiles').select('*, contact:contacts(name, phone)');
    if (error) return void toast.error(`Could not load locums: ${error.message}`);
    const label = (l: LocumRow) => l.contact.name || l.contact.phone;
    setLocums((data as LocumRow[]).sort((a, b) => label(a).localeCompare(label(b))));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the fetch
    if (accountId) void load();
  }, [accountId, load]);

  const needle = search.trim().toLowerCase();
  const rows = locums?.filter((l) =>
    [l.contact.name, l.contact.phone, l.city, l.province, PROFESSIONS[l.profession], l.registration_number].some((v) =>
      v?.toLowerCase().includes(needle)
    )
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Locums</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Only locums with a checked registration, valid indemnity and a WhatsApp opt-in can be offered shifts.
          </p>
        </div>
        <Button disabled={!canEdit} onClick={() => setEditing('new')}>
          <Plus className="size-4" />
          Add locum
        </Button>
      </div>

      {locums?.length === 0 && <p className="text-sm text-muted-foreground">No locums yet. Add the first one to start offering shifts.</p>}
      {!!locums?.length && rows && (
        <>
          <Input
            aria-label="Search locums"
            placeholder="Search by name, town, profession or number"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="max-w-sm"
          />
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Where</TableHead>
                  <TableHead>Registration</TableHead>
                  <TableHead>Registered until</TableHead>
                  <TableHead>Indemnity until</TableHead>
                  <TableHead>Offers</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((l, i) => (
                  <TableRow
                    key={l.contact_id}
                    className="motion-safe:animate-in motion-safe:fade-in fill-mode-backwards duration-500"
                    style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}
                  >
                    <TableCell>
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => setEditing(l)}
                        className="text-left font-medium text-foreground enabled:hover:underline"
                      >
                        {l.contact.name || l.contact.phone}
                      </button>
                      <span className="block text-muted-foreground">{PROFESSIONS[l.profession]}</span>
                    </TableCell>
                    <TableCell>{[l.city, l.province].filter(Boolean).join(', ')}</TableCell>
                    <TableCell>
                      {l.council} {l.registration_number}
                      <span className={`block ${l.registration_checked_on ? 'text-muted-foreground' : 'font-medium text-destructive'}`}>
                        {l.registration_checked_on ? `Checked ${l.registration_checked_on}` : 'Not checked'}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Expiry date={l.registration_expires_on} />
                    </TableCell>
                    <TableCell>
                      <Expiry date={l.indemnity_expires_on} />
                    </TableCell>
                    <TableCell>{l.opted_in_at ? 'Opted in' : l.opted_out_at ? 'Opted out' : 'No opt-in'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      {editing && (
        <LocumForm
          key={editing === 'new' ? 'new' : editing.contact_id}
          locum={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={load}
        />
      )}
    </div>
  );
}
