import { Redis } from '@upstash/redis';


const LIMITS = { reqPerMin: 30, reqPerDay: 1000, tokPerMin: 12000, tokPerDay: 100000 };

export default async function handler(req, res) {
  const now = Date.now();
  const minuteKey = `usage:minute:${Math.floor(now / 60000)}`;
  const dayKey = `usage:day:${Math.floor(now / 86400000)}`;

  let minReq = 0, minTok = 0, dayReq = 0, dayTok = 0;
  try {
    const redis = Redis.fromEnv();
    [minReq, minTok, dayReq, dayTok] = await Promise.all([
      redis.get(`${minuteKey}:req`),
      redis.get(`${minuteKey}:tok`),
      redis.get(`${dayKey}:req`),
      redis.get(`${dayKey}:tok`),
    ]);
  } catch (err) {
    // Redis unreachable: report zero usage instead of crashing the page.
    console.error('Redis unavailable:', err instanceof Error ? err.message : String(err));
  }

  return res.status(200).json({
    minute: { requests: minReq || 0, tokens: minTok || 0 },
    day: { requests: dayReq || 0, tokens: dayTok || 0 },
    limits: LIMITS
  });
}
