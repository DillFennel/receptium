import { ApiError } from "../lib/errors.ts";
export class RateLimiter {
  private buckets = new Map<string, { count: number; until: number }>();
  private maxBuckets: number;
  constructor(maxBuckets = 10000) {
    this.maxBuckets = maxBuckets;
  }
  check(key: string, limit: number, windowMs = 60000, now = Date.now()) {
    let bucket = this.buckets.get(key);
    if (!bucket || bucket.until <= now) {
      for (const [k, v] of this.buckets)
        if (v.until <= now) this.buckets.delete(k);
      if (!bucket && this.buckets.size >= this.maxBuckets)
        throw new ApiError(
          429,
          "RATE_LIMITED",
          "Слишком много запросов. Попробуйте через минуту.",
        );
      bucket = { count: 0, until: now + windowMs };
      this.buckets.set(key, bucket);
    }
    if (++bucket.count > limit)
      throw new ApiError(
        429,
        "RATE_LIMITED",
        "Слишком много запросов. Попробуйте через минуту.",
      );
  }
}
