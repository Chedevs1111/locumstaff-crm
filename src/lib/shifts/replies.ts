import { supabaseAdmin } from '@/lib/automations/admin-client';
import { engineSendText } from '@/lib/automations/meta-send';

export type OfferReply = 'yes' | 'no' | 'stop';

const WORDS: Record<OfferReply, string[]> = {
  yes: ['yes', 'yes i can', 'yes please', 'y', 'ja', 'yebo'],
  no: ['no', 'no thanks', 'no thank you', 'n', 'nee', 'cha'],
  stop: ['stop', 'unsubscribe', 'opt out'],
};

/** Whole-message match only: "yes, but can I start at ten?" needs a person. */
export function parseOfferReply(text: string): OfferReply | null {
  const clean = text.toLowerCase().replace(/[^\p{L}\s]/gu, '').replace(/\s+/g, ' ').trim();
  return (Object.keys(WORDS) as OfferReply[]).find((k) => WORDS[k].includes(clean)) ?? null;
}

const ANSWERS: Record<string, string | undefined> = {
  held: 'Thank you. We’re holding this shift for you and will confirm with the practice now.',
  taken: 'Thank you. That shift has just been taken. We’ll let you know about the next one.',
  declined: 'No problem, thanks for letting us know.',
  ambiguous: 'You have more than one open offer. Please tap the button on the shift you mean.',
  needs_staff: 'Thanks. We need to check something first, so a coordinator will message you shortly.',
};

/**
 * Handle an inbound message if it answers a shift offer or opts out.
 * Returns true when handled, so no other bot replies as well.
 */
export async function handleShiftReply(args: {
  accountId: string;
  userId: string;
  contactId: string;
  conversationId: string;
  text: string;
  /** WhatsApp ID of the message being answered (button tap or quoted reply). */
  replyTo?: string;
}): Promise<boolean> {
  const reply = parseOfferReply(args.text);
  if (!reply) return false;
  const db = supabaseAdmin();

  let answer: string | undefined;
  if (reply === 'stop') {
    const { data, error } = await db
      .from('locum_profiles')
      .update({ opted_in_at: null, opted_out_at: new Date().toISOString() })
      .eq('account_id', args.accountId)
      .eq('contact_id', args.contactId)
      .select('contact_id');
    if (error) console.error('[shifts] opt-out failed:', error.message);
    if (!data?.length) return false;
    answer = 'Done. You won’t get shift offers from us any more. Message us any time to start again.';
  } else {
    const { data, error } = await db.rpc('answer_shift_offer', {
      p_account_id: args.accountId,
      p_contact_id: args.contactId,
      p_yes: reply === 'yes',
      p_reply_to: args.replyTo ?? null,
    });
    if (error) console.error('[shifts] answer failed:', error.message);
    const result = (data as { result?: string } | null)?.result ?? 'none';
    if (result === 'none') return false;
    answer = ANSWERS[result];
  }

  // The answer is already saved, so a failed send must not undo it.
  if (answer) {
    await engineSendText({ ...args, text: answer }).catch((err) =>
      console.error('[shifts] reply not sent:', err instanceof Error ? err.message : err)
    );
  }
  return true;
}
