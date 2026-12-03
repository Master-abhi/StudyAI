import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity,
  Users,
  Calendar,
  RefreshCw,
  Globe,
  Smartphone,
  Monitor,
  Clock,
  TrendingUp,
  Search
} from 'lucide-react';
import { getApiUrl } from '../../utils/api';

interface LiveSessionItem {
  visitorId: string;
  userId: string | null;
  userName: string | null;
  platform: 'desktop_web' | 'mobile_web' | 'android_apk';
  lastPath: string;
  lastActiveAt: number;
}

interface DailyVisitorRow {
  date: string;
  uniqueVisitors: number;
  visits: number;
}

interface VisitorStatsResponse {
  liveVisitors: number;
  liveWindowSeconds: number;
  liveBreakdown: {
    desktop_web: number;
    mobile_web: number;
    android_apk: number;
  };
  liveSessions: LiveSessionItem[];
  today: {
    date: string;
    uniqueVisitors: number;
    visits: number;
  };
  totals: {
    uniqueVisitors: number;
    totalVisits: number;
  };
  rangeTotals: {
    days: number;
    uniqueVisitors: number;
    visits: number;
  };
  daily: DailyVisitorRow[];
  serverTime: number;
}

interface AdminVisitorsProps {
  currentUser: any;
}

