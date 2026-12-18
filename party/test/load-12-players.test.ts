import { afterEach, describe, expect, it, vi } from 'vitest';
import { runLocalLoadTest, summarizeLatencies } from '../scripts/load-test-12-players';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('12-player concurrent load simulation', () => {
  it('completes a 12-player round with reconnect recovery, fault rejection, progress broadcasts, and exact leaderboard totals', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const report = await runLocalLoadTest({ players: 12, waves: 12, tapsPerBatch: 5, groupId: 'g-load-test' });

    expect(report.mode).toBe('local-mock');
    expect(report.liveAwsMetricsStatus).toContain('NOT_YET_MEASURED');
    expect(report.errors).toEqual([]);
    expect(report.playerCount).toBe(12);
    // 12 initial joins + 1 mid-round reconnect
    expect(report.connectionAttempts).toBe(13);
    expect(report.connectionSuccessCount).toBe(13);
    expect(report.connectionFailureCount).toBe(0);
    expect(report.connectionSuccessRate).toBe(100);
    // 12 initial syncs + 1 reconnect sync
    expect(report.syncSuccessCount).toBe(13);
    expect(report.startSuccessCount).toBe(1);
    expect(report.tapAttemptsValid).toBe(12 * 12);
    expect(report.tapAcceptedCount).toBe(12 * 12);
    expect(report.tapRejectedExpectedCount).toBe(2);
    expect(report.tapUnexpectedFailures).toBe(0);
    expect(report.progressBroadcastCount).toBeGreaterThan(0);
    expect(report.resultsDeliveredCount).toBe(12);
    expect(report.reconnectRecovered).toBe(true);
    expect(report.oldSocketRejected).toBe(true);
    expect(report.leaderboardAccurate).toBe(true);
    expect(report.winner).toBe('u-1');
    expect(report.inProcessHandlerLatencyMs.count).toBeGreaterThan(150);
  });

  it('computes latency percentiles deterministically including empty input', () => {
    expect(summarizeLatencies([])).toEqual({
      count: 0,
      minMs: 0,
      p50Ms: 0,
      p95Ms: 0,
      maxMs: 0,
      meanMs: 0,
    });
    const summary = summarizeLatencies([10, 20, 30, 40, 50]);
    expect(summary).toEqual({
      count: 5,
      minMs: 10,
      p50Ms: 30,
      p95Ms: 40,
      maxMs: 50,
      meanMs: 30,
    });
  });
});
