'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useCan } from '@/hooks/use-can';
import { BLOCKER_TEXT, PROFESSIONS, shiftWhen, type Candidate, type Shift } from '@/lib/shifts/types';
import { createClient } from '@/lib/supabase/client';

const OFFER_TEXT: Record<string, string> = {
  sending: 'Sending',
  sent: 'Waiting for an answer',
  failed: 'Not delivered',
  accepted: 'Said yes',
  declined: 'Said no',
  taken: 'Said yes, but too late',
  released: 'Released from this shift',
};

const canOffer = (c: Candidate) =>
  c.blockers.length === 0 && (!c.offer_status || c.offer_status === 'failed' || c.offer_status === 'taken');

/** `shift` is refreshed by the board; `version` changes whenever it reloads. */
export function ShiftDetail({
  shift,
  version,
  onClose,
  onChanged,
}: {
  shift: Shift;
  version: number;
  onClose: () => void;
  onChanged: () => void;
}) {
  const canSend = useCan('send-messages');
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<'release' | 'cancel' | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await createClient().rpc('shift_candidates', { p_shift_id: shift.id });
    if (error) toast.error(`Could not load locums: ${error.message}`);
    setCandidates((data ?? []) as Candidate[]);
  }, [shift.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the fetch
    void load();
  }, [load, version]);

  const act = async (action: 'offer' | 'confirm' | 'release' | 'cancel', contactIds?: string[]) => {
    setBusy(action);
    const res = await fetch(`/api/shifts/${shift.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, contact_ids: contactIds }),
    }).catch(() => null);
    const body = await res?.json().catch(() => null);
    setBusy(null);
    setAsking(null);

    if (!res?.ok) {
      toast.error(body?.error ?? 'No connection. Check the shift before you try again.');
    } else if (action === 'offer') {
      if (body.sent) toast.success(`Offer sent to ${body.sent} ${body.sent === 1 ? 'locum' : 'locums'}.`);
      if (body.failed) toast.error(`${body.failed} could not be sent. The reason is next to each name.`);
    } else if (body.told) {
      toast.success({ confirm: 'Confirmed.', release: 'Released.', cancel: 'Cancelled.' }[action]);
    } else {
      toast.warning('Saved, but WhatsApp did not deliver the message. Please phone the locum.', { duration: 12000 });
    }
    onChanged();
    void load();
  };

  const looking = shift.status === 'open' || shift.status === 'offered';
  const booked = shift.status === 'held' || shift.status === 'filled';
  const holder = candidates?.find((c) => c.contact_id === shift.locum_contact_id);
  const ready = candidates?.filter(canOffer) ?? [];
  const chosen = ready.filter((c) => !skipped.includes(c.contact_id));
  const toggle = (id: string) =>
    setSkipped((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full border-border bg-popover p-0 text-popover-foreground sm:max-w-lg">
        <div className="flex h-full flex-col">
          <SheetHeader className="border-b border-border/50 p-4 pr-12">
            <SheetTitle>{shift.facility}</SheetTitle>
            <SheetDescription>
              {PROFESSIONS[shift.profession]} in {shift.city}. {shiftWhen(shift)}.
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 space-y-5 overflow-y-auto p-4">
            {booked && (
              <section className="rounded-lg border border-primary/40 bg-primary/10 p-4 duration-500 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95">
                <h3 className="font-semibold">
                  {holder?.name ?? 'This locum’s contact was deleted'}
                  {shift.status === 'held' ? ' said yes first' : ' is booked'}
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {shift.status === 'held'
                    ? 'Check with the practice, then confirm. We’ll send the locum the practice name and arrival details.'
                    : 'Check their chat to make sure the practice name and arrival details arrived.'}
                </p>
                {holder && holder.blockers.length > 0 && (
                  <p className="mt-2 text-sm font-medium text-destructive">
                    Check before the shift: {holder.blockers.map((b) => BLOCKER_TEXT[b] ?? b).join(', ')}.
                  </p>
                )}
                {shift.status === 'held' && holder && (
                  <Button className="mt-3" disabled={!canSend || !!busy} onClick={() => act('confirm')}>
                    {busy === 'confirm' ? 'Confirming…' : `Confirm ${holder.name}`}
                  </Button>
                )}
              </section>
            )}

            <section>
              <h3 className="text-sm font-semibold">Locums</h3>
              {candidates?.length === 0 && (
                <p className="mt-2 text-sm text-muted-foreground">No locums yet. Add them on the Locums page first.</p>
              )}
              <ul className="mt-2 divide-y divide-border/60">
                {candidates?.map((c) => {
                  const offerable = looking && canOffer(c);
                  const note = c.offer_status
                    ? `${OFFER_TEXT[c.offer_status]}${c.offer_error ? `: ${c.offer_error}` : ''}`
                    : c.blockers.map((b) => BLOCKER_TEXT[b] ?? b).join(', ') || 'Can be offered this shift';
                  return (
                    <li key={c.contact_id}>
                      <label className={`flex items-start gap-3 py-2.5 ${offerable ? 'cursor-pointer' : ''}`}>
                        {looking && (
                          <input
                            type="checkbox"
                            className="mt-1 size-4 accent-primary"
                            disabled={!offerable || !canSend}
                            checked={offerable && !skipped.includes(c.contact_id)}
                            onChange={() => toggle(c.contact_id)}
                          />
                        )}
                        <span className="min-w-0 text-sm">
                          <span className="font-medium">{c.name}</span>
                          <span className="text-muted-foreground">
                            {' '}
                            {PROFESSIONS[c.profession]}
                            {c.city && `, ${c.city}`}
                          </span>
                          <span className="block text-muted-foreground">{note}</span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>

          <div className="space-y-3 border-t border-border/50 p-4">
            {asking ? (
              <>
                <p className="text-sm">
                  {asking === 'release'
                    ? `${holder?.name ?? 'The locum'} will be told they are no longer booked, and the shift goes back on offer.`
                    : `The shift will be cancelled.${booked ? ' The locum will be told.' : ''} This can’t be undone.`}
                </p>
                <div className="flex gap-2">
                  <Button variant="destructive" disabled={!!busy} onClick={() => act(asking)}>
                    {asking === 'release' ? 'Release the locum' : 'Cancel the shift'}
                  </Button>
                  <Button variant="outline" disabled={!!busy} onClick={() => setAsking(null)}>
                    Go back
                  </Button>
                </div>
              </>
            ) : (
              <>
                {looking && (
                  <Button
                    className="w-full"
                    disabled={!canSend || !!busy || chosen.length === 0}
                    onClick={() => act('offer', chosen.slice(0, 50).map((c) => c.contact_id))}
                  >
                    {busy === 'offer'
                      ? 'Sending…'
                      : `Send WhatsApp offer to ${Math.min(chosen.length, 50)} ${chosen.length === 1 ? 'locum' : 'locums'}`}
                  </Button>
                )}
                <div className="flex gap-2">
                  {booked && (
                    <Button variant="outline" disabled={!canSend || !!busy} onClick={() => setAsking('release')}>
                      Release locum
                    </Button>
                  )}
                  <Button variant="ghost" disabled={!canSend || !!busy} onClick={() => setAsking('cancel')}>
                    Cancel shift
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