export const AdminVisitors: React.FC<AdminVisitorsProps> = ({ currentUser }) => {
  const [data, setData] = useState<VisitorStatsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [daysPreset, setDaysPreset] = useState<number>(30);
  const [customStart, setCustomStart] = useState<string>('');
  const [customEnd, setCustomEnd] = useState<string>('');
  const [useCustomRange, setUseCustomRange] = useState<boolean>(false);
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [dateSearch, setDateSearch] = useState<string>('');
  const [hoveredDay, setHoveredDay] = useState<DailyVisitorRow | null>(null);

  const fetchVisitorStats = useCallback(async (isBackground = false) => {
    if (!currentUser) return;
    if (!isBackground) {
      setRefreshing(true);
    }
    setError('');
    try {
      const token = await currentUser.getIdToken();
      const params = new URLSearchParams();
      if (useCustomRange && customStart && customEnd) {
        params.set('startDate', customStart);
        params.set('endDate', customEnd);
      } else {
        params.set('days', String(daysPreset));
      }

      const res = await fetch(getApiUrl(`/api/admin/visitors?${params.toString()}`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      const rawText = await res.text();
      let json: any = null;
      try {
        json = rawText ? JSON.parse(rawText) : null;
      } catch {
        throw new Error('Visitor API endpoint backend par abhi deploy/restart nahi hua hai (non-JSON response received).');
      }
      if (!res.ok) {
        throw new Error(json?.error || 'Failed to load visitor analytics.');
      }
      setData(json as VisitorStatsResponse);
    } catch (err: any) {
      console.error('[AdminVisitors Error]:', err);
      setError(err.message || 'Unable to load visitor counter.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [currentUser, daysPreset, useCustomRange, customStart, customEnd]);

  useEffect(() => {
    setLoading(true);
    fetchVisitorStats(false);
  }, [fetchVisitorStats]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchVisitorStats(true);
      }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, fetchVisitorStats]);

  const formatDateLabel = (dateStr: string) => {
    try {
      const [y, m, d] = dateStr.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return dt.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC'
      });
    } catch {
      return dateStr;
    }
  };

  const formatDayName = (dateStr: string) => {
    try {
      const [y, m, d] = dateStr.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return dt.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });
    } catch {
      return '';
    }
  };

  const formatSecondsAgo = (ts: number) => {
    const base = data?.serverTime || Date.now();
    const diffSec = Math.max(0, Math.round((base - ts) / 1000));
    if (diffSec < 5) return 'Just now';
    if (diffSec < 60) return `${diffSec}s ago`;
    return `${Math.floor(diffSec / 60)}m ${diffSec % 60}s ago`;
  };

  const renderPlatformBadge = (platform: LiveSessionItem['platform']) => {
    if (platform === 'android_apk') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[10px] font-black uppercase">
          <Smartphone className="w-3 h-3" />
          APK App
        </span>
      );
    }
    if (platform === 'mobile_web') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-500/15 border border-blue-500/30 text-blue-400 text-[10px] font-black uppercase">
          <Smartphone className="w-3 h-3" />
          Mobile Web
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-saffron/15 border border-saffron/30 text-saffron text-[10px] font-black uppercase">
        <Monitor className="w-3 h-3" />
        Desktop Web
      </span>
    );
  };

  const dailyList = data?.daily || [];
  const chartDaily = [...dailyList].reverse(); // chronological left -> right
  const maxChartValue = Math.max(
    1,
    ...chartDaily.map((d) => Math.max(d.visits, d.uniqueVisitors))
  );

  const filteredDailyRows = dailyList.filter((row) => {
    if (!dateSearch.trim()) return true;
    const q = dateSearch.trim().toLowerCase();
    return (
      row.date.toLowerCase().includes(q) ||
      formatDateLabel(row.date).toLowerCase().includes(q) ||
      formatDayName(row.date).toLowerCase().includes(q)
    );
  });

  if (loading && !data) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3 text-text-muted">
        <div className="w-8 h-8 border-2 border-saffron border-t-transparent rounded-full animate-spin" />
        <span className="text-xs font-bold uppercase tracking-wider">Loading visitor counter...</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-bg-s2 border border-border rounded-xl p-5 shadow-md">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-base font-black text-text uppercase tracking-wider flex items-center gap-2">
              <Activity className="w-5 h-5 text-saffron" />
              <span>Website & App Visitor Counter</span>
            </h2>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-greenL/15 border border-greenL/30 text-greenL text-[10px] font-black uppercase tracking-wider">
              <span className="w-2 h-2 rounded-full bg-greenL animate-ping" />
              <span>{data?.liveVisitors ?? 0} Live Now</span>
            </span>
          </div>
          <p className="text-xs text-text-muted">
            Live active visitors (last {Math.round((data?.liveWindowSeconds || 120) / 60)} min) aur date-wise website/app traffic analytics (IST).
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => setAutoRefresh((prev) => !prev)}
            className={`px-3 py-2 rounded-lg border text-[11px] font-black uppercase tracking-wider cursor-pointer transition-all flex items-center gap-1.5 ${
              autoRefresh
                ? 'bg-greenL/15 border-greenL/40 text-greenL'
                : 'bg-bg-s3 border-border text-text-muted hover:text-text'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{autoRefresh ? 'Live Sync: ON' : 'Live Sync: OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => fetchVisitorStats(false)}
            disabled={refreshing}
            className="px-3.5 py-2 rounded-lg bg-saffron hover:bg-orange-500 disabled:opacity-60 text-bg-s1 text-[11px] font-black uppercase tracking-wider cursor-pointer transition-all flex items-center gap-1.5 shadow"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/25 rounded-xl text-xs text-redL font-semibold">
          {error}
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* 1. Live Visitors */}
        <div className="p-5 bg-bg-s2 border border-greenL/35 rounded-xl shadow-md flex flex-col gap-2 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-greenL flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-greenL animate-pulse" />
              Live Visitors
            </span>
            <Activity className="w-4 h-4 text-greenL" />
          </div>
          <span className="text-3xl font-black text-text">{data?.liveVisitors ?? 0}</span>
          <div className="flex items-center gap-2 flex-wrap text-[10px] text-text-muted font-bold mt-1">
            <span>Desktop: {data?.liveBreakdown?.desktop_web ?? 0}</span>
            <span>•</span>
            <span>Mobile: {data?.liveBreakdown?.mobile_web ?? 0}</span>
            <span>•</span>
            <span>APK: {data?.liveBreakdown?.android_apk ?? 0}</span>
          </div>
        </div>

        {/* 2. Today's Visitors */}
        <div className="p-5 bg-bg-s2 border border-border rounded-xl shadow-md flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-saffron">
              Today ({data?.today?.date ? formatDateLabel(data.today.date) : 'Today'})
            </span>
            <Calendar className="w-4 h-4 text-saffron" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-text">{data?.today?.uniqueVisitors ?? 0}</span>
            <span className="text-[11px] text-text-muted font-bold">unique</span>
          </div>
          <span className="text-[11px] text-text-muted font-semibold">
            Total Visits Today: <strong className="text-text">{data?.today?.visits ?? 0}</strong>
          </span>
        </div>

        {/* 3. Selected Range Visitors */}
        <div className="p-5 bg-bg-s2 border border-border rounded-xl shadow-md flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-blue-400">
              {useCustomRange && customStart && customEnd
                ? `${data?.rangeTotals?.days ?? 0} Days Selected`
                : `Last ${daysPreset} Days`}
            </span>
            <TrendingUp className="w-4 h-4 text-blue-400" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-text">{data?.rangeTotals?.uniqueVisitors ?? 0}</span>
            <span className="text-[11px] text-text-muted font-bold">daily-unique sum</span>
          </div>
          <span className="text-[11px] text-text-muted font-semibold">
            Visits in Range: <strong className="text-text">{data?.rangeTotals?.visits ?? 0}</strong>
          </span>
        </div>

        {/* 4. All-Time Visitors */}
        <div className="p-5 bg-bg-s2 border border-border rounded-xl shadow-md flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-purple-400">
              All-Time Visitors
            </span>
            <Globe className="w-4 h-4 text-purple-400" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-text">{data?.totals?.uniqueVisitors ?? 0}</span>
            <span className="text-[11px] text-text-muted font-bold">unique users</span>
          </div>
          <span className="text-[11px] text-text-muted font-semibold">
            Total Visits: <strong className="text-text">{data?.totals?.totalVisits ?? 0}</strong>
          </span>
        </div>
      </div>

      {/* Date Range Filters + Bar Chart */}
      <div className="bg-bg-s2 border border-border rounded-xl p-5 shadow-md flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-border/60 pb-4">
          <div>
            <h3 className="text-xs font-black uppercase tracking-wider text-text flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-saffron" />
              <span>Date-wise Visitor Trend</span>
            </h3>
            <p className="text-[11px] text-text-muted mt-0.5">
              {hoveredDay
                ? `${formatDateLabel(hoveredDay.date)} (${formatDayName(hoveredDay.date)}) — Unique Visitors: ${hoveredDay.uniqueVisitors} | Total Visits: ${hoveredDay.visits}`
                : 'Bar par hover karein daily unique visitors aur total visits dekhne ke liye.'}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {[7, 14, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setUseCustomRange(false);
                  setDaysPreset(d);
                }}
                className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider border cursor-pointer transition-all ${
                  !useCustomRange && daysPreset === d
                    ? 'bg-saffron text-bg-s1 border-saffron shadow-sm'
                    : 'bg-bg-s3 text-text-muted border-border hover:text-text'
                }`}
              >
                {d}D
              </button>
            ))}

            <div className="flex items-center gap-1.5 flex-wrap ml-1">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="bg-bg-s3 border border-border rounded-lg px-2 py-1 text-[11px] text-text outline-none focus:border-saffron"
                aria-label="Start date"
              />
              <span className="text-[10px] text-text-muted font-bold">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="bg-bg-s3 border border-border rounded-lg px-2 py-1 text-[11px] text-text outline-none focus:border-saffron"
                aria-label="End date"
              />
              <button
                type="button"
                disabled={!customStart || !customEnd}
                onClick={() => setUseCustomRange(true)}
                className="px-2.5 py-1.5 rounded-lg bg-bg-s3 hover:bg-saffron hover:text-bg-s1 border border-border disabled:opacity-40 text-[10px] font-black uppercase cursor-pointer transition-colors"
              >
                Apply
              </button>
            </div>
          </div>
        </div>

        {/* Legend */}
        <div className="flex items-center gap-4 text-[10px] font-bold text-text-muted">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-saffron inline-block" />
            Unique Visitors
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-blue-400/70 inline-block" />
            Total Visits
          </span>
        </div>

        {/* Responsive Bar Chart */}
        <div className="w-full overflow-x-auto pb-2">
          <div className="min-w-[460px] h-48 flex items-end gap-1.5 pt-4 border-b border-border/60">
            {chartDaily.map((day) => {
              const uniquePct = Math.round((day.uniqueVisitors / maxChartValue) * 100);
              const visitsPct = Math.round((day.visits / maxChartValue) * 100);
              return (
                <div
                  key={day.date}
                  onMouseEnter={() => setHoveredDay(day)}
                  onMouseLeave={() => setHoveredDay(null)}
                  className="flex-1 min-w-[14px] h-full flex flex-col justify-end items-center group cursor-pointer"
                  title={`${day.date}: ${day.uniqueVisitors} unique, ${day.visits} visits`}
                >
                  <div className="w-full flex items-end justify-center gap-0.5 h-36 px-0.5">
                    <div
                      style={{ height: `${Math.max(day.uniqueVisitors > 0 ? 6 : 2, uniquePct)}%` }}
                      className="flex-1 max-w-[12px] bg-saffron/90 group-hover:bg-saffron rounded-t transition-all"
                    />
                    <div
                      style={{ height: `${Math.max(day.visits > 0 ? 6 : 2, visitsPct)}%` }}
                      className="flex-1 max-w-[12px] bg-blue-400/60 group-hover:bg-blue-400 rounded-t transition-all"
                    />
                  </div>
                  <span className="text-[8px] text-text-muted font-bold mt-1.5 truncate max-w-full">
                    {chartDaily.length <= 15 ? day.date.slice(5) : day.date.slice(8)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Grid: Date-wise Table & Live Visitors List */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Date-wise Visitor Table */}
        <div className="xl:col-span-7 bg-bg-s2 border border-border rounded-xl p-5 shadow-md flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-text flex items-center gap-2">
              <Calendar className="w-4 h-4 text-saffron" />
              <span>Date-wise Visitor Log</span>
            </h3>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-text-muted absolute left-3 top-2.5" />
              <input
                type="text"
                value={dateSearch}
                onChange={(e) => setDateSearch(e.target.value)}
                placeholder="Search date (e.g. 2026-12)..."
                className="bg-bg-s3 border border-border focus:border-saffron rounded-lg pl-8 pr-3 py-1.5 text-xs text-text outline-none w-full sm:w-56"
              />
            </div>
          </div>

          <div className="overflow-x-auto max-h-[380px] overflow-y-auto border border-border/60 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-bg-s3 sticky top-0 z-10 text-[10px] font-black uppercase text-text-muted tracking-wider">
                <tr>
                  <th className="py-2.5 px-3.5 border-b border-border">Date (IST)</th>
                  <th className="py-2.5 px-3.5 border-b border-border">Day</th>
                  <th className="py-2.5 px-3.5 border-b border-border text-right">Unique Visitors</th>
                  <th className="py-2.5 px-3.5 border-b border-border text-right">Total Visits</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {filteredDailyRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-text-muted">
                      No visitor records found for this filter.
                    </td>
                  </tr>
                ) : (
                  filteredDailyRows.map((row) => {
                    const isToday = row.date === data?.today?.date;
                    return (
                      <tr
                        key={row.date}
                        className={`hover:bg-bg-s3/60 transition-colors ${isToday ? 'bg-saffron/5' : ''}`}
                      >
                        <td className="py-2.5 px-3.5 font-bold text-text whitespace-nowrap">
                          {formatDateLabel(row.date)}
                          {isToday && (
                            <span className="ml-2 px-1.5 py-0.5 rounded bg-saffron/20 text-saffron text-[9px] font-black uppercase">
                              Today
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5 text-text-muted font-semibold">
                          {formatDayName(row.date)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-black text-saffron">
                          {row.uniqueVisitors}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-bold text-text">
                          {row.visits}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Live Active Visitors Table */}
        <div className="xl:col-span-5 bg-bg-s2 border border-border rounded-xl p-5 shadow-md flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-black uppercase tracking-wider text-text flex items-center gap-2">
              <Users className="w-4 h-4 text-greenL" />
              <span>Live Active Visitors ({data?.liveVisitors ?? 0})</span>
            </h3>
            <span className="text-[10px] font-bold text-text-muted">
              Active in last 2m
            </span>
          </div>

          <div className="overflow-y-auto max-h-[380px] flex flex-col gap-2.5 pr-1">
            {!data?.liveSessions || data.liveSessions.length === 0 ? (
              <div className="py-12 text-center text-xs text-text-muted border border-dashed border-border rounded-lg">
                Abhi koi live visitor active nahi hai.
              </div>
            ) : (
              data.liveSessions.map((sess) => (
                <div
                  key={sess.visitorId}
                  className="p-3 bg-bg-s3/70 border border-border/70 rounded-lg flex items-center justify-between gap-3"
                >
                  <div className="flex flex-col min-w-0 gap-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="w-2 h-2 rounded-full bg-greenL shrink-0" />
                      <span className="text-xs font-black text-text truncate">
                        {sess.userName || `Visitor (${sess.visitorId.slice(-6)})`}
                      </span>
                      {renderPlatformBadge(sess.platform)}
                    </div>
                    <div className="text-[10px] text-text-muted font-semibold flex items-center gap-2 pl-4">
                      <span className="uppercase tracking-wider">Page: {sess.lastPath || 'home'}</span>
                    </div>
                  </div>
                  <span className="text-[10px] font-black text-greenL whitespace-nowrap shrink-0">
                    {formatSecondsAgo(sess.lastActiveAt)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
