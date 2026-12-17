'use client';

import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useAuth } from '@/hooks/use-auth';
import { findExistingContact } from '@/lib/contacts/dedupe';
import { COUNCILS, PROFESSIONS, PROVINCES, type LocumProfile } from '@/lib/shifts/types';
import { createClient } from '@/lib/supabase/client';
import { parseInternationalPhone } from '@/lib/whatsapp/phone-utils';
import { Field, SelectField } from './fields';

export type LocumRow = LocumProfile & { contact: { name: string | null; phone: string } };

const todayInSa = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date());

/** Mount with a `key` per locum: the fields read their defaults once. */
export function LocumForm({
  locum,
  onClose,
  onSaved,
}: {
  locum: LocumRow | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { user, accountId } = useAuth();
  const [saving, setSaving] = useState(false);

  async function contactFor(name: string, phone: string): Promise<string> {
    const supabase = createClient();
    const existing = await findExistingContact(supabase, accountId!, phone);
    if (existing) return existing.id;
    const { data, error } = await supabase
      .from('contacts')
      .insert({ user_id: user!.id, account_id: accountId, name, phone })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    return data.id;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string | undefined>;
    if (!locum && !parseInternationalPhone(form.phone!))
      return void toast.error('Start the number with its country code, like +27.');

    setSaving(true);
    try {
      const number = form.registration_number!.trim();
      // A changed number is a new registration, so the old check no longer counts.
      const sameRegistration = locum?.council === form.council && locum?.registration_number === number;
      const row = {
        profession: form.profession,
        council: form.council,
        registration_number: number,
        registration_checked_on: form.checked ? todayInSa() : sameRegistration ? locum!.registration_checked_on : null,
        registration_expires_on: form.registration_expires_on || null,
        indemnity_expires_on: form.indemnity_expires_on || null,
        province: form.province,
        city: form.city!.trim(),
        opted_in_at: form.opted_in ? (locum?.opted_in_at ?? new Date().toISOString()) : null,
        ...(form.opted_in && { opted_out_at: null }),
      };
      const table = createClient().from('locum_profiles');
      const { error } = locum
        ? await table.update(row).eq('contact_id', locum.contact_id)
        : await table.insert({
            ...row,
            account_id: accountId,
            contact_id: await contactFor(form.name!.trim(), form.phone!.trim()),
          });
      if (error) throw new Error(error.code === '23505' ? 'That number already belongs to a locum on this list.' : error.message);
      toast.success('Locum saved.');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The locum was not saved.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full border-border bg-popover p-0 text-popover-foreground sm:max-w-lg">
        <form onSubmit={save} className="flex h-full flex-col">
          <SheetHeader className="border-b border-border/50 p-4 pr-12">
            <SheetTitle>{locum ? locum.contact.name || locum.contact.phone : 'Add a locum'}</SheetTitle>
          </SheetHeader>
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {!locum && (
              <>
                <Field id="name" label="Full name">
                  <Input id="name" name="name" required maxLength={120} />
                </Field>
                <Field id="phone" label="WhatsApp number" hint="If this number is already a contact, we’ll use that contact.">
                  <Input id="phone" name="phone" type="tel" required defaultValue="+27" />
                </Field>
              </>
            )}
            <SelectField
              name="profession"
              label="Profession"
              options={Object.entries(PROFESSIONS)}
              defaultValue={locum?.profession}
            />
            <div className="grid grid-cols-2 gap-3">
              <SelectField name="province" label="Province" options={PROVINCES.map((p) => [p, p] as const)} defaultValue={locum?.province} />
              <Field id="city" label="Town or city">
                <Input id="city" name="city" maxLength={60} defaultValue={locum?.city} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <SelectField name="council" label="Council" options={COUNCILS.map((c) => [c, c] as const)} defaultValue={locum?.council} />
              <Field id="registration_number" label="Registration number">
                <Input id="registration_number" name="registration_number" required maxLength={40} defaultValue={locum?.registration_number} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field id="registration_expires_on" label="Registration valid until">
                <Input id="registration_expires_on" name="registration_expires_on" type="date" defaultValue={locum?.registration_expires_on ?? ''} />
              </Field>
              <Field id="indemnity_expires_on" label="Indemnity valid until">
                <Input id="indemnity_expires_on" name="indemnity_expires_on" type="date" defaultValue={locum?.indemnity_expires_on ?? ''} />
              </Field>
            </div>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" name="checked" className="mt-0.5 size-4 accent-primary" />
              <span>
                I checked this number on the council’s register today
                <span className="block text-muted-foreground">
                  {locum?.registration_checked_on ? `Last checked ${locum.registration_checked_on}` : 'Not checked yet'}
                </span>
              </span>
            </label>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" name="opted_in" defaultChecked={!!locum?.opted_in_at} className="mt-0.5 size-4 accent-primary" />
              <span>
                They agreed to get shift offers on WhatsApp
                {locum?.opted_out_at && (
                  <span className="block text-destructive">
                    They opted out on {locum.opted_out_at.slice(0, 10)}. Tick this only if they asked to start again.
                  </span>
                )}
              </span>
            </label>
            <p className="text-sm text-muted-foreground">Don’t store ID numbers or health details here.</p>
          </div>
          <div className="border-t border-border/50 p-4">
            <Button type="submit" disabled={saving} className="w-full">
              {saving ? 'Saving…' : 'Save locum'}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
