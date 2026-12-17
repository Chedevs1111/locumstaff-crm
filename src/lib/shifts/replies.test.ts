import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc, optOut, send } = vi.hoisted(() => ({ rpc: vi.fn(), optOut: vi.fn(), send: vi.fn() }));
vi.mock('@/lib/automations/meta-send', () => ({ engineSendText: send }));
vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: () => ({
    rpc,
    from: () => ({ update: () => ({ eq: () => ({ eq: () => ({ select: optOut }) }) }) }),
  }),
}));

import { handleShiftReply, parseOfferReply } from './replies';
import { containsSaId } from './sa-id';

const message = { accountId: 'a', userId: 'u', contactId: 'c', conversationId: 'v' };

beforeEach(() => {
  vi.clearAllMocks();
  send.mockResolvedValue({ whatsapp_message_id: 'w' });
});

describe('parseOfferReply', () => {
  it.each([
    ['Yes', 'yes'],
    [' YES!! ', 'yes'],
    ['ja', 'yes'],
    ['No thanks.', 'no'],
    ['STOP', 'stop'],
    ['yes but can I start at ten?', null],
    ['no problem, see you there', null],
    ['', null],
  ])('reads %j as %s', (text, reply) => expect(parseOfferReply(text)).toBe(reply));
});

describe('handleShiftReply', () => {
  it('passes the tapped offer to the database and tells the locum the result', async () => {
    rpc.mockResolvedValue({ data: { result: 'held' }, error: null });
    expect(await handleShiftReply({ ...message, text: 'Yes', replyTo: 'wamid.1' })).toBe(true);
    expect(rpc).toHaveBeenCalledWith('answer_shift_offer', {
      p_account_id: 'a',
      p_contact_id: 'c',
      p_yes: true,
      p_reply_to: 'wamid.1',
    });
    expect(send.mock.calls[0][0].text).toContain('holding this shift');
  });

  it('leaves ordinary chat to the other bots', async () => {
    expect(await handleShiftReply({ ...message, text: 'Where do I park?' })).toBe(false);
    rpc.mockResolvedValue({ data: { result: 'none' }, error: null });
    expect(await handleShiftReply({ ...message, text: 'yes' })).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('still counts the answer when the thank-you cannot be sent', async () => {
    rpc.mockResolvedValue({ data: { result: 'held' }, error: null });
    send.mockRejectedValue(new Error('down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await handleShiftReply({ ...message, text: 'Yes' })).toBe(true);
  });

  it('opts a locum out on STOP, and ignores STOP from anyone else', async () => {
    optOut.mockResolvedValue({ data: [{ contact_id: 'c' }], error: null });
    expect(await handleShiftReply({ ...message, text: 'stop' })).toBe(true);
    optOut.mockResolvedValue({ data: [], error: null });
    expect(await handleShiftReply({ ...message, text: 'stop' })).toBe(false);
  });
});

describe('containsSaId', () => {
  it.each([
    ['My ID is 8001015009087', true],
    ['800101 5009 087', true],
    ['8001015009088', false], // wrong check digit
    ['8013015009087', false], // no month 13
    ['Call 0820000001', false],
    ['Order 98001015009087', false], // part of a longer number
  ])('%j -> %s', (text, found) => expect(containsSaId(text)).toBe(found));
});
