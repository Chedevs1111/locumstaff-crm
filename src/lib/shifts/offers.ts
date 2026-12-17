import { supabaseAdmin } from '@/lib/automations/admin-client';
import { engineSendTemplate, engineSendText } from '@/lib/automations/meta-send';
import { findOrCreateConversationRow } from '@/lib/whatsapp/resolve-conversation';
import { PROFESSIONS, shiftWhen, type Shift } from './types';

/** Meta must approve a template with this name. See docs/locum-shifts.md. */
export const OFFER_TEMPLATE = 'shift_offer';
export const MAX_OFFERS = 50;
const AT_ONCE = 5;

/** A problem the coordinator can act on. */
export class ShiftError extends Error {}

type Ctx = { accountId: string; userId: string };

async function approvedTemplateLanguage(accountId: string): Promise<string> {
  const { data } = await supabaseAdmin()
    .from('message_templates')
    .select('language, status')
    .eq('account_id', accountId)
    .eq('name', OFFER_TEMPLATE);
  const approved = data?.find((t) => t.status === 'APPROVED');
  if (!approved)
    throw new ShiftError(
      `WhatsApp needs an approved template called “${OFFER_TEMPLATE}” first. Add it in Settings, then Templates.`
    );
  return approved.language;
}

/** Offer a shift. The database decides who may be messaged. */
export async function sendOffers(ctx: Ctx, shift: Shift, contactIds: string[]) {
  const db = supabaseAdmin();
  const language = await approvedTemplateLanguage(ctx.accountId);
  const { data, error } = await db.rpc('start_shift_offers', {
    p_account_id: ctx.accountId,
    p_shift_id: shift.id,
    p_contact_ids: contactIds,
  });
  if (error) throw new Error(error.message);
  const reserved = (data ?? []) as string[];
  if (!reserved.length) throw new ShiftError('Nobody on that list can be offered this shift right now.');

  let sent = 0;
  const sendOne = async (contactId: string) => {
    const save = (row: Record<string, unknown>) =>
      db.from('shift_offers').update(row).eq('shift_id', shift.id).eq('contact_id', contactId);
    try {
      const conversation = await findOrCreateConversationRow(db, ctx.accountId, contactId, ctx.userId);
      const { whatsapp_message_id } = await engineSendTemplate({
        ...ctx,
        contactId,
        conversationId: conversation.id,
        templateName: OFFER_TEMPLATE,
        language,
        params: [PROFESSIONS[shift.profession], shift.city, shiftWhen(shift)],
      });
      const { error: saveError } = await save({ status: 'sent', whatsapp_message_id });
      if (saveError) throw new Error(saveError.message);
      sent++;
    } catch (err) {
      await save({ status: 'failed', error: err instanceof Error ? err.message : String(err) });
    }
  };
  for (let i = 0; i < reserved.length; i += AT_ONCE)
    await Promise.all(reserved.slice(i, i + AT_ONCE).map(sendOne));

  // Nothing is out for this shift, so it is not really on offer.
  if (!sent) {
    const { count } = await db
      .from('shift_offers')
      .select('contact_id', { count: 'exact', head: true })
      .eq('shift_id', shift.id)
      .in('status', ['sending', 'sent']);
    if (count === 0) await db.from('shifts').update({ status: 'open' }).eq('id', shift.id).eq('status', 'offered');
  }
  return { sent, failed: reserved.length - sent };
}

/** Tell a locum about a change. Returns false if WhatsApp would not deliver it. */
async function tell(ctx: Ctx, contactId: string | null, text: string): Promise<boolean> {
  if (!contactId) return false;
  try {
    const conversation = await findOrCreateConversationRow(supabaseAdmin(), ctx.accountId, contactId, ctx.userId);
    await engineSendText({ ...ctx, contactId, conversationId: conversation.id, text });
    return true;
  } catch (err) {
    console.error('[shifts] locum not told:', err instanceof Error ? err.message : err);
    return false;
  }
}

/** The status filter makes a double click, or two coordinators, harmless. */
async function move(ctx: Ctx, shift: Shift, from: string[], to: string): Promise<Shift> {
  const { data, error } = await supabaseAdmin()
    .from('shifts')
    .update({ status: to })
    .eq('id', shift.id)
    .eq('account_id', ctx.accountId)
    .in('status', from)
    .select('*')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ShiftError('This shift has changed since you opened it. Refresh and try again.');
  return data as Shift;
}

export async function confirmShift(ctx: Ctx, shift: Shift) {
  if (!shift.locum_contact_id) throw new ShiftError('Nobody is holding this shift.');
  const done = await move(ctx, shift, ['held'], 'filled');
  const notes = done.arrival_notes.trim();
  const text = `Confirmed: ${done.facility}, ${done.city}. ${shiftWhen(done)}.${notes ? `\n\n${notes}` : ''}`;
  return { told: await tell(ctx, done.locum_contact_id, text) };
}

export async function releaseShift(ctx: Ctx, shift: Shift) {
  const { data, error } = await supabaseAdmin().rpc('release_shift', {
    p_account_id: ctx.accountId,
    p_shift_id: shift.id,
  });
  if (error?.code === 'P0002') throw new ShiftError('This shift is no longer held or filled.');
  if (error) throw new Error(error.message);
  const text = `You’re no longer booked for the ${PROFESSIONS[shift.profession]} shift in ${shift.city}, ${shiftWhen(shift)}.`;
  return { told: await tell(ctx, data as string | null, text) };
}

export async function cancelShift(ctx: Ctx, shift: Shift) {
  const done = await move(ctx, shift, ['open', 'offered', 'held', 'filled'], 'cancelled');
  if (!done.locum_contact_id) return { told: true };
  const text = `The shift at ${done.facility}, ${shiftWhen(done)}, has been cancelled. Sorry about that.`;
  return { told: await tell(ctx, done.locum_contact_id, text) };
}
