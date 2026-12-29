/**
 * WODXP BETA: analyse a meal photo.
 *
 * The browser sends one downscaled JPEG (base64). We check the user is logged in, apply a
 * daily limit, send the image to the Claude API and return a validated estimate.
 * The photo is never stored: it only exists in memory while this request runs.
 * Needs ANTHROPIC_API_KEY in the Vercel environment variables.
 */
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { parseAnalysis, SYSTEM_PROMPT, USER_PROMPT } from '@/lib/betaMeal';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MAX_BASE64_CHARS = 2_000_000; // about 1.5 MB of JPEG
const DAILY_LIMIT = 20;
const MODEL = process.env.BETA_MEAL_MODEL || 'claude-sonnet-5-5';

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return fail(503, 'Photo analysis is not set up yet.');

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail(401, 'Please log in again.');

  let image = '';
  try {
    const body = (await request.json()) as { image?: unknown };
    image = typeof body.image === 'string' ? body.image : '';
  } catch {
    return fail(400, 'Could not read the photo.');
  }
  // Must be a JPEG ("/9j/" is how a JPEG starts in base64) and not too large.
  if (!image.startsWith('/9j/') || image.length > MAX_BASE64_CHARS || !/^[A-Za-z0-9+/=]+$/.test(image)) {
    return fail(400, 'Please use a normal photo (JPEG).');
  }

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count, error: countError } = await supabase
    .from('beta_meal_scans')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', since);
  if (countError) return fail(500, 'Something went wrong. Try again.');
  if ((count ?? 0) >= DAILY_LIMIT) return fail(429, `You have reached today's limit of ${DAILY_LIMIT} photos. Try again tomorrow.`);

  const { error: insertError } = await supabase.from('beta_meal_scans').insert({ user_id: user.id });
  if (insertError) return fail(500, 'Something went wrong. Try again.');

  let reply: Response;
  try {
    reply = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 900,
        system: SYSTEM_PROMPT,
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
            { type: 'text', text: USER_PROMPT },
          ],
        }],
      }),
      signal: AbortSignal.timeout(25000),
    });
  } catch {
    return fail(504, 'The analysis took too long. Try again.');
  }
  if (!reply.ok) return fail(502, 'The analysis failed. Try again in a moment.');

  let text = '';
  try {
    const data = (await reply.json()) as { content?: Array<{ type: string; text?: string }> };
    text = (data.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('');
  } catch {
    return fail(502, 'The analysis failed. Try again in a moment.');
  }

  const analysis = parseAnalysis(text);
  if (!analysis) return fail(502, 'Could not understand the result. Try another photo.');
  return NextResponse.json({ analysis });
}
