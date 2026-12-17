import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import { cancelShift, confirmShift, MAX_OFFERS, releaseShift, sendOffers, ShiftError } from '@/lib/shifts/offers';
import type { Shift } from '@/lib/shifts/types';

export const maxDuration = 60;

// POST { action: 'offer' | 'confirm' | 'release' | 'cancel', contact_ids? }
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('agent');
    const limit = checkRateLimit(`shifts:${ctx.userId}`, RATE_LIMITS.send);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const body = await request.json().catch(() => null);
    // Read as the user, so row-level security proves it is their shift.
    const { data } = await ctx.supabase.from('shifts').select('*').eq('id', id).maybeSingle();
    const shift = data as Shift | null;
    if (!shift) return NextResponse.json({ error: 'Shift not found.' }, { status: 404 });

    switch (body?.action) {
      case 'offer': {
        const ids: unknown = body.contact_ids;
        if (!Array.isArray(ids) || !ids.length || ids.length > MAX_OFFERS || !ids.every((x) => typeof x === 'string'))
          return NextResponse.json({ error: `Choose between 1 and ${MAX_OFFERS} locums.` }, { status: 400 });
        return NextResponse.json(await sendOffers(ctx, shift, ids));
      }
      case 'confirm':
        return NextResponse.json(await confirmShift(ctx, shift));
      case 'release':
        return NextResponse.json(await releaseShift(ctx, shift));
      case 'cancel':
        return NextResponse.json(await cancelShift(ctx, shift));
      default:
        return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
    }
  } catch (err) {
    if (err instanceof ShiftError) return NextResponse.json({ error: err.message }, { status: 409 });
    return toErrorResponse(err);
  }
}
