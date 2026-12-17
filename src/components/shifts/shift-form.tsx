'use client';

import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/hooks/use-auth';
import { PROFESSIONS, PROVINCES } from '@/lib/shifts/types';
import { createClient } from '@/lib/supabase/client';
import { Field, SelectField } from './fields';

/** Times are typed as South African time, which is always UTC+2. */
const toUtc = (local: string) => new Date(`${local}:00+02:00`);

export function ShiftForm({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (shiftId: string) => void;
}) {
  const { user, accountId } = useAuth();
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const [starts, ends] = [toUtc(form.starts), toUtc(form.ends)];
    if (starts <= new Date()) return void toast.error('The start time has already passed.');
    if (ends <= starts) return void toast.error('The shift must end after it starts.');

    setSaving(true);
    const { data, error } = await createClient()
      .from('shifts')
      .insert({
        account_id: accountId,
        created_by: user?.id,
        facility: form.facility.trim(),
        profession: form.profession,
        province: form.province,
        city: form.city.trim(),
        starts_at: starts.toISOString(),
        ends_at: ends.toISOString(),
        arrival_notes: form.arrival_notes.trim(),
      })
      .select('id')
      .single();
    setSaving(false);
    if (error) return void toast.error(`The shift was not saved: ${error.message}`);
    onOpenChange(false);
    onCreated(data.id);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full border-border bg-popover p-0 text-popover-foreground sm:max-w-lg">
        <form onSubmit={save} className="flex h-full flex-col">
          <SheetHeader className="border-b border-border/50 p-4">
            <SheetTitle>New shift</SheetTitle>
          </SheetHeader>
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            <Field id="facility" label="Practice or facility" hint="Locums see this only once you confirm them.">
              <Input id="facility" name="facility" required maxLength={120} />
            </Field>
            <SelectField name="profession" label="Who is needed" options={Object.entries(PROFESSIONS)} />
            <div className="grid grid-cols-2 gap-3">
              <SelectField name="province" label="Province" options={PROVINCES.map((p) => [p, p] as const)} />
              <Field id="city" label="Town or city">
                <Input id="city" name="city" required maxLength={60} />
              </Field>
            </div>
            <div className="grid gap-4">
              <Field id="starts" label="Starts">
                <Input id="starts" name="starts" type="datetime-local" required />
              </Field>
              <Field id="ends" label="Ends">
                <Input id="ends" name="ends" type="datetime-local" required />
              </Field>
            </div>
            <Field
              id="arrival_notes"
              label="Arrival details (optional)"
              hint="Address, parking, who to ask for. Sent to the locum when you confirm. No patient details."
            >
              <Textarea id="arrival_notes" name="arrival_notes" rows={3} maxLength={600} />
            </Field>
          </div>
          <div className="border-t border-border/50 p-4">
            <Button type="submit" disabled={saving} className="w-full">
              {saving ? 'Saving…' : 'Save and choose locums'}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
