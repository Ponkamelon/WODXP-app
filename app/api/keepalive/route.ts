/**
 * KEEP-ALIVE
 *
 * Called once a day by a Vercel Cron job (see vercel.json). It runs one tiny,
 * read-only query so the Supabase project always has recent activity and the
 * free plan does not pause it after a week of inactivity.
 *
 * It reads one row of public game data (level_definitions) and returns no data.
 * If CRON_SECRET is set in Vercel, Vercel sends it as a Bearer token and we
 * require it; if it is not set the endpoint still works (it is harmless).
 */
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.json({ ok: false }, { status: 500 });

  try {
    const res = await fetch(`${url}/rest/v1/level_definitions?select=level&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    return NextResponse.json({ ok: res.ok }, { status: res.ok ? 200 : 502 });
  } catch {
    return NextResponse.json({ ok: false }, { status: 504 });
  }
}
