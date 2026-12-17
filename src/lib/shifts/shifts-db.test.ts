import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from './test-db';

const OWNER = 'a0000000-0000-4000-8000-000000000001';
const STRANGER = 'b0000000-0000-4000-8000-000000000002';

let db: PGlite;
let account: string;
let otherAccount: string;

const one = async <T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
) => (await db.query<T>(sql, params)).rows[0];

/** Run as a signed-in user, with row-level security on. */
async function as<T>(userId: string, work: () => Promise<T>): Promise<T> {
  await db.exec(
    `SET request.jwt.claims = '{"sub":"${userId}","role":"authenticated"}'; SET ROLE authenticated;`
  );
  try {
    return await work();
  } finally {
    await db.exec('RESET ROLE; RESET request.jwt.claims;');
  }
}

let phone = 27820000000;
async function addLocum(name: string, over: Record<string, unknown> = {}) {
  const { id } = await one<{ id: string }>(
    `INSERT INTO contacts (user_id, account_id, name, phone) VALUES ($1, $2, $3, $4) RETURNING id`,
    [OWNER, account, name, String(++phone)]
  );
  const row: Record<string, unknown> = {
    contact_id: id,
    account_id: account,
    profession: 'gp',
    council: 'HPCSA',
    registration_number: 'MP0000000',
    registration_checked_on: '2026-01-01',
    registration_expires_on: '2099-01-01',
    indemnity_expires_on: '2099-01-01',
    province: 'Gauteng',
    city: 'Pretoria',
    opted_in_at: '2026-01-01',
    ...over,
  };
  const keys = Object.keys(row);
  await db.query(
    `INSERT INTO locum_profiles (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
    Object.values(row)
  );
  return id;
}

async function addShift(startsInDays = 3) {
  const { id } = await one<{ id: string }>(
    `INSERT INTO shifts (account_id, facility, profession, province, city, starts_at, ends_at)
     VALUES ($1, 'Test Practice', 'gp', 'Gauteng', 'Pretoria',
             date_trunc('day', now()) + $2::int * interval '1 day' + interval '8 hours',
             date_trunc('day', now()) + $2::int * interval '1 day' + interval '16 hours') RETURNING id`,
    [account, startsInDays]
  );
  return id;
}

let clock = 0;
/** Store an outbound message in the locum's chat. */
async function say(contact: string, messageId: string) {
  const conversation =
    (await one<{ id: string }>(
      `SELECT id FROM conversations WHERE contact_id = $1`,
      [contact]
    )) ??
    (await one<{ id: string }>(
      `INSERT INTO conversations (user_id, account_id, contact_id) VALUES ($1, $2, $3) RETURNING id`,
      [OWNER, account, contact]
    ));
  await db.query(
    `INSERT INTO messages (conversation_id, sender_type, content_text, message_id, created_at)
     VALUES ($1, 'bot', 'x', $2, now() + $3::int * interval '1 second')`,
    [conversation.id, messageId, ++clock]
  );
}

/** Reserve, then mark as sent, as the real sender does. */
async function offer(shift: string, contacts: string[]) {
  const { rows } = await db.query<{ id: string }>(
    `SELECT start_shift_offers($1, $2, $3) AS id`,
    [account, shift, contacts]
  );
  for (const { id } of rows) {
    const wamid = `wamid.${shift}.${id}.${++clock}`;
    await db.query(
      `UPDATE shift_offers SET status = 'sent', whatsapp_message_id = $3 WHERE shift_id = $1 AND contact_id = $2`,
      [shift, id, wamid]
    );
    await say(id, wamid);
  }
  return rows.map((r) => r.id);
}

/** With `shift`: a button tap on that offer. Without: a typed yes/no. */
const answer = async (contact: string, yes: boolean, shift?: string) =>
  (
    await one<{ r: { result: string; shift_id?: string } }>(
      `SELECT answer_shift_offer($1, $2, $3,
         (SELECT whatsapp_message_id FROM shift_offers WHERE shift_id = $4 AND contact_id = $2)) AS r`,
      [account, contact, yes, shift ?? null]
    )
  ).r;
const shiftRow = (id: string) =>
  one(`SELECT * FROM shifts WHERE id = $1`, [id]);

beforeAll(async () => {
  db = await createTestDb();
  await db.query(
    `INSERT INTO auth.users (id, email) VALUES ($1, 'a@test.dev'), ($2, 'b@test.dev')`,
    [OWNER, STRANGER]
  );
  const accountOf = async (user: string) =>
    (
      await one<{ account_id: string }>(
        `SELECT account_id FROM profiles WHERE user_id = $1`,
        [user]
      )
    ).account_id;
  account = await accountOf(OWNER);
  otherAccount = await accountOf(STRANGER);
}, 120_000);
beforeEach(async () => {
  await db.exec('DELETE FROM shifts; DELETE FROM contacts;');
});
afterAll(() => db?.close());

describe('who may be offered a shift', () => {
  it.each([
    [{ profession: 'nurse' }, 'profession'],
    [{ province: 'Limpopo' }, 'province'],
    [{ registration_checked_on: null }, 'registration_unchecked'],
    [{ registration_expires_on: null }, 'registration_expired'],
    [{ indemnity_expires_on: null }, 'indemnity_expired'],
    [{ opted_in_at: null }, 'not_opted_in'],
  ])('blocks %o as %s and sends nothing', async (over, code) => {
    const locum = await addLocum('A', over);
    const shift = await addShift();
    const row = await as(OWNER, () =>
      one(`SELECT * FROM shift_candidates($1)`, [shift])
    );
    expect(row.blockers).toEqual([code]);
    expect(await offer(shift, [locum])).toEqual([]);
    expect((await shiftRow(shift)).status).toBe('open');
  });

  it('judges expiry on the day of the shift, not today', async () => {
    const soon = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
    const locum = await addLocum('A', { registration_expires_on: soon });
    expect(await offer(await addShift(2), [locum])).toEqual([locum]);
    expect(await offer(await addShift(10), [locum])).toEqual([]);
  });

  it('does not message the same person twice', async () => {
    const locum = await addLocum('A');
    const shift = await addShift();
    expect(await offer(shift, [locum])).toEqual([locum]);
    expect(await offer(shift, [locum])).toEqual([]);
  });
});

describe('answers', () => {
  it('gives the shift to the first yes and tells the next it is taken', async () => {
    const [a, b] = [await addLocum('A'), await addLocum('B')];
    const shift = await addShift();
    await offer(shift, [a, b]);
    expect((await answer(b, true, shift)).result).toBe('held');
    expect((await answer(a, true, shift)).result).toBe('taken');
    expect((await answer(b, true, shift)).result).toBe('already');
    expect(await shiftRow(shift)).toMatchObject({
      status: 'held',
      locum_contact_id: b,
    });
  });

  it('accepts a typed yes straight after the only open offer', async () => {
    const a = await addLocum('A');
    const shift = await addShift();
    await offer(shift, [a]);
    expect(await answer(a, true)).toEqual({ result: 'held', shift_id: shift });
  });

  it('asks which shift when a typed yes could mean two', async () => {
    const a = await addLocum('A');
    const [s1, s2] = [await addShift(3), await addShift(4)];
    await offer(s1, [a]);
    await offer(s2, [a]);
    expect((await answer(a, true)).result).toBe('ambiguous');
    expect(await answer(a, true, s1)).toEqual({ result: 'held', shift_id: s1 });
  });

  it('ignores a typed yes once the chat has moved on', async () => {
    const a = await addLocum('A');
    const shift = await addShift();
    await offer(shift, [a]);
    await say(a, 'wamid.coordinator-question');
    expect((await answer(a, true)).result).toBe('none');
    expect((await shiftRow(shift)).status).toBe('offered');
  });

  it('will not let one locum hold two shifts at the same time', async () => {
    const a = await addLocum('A');
    const [s1, s2] = [await addShift(3), await addShift(3)];
    await offer(s1, [a]);
    await offer(s2, [a]);
    expect((await answer(a, true, s1)).result).toBe('held');
    expect((await answer(a, true, s2)).result).toBe('needs_staff');
    expect((await shiftRow(s2)).status).toBe('offered');
  });

  it('re-checks credentials when the answer arrives', async () => {
    const a = await addLocum('A');
    const shift = await addShift();
    await offer(shift, [a]);
    await db.query(
      `UPDATE locum_profiles SET indemnity_expires_on = '2020-01-01' WHERE contact_id = $1`,
      [a]
    );
    expect((await answer(a, true, shift)).result).toBe('needs_staff');
    expect((await shiftRow(shift)).status).toBe('offered');
  });

  it('lets a no become a yes, but never drops a held shift quietly', async () => {
    const a = await addLocum('A');
    const shift = await addShift();
    await offer(shift, [a]);
    expect((await answer(a, false, shift)).result).toBe('declined');
    expect((await answer(a, true, shift)).result).toBe('held');
    expect((await answer(a, false, shift)).result).toBe('needs_staff');
    expect((await shiftRow(shift)).status).toBe('held');
  });

  it('puts a released shift back on offer, and the runner-up can be asked again', async () => {
    const [a, b] = [await addLocum('A'), await addLocum('B')];
    const shift = await addShift();
    await offer(shift, [a, b]);
    await answer(a, true, shift);
    await answer(b, true, shift);
    expect(
      (await one(`SELECT release_shift($1, $2) AS c`, [account, shift])).c
    ).toBe(a);
    expect(await shiftRow(shift)).toMatchObject({
      status: 'offered',
      locum_contact_id: null,
    });
    expect(await offer(shift, [a, b])).toEqual([b]);
  });

  it('keeps the shift when a locum’s contact is erased', async () => {
    const a = await addLocum('A');
    const shift = await addShift();
    await offer(shift, [a]);
    await answer(a, true, shift);
    await db.query(`DELETE FROM contacts WHERE id = $1`, [a]);
    expect(await shiftRow(shift)).toMatchObject({
      status: 'held',
      locum_contact_id: null,
      account_id: account,
    });
  });
});

describe('access', () => {
  it('hides everything from another account', async () => {
    const locum = await addLocum('A');
    const shift = await addShift();
    await offer(shift, [locum]);
    await as(STRANGER, async () => {
      for (const table of ['locum_profiles', 'shifts', 'shift_offers'])
        expect((await db.query(`SELECT * FROM ${table}`)).rows).toEqual([]);
      expect(
        (await db.query(`SELECT * FROM shift_candidates($1)`, [shift])).rows
      ).toEqual([]);
    });
  });

  it('lets staff add open shifts, but not fill or answer them behind the server', async () => {
    const locum = await addLocum('A');
    const insert = (status: string) =>
      db.query(
        `INSERT INTO shifts (account_id, created_by, facility, profession, province, city, starts_at, ends_at, status)
         VALUES ($1, $2, 'P', 'gp', 'Gauteng', 'Pretoria', now() + interval '1 day', now() + interval '2 days', $3)`,
        [account, OWNER, status]
      );
    await as(OWNER, async () => {
      await insert('open');
      await expect(insert('filled')).rejects.toThrow(/row-level security/);
      await expect(
        db.query(`UPDATE shifts SET status = 'filled'`)
      ).rejects.toThrow(/permission denied/);
      await expect(
        db.query(`SELECT answer_shift_offer($1, $2, true)`, [account, locum])
      ).rejects.toThrow(/permission denied/);
      await expect(
        db.query(`SELECT release_shift($1, $1)`, [account])
      ).rejects.toThrow(/permission denied/);
    });
  });

  it('refuses a locum profile for another account’s contact', async () => {
    const { id } = await one(
      `INSERT INTO contacts (user_id, account_id, name, phone) VALUES ($1, $2, 'X', '27830000000') RETURNING id`,
      [STRANGER, otherAccount]
    );
    await expect(
      as(OWNER, () =>
        db.query(
          `INSERT INTO locum_profiles (contact_id, account_id, profession, council, registration_number, province)
           VALUES ($1, $2, 'gp', 'HPCSA', 'MP1', 'Gauteng')`,
          [id, account]
        )
      )
    ).rejects.toThrow(/foreign key/);
  });
});
