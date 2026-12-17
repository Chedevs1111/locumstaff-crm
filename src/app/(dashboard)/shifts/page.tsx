'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { ShiftDetail } from '@/components/shifts/shift-detail';
import { ShiftForm } from '@/components/shifts/shift-form';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { PROFESSIONS, shiftWhen, type Shift, type ShiftStatus } from '@/lib/shifts/types';
import { createClient } from '@/lib/supabase/client';

type BoardShift = Shift & { locum: { name: string | null; phone: string } | null };

const COLUMNS: { title: string; empty: string; statuses: ShiftStatus[] }[] = [
  { title: 'Confirm now', empty: 'When a locum says yes, the shift moves here.', statuses: ['held'] },
  { title: 'Looking for cover', empty: 'No open shifts.', statuses: ['open', 'offered'] },
  { title: 'Filled', empty: 'Confirmed shifts show here.', statuses: ['filled'] },
];

export default function ShiftsPage() {
  const { accountId } = useAuth();
  const canEdit = useCan('send-messages');
  const [shifts, setShifts] = useState<BoardShift[] | null>(null);
  const [version, setVersion] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await createClient()
      .from('shifts')
      .select('*, locum:contacts!shifts_locum_contact_id_account_id_fkey(name, phone)')
      .neq('status', 'cancelled')
      .gte('ends_at', new Date().toISOString())
      .order('starts_at');
    if (error) return void toast.error(`Could not load shifts: ${error.message}`);
    setShifts(data as BoardShift[]);
    setVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    if (!accountId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the fetch
    void load();
    const supabase = createClient();
    const filter = `account_id=eq.${accountId}`;
    const channel = supabase
      .channel(`shifts:${accountId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shifts', filter }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shift_offers', filter }, () => void load())
      .subscribe();
    return () => void supabase.removeChannel(channel);
  }, [accountId, load]);

  const current = shifts?.find((s) => s.id === openId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Shifts</h1>
          <p className="mt-1 text-sm text-muted-foreground">Offer a shift on WhatsApp. The first locum to say yes holds it.</p>
        </div>
        <Button disabled={!canEdit} onClick={() => setAdding(true)}>
          <Plus className="size-4" />
          New shift
        </Button>
      </div>

      {shifts && (
        <div className="grid items-start gap-6 lg:grid-cols-3">
          {COLUMNS.map((column) => {
            const rows = shifts.filter((s) => column.statuses.includes(s.status));
            return (
              <section key={column.title} aria-label={column.title}>
                <h2 className="mb-3 text-sm font-semibold text-foreground">
                  {column.title} <span className="font-normal text-muted-foreground">{rows.length}</span>
                </h2>
                {rows.length === 0 && <p className="text-sm text-muted-foreground">{column.empty}</p>}
                <ul className="space-y-2">
                  {rows.map((s, i) => (
                    // A shift that changes column mounts again there, so it slides in where it lands.
                    <li
                      key={s.id}
                      className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 fill-mode-backwards duration-500"
                      style={{ animationDelay: `${Math.min(i, 8) * 60}ms` }}
                    >
                      <button
                        type="button"
                        onClick={() => setOpenId(s.id)}
                        className={`w-full rounded-lg border bg-card p-4 text-left transition duration-300 hover:border-primary hover:shadow-md motion-safe:hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-primary ${
                          s.status === 'held' ? 'border-primary' : 'border-border'
                        }`}
                      >
                        <span className="block font-medium text-foreground">{s.facility}</span>
                        <span className="mt-1 block text-sm text-muted-foreground">
                          {PROFESSIONS[s.profession]}, {s.city}
                        </span>
                        <span className="block text-sm text-muted-foreground">{shiftWhen(s)}</span>
                        <span className="mt-2 block text-sm font-medium text-foreground">
                          {s.status === 'open' && 'Not offered yet'}
                          {s.status === 'offered' && 'Offers sent'}
                          {(s.status === 'held' || s.status === 'filled') &&
                            (s.locum ? s.locum.name || s.locum.phone : 'Locum’s contact was deleted')}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <ShiftForm
        open={adding}
        onOpenChange={setAdding}
        onCreated={(id) => {
          setOpenId(id);
          void load();
        }}
      />
      {current && (
        <ShiftDetail key={current.id} shift={current} version={version} onClose={() => setOpenId(null)} onChanged={load} />
      )}
    </div>
  );
}
