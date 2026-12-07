import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  Trophy,
  Crown,
  Calendar,
  Clock,
  Users,
  CheckCircle2,
  Play,
  Award,
  Sparkles,
  Loader2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  BookmarkCheck,
  RefreshCw,
  Lock,
  CheckCircle
} from 'lucide-react';
import { getApiUrl } from '../utils/api';
import { MCQCard } from './MCQCard';
import { OptionList } from './OptionList';
import type { Question } from '../types';

interface Top10Ranker {
  rank: number;
  displayName: string;
  score: number;
  maxScore: number;
  correct: number;
  wrong: number;
  accuracy: number;
  timeTakenSeconds: number;
  prizeAmount: number;
  prizePaid?: boolean;
  isMe?: boolean;
}

interface SundayTestItem {
  id: string;
  title: string;
  description?: string;
  startTime: string;
  endTime: string;
  startTimeMs: number;
  endTimeMs: number;
  durationMinutes: number;
  language: 'hindi' | 'english';
  positiveMarks: number;
  negativeMarks: number;
  totalQuestions: number;
  enrolledCount: number;
  submittedCount: number;
  status: 'upcoming' | 'live' | 'ended';
  isEnrolled: boolean;
  hasSubmitted: boolean;
  mySubmission?: {
    score: number;
    maxScore: number;
    correct: number;
    wrong: number;
    skipped: number;
    accuracy: number;
    timeTakenSeconds: number;
    submittedAt: string;
  } | null;
  myRank?: {
    rank: number;
    totalParticipants: number;
    prizeAmount: number;
  } | null;
  top10?: Top10Ranker[];
}

interface SundayMahaTestTabProps {
  currentUser: any;
  onOpenAuth: () => void;
  onLiveTestModeChange?: (isLiveRunning: boolean) => void;
  onGoBack?: () => void;
  bookmarkedQuestions?: Question[];
  onToggleBookmark?: (question: Question) => void;
  onReportQuestion?: (question: Question) => void;
}

function formatCountdown(ms: number): string {
  if (ms <= 0) return '00s';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return `${days}d ${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
  if (hours > 0) return `${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
  return `${pad(mins)}m ${pad(secs)}s`;
}

function formatDurationMMSS(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function formatDateTimeIST(ms: number): string {
  try {
    return new Date(ms).toLocaleString('en-IN', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata'
    });
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export const SundayMahaTestTab: React.FC<SundayMahaTestTabProps> = ({
  currentUser,
  onOpenAuth,
  onLiveTestModeChange,
  onGoBack,
  bookmarkedQuestions = [],
  onToggleBookmark,
  onReportQuestion
}) => {
  const [tests, setTests] = useState<SundayTestItem[]>([]);
  const [selectedTestId, setSelectedTestId] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(Date.now());
  const [enrollingId, setEnrollingId] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);

  // Live Test Runner State
  const [liveSession, setLiveSession] = useState<{
    testId: string;
    title: string;
    questions: Question[];
    durationSec: number;
    startedAtMs: number;
    deadlineMs: number;
    endTimeMs: number;
    positiveMarks: number;
    negativeMarks: number;
  } | null>(null);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [markedForReview, setMarkedForReview] = useState<boolean[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [showPaletteModal, setShowPaletteModal] = useState<boolean>(false);
  const [submitNotice, setSubmitNotice] = useState<string>('');
  const autoSubmittedRef = useRef<boolean>(false);
  const submitLockRef = useRef<boolean>(false);
  const confirmDialogRef = useRef<HTMLDialogElement | null>(null);
  const exitDialogRef = useRef<HTMLDialogElement | null>(null);

  const loadTests = useCallback(async (isSilent = false, forceFresh = false) => {
    if (!isSilent) setRefreshing(true);
    setError('');
    try {
      const headers: Record<string, string> = {};
      if (currentUser && typeof currentUser.getIdToken === 'function') {
        try {
          const token = await currentUser.getIdToken();
          if (token) headers['Authorization'] = `Bearer ${token}`;
        } catch {}
      }

      const url = getApiUrl(`/api/sunday-tests/current${forceFresh ? '?fresh=1' : ''}`);
      const res = await fetch(url, { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load Sunday Maha Tests.');
      }
      if (typeof data.serverTime === 'number') {
        setServerOffsetMs(data.serverTime - Date.now());
      }
      const list: SundayTestItem[] = Array.isArray(data.tests) ? data.tests : [];
      setTests(list);
      setSelectedTestId(prev => (prev && list.some(t => t.id === prev) ? prev : (list[0]?.id || '')));
    } catch (err: any) {
      console.error('[SundayMahaTest Load Error]:', err);
      setError(err.message || 'Could not load Sunday Maha Test details.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [currentUser]);

  useEffect(() => {
    setLoading(true);
    loadTests(true);
  }, [loadTests]);

  // 1-second ticker for countdowns and live status transitions
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [serverOffsetMs]);

  // Notify parent when live test runner opens/closes
  useEffect(() => {
    onLiveTestModeChange?.(Boolean(liveSession));
    return () => {
      onLiveTestModeChange?.(false);
    };
  }, [liveSession, onLiveTestModeChange]);

  const selectedTest = tests.find(t => t.id === selectedTestId) || tests[0] || null;

  // Compute real-time status from nowMs
  const computedStatus: 'upcoming' | 'live' | 'ended' = selectedTest
    ? nowMs < selectedTest.startTimeMs
      ? 'upcoming'
      : nowMs < selectedTest.endTimeMs
        ? 'live'
        : 'ended'
    : 'upcoming';

  // Auto-refresh leaderboard if test just transitioned from live -> ended
  const prevStatusRef = useRef<string>('');
  useEffect(() => {
    if (selectedTest && prevStatusRef.current === 'live' && computedStatus === 'ended') {
      loadTests(true);
    }
    prevStatusRef.current = computedStatus;
  }, [computedStatus, selectedTest, loadTests]);

  const handleEnroll = async (testId: string) => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    setEnrollingId(testId);
    setError('');
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(getApiUrl(`/api/sunday-tests/${testId}/enroll`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          displayName: currentUser.displayName || ''
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Enrollment failed.');
      }
      await loadTests(true);
    } catch (err: any) {
      setError(err.message || 'Could not enroll right now.');
    } finally {
      setEnrollingId(null);
    }
  };

  const handleStartLiveTest = async (test: SundayTestItem) => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    setStartingId(test.id);
    setError('');
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(getApiUrl(`/api/sunday-tests/${test.id}/questions`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not start live test.');
      }

      const qs: Question[] = Array.isArray(data.questions) ? data.questions : [];
      if (qs.length === 0) {
        throw new Error('No questions found in this test.');
      }

      // Restore draft answers if user refreshed mid-test
      let initialAnswers: (number | null)[] = Array(qs.length).fill(null);
      try {
        const draftRaw = sessionStorage.getItem(`cg_smt_draft_${test.id}_${currentUser.uid}`);
        if (draftRaw) {
          const parsed = JSON.parse(draftRaw);
          if (Array.isArray(parsed) && parsed.length === qs.length) {
            initialAnswers = parsed;
          }
        }
      } catch {}

      autoSubmittedRef.current = false;
      submitLockRef.current = false;
      setSubmitNotice('');
      const initialDurationSec = data.remainingSeconds || test.durationMinutes * 60;
      const startedAtMs = Date.now();
      const deadlineMs = startedAtMs + initialDurationSec * 1000;
      setAnswers(initialAnswers);
      setMarkedForReview(Array(qs.length).fill(false));
      setCurrentIdx(0);
      setRemainingSec(initialDurationSec);
      setElapsedSec(0);
      setLiveSession({
        testId: test.id,
        title: data.test?.title || test.title,
        questions: qs,
        durationSec: initialDurationSec,
        startedAtMs,
        deadlineMs,
        endTimeMs: data.test?.endTimeMs || test.endTimeMs,
        positiveMarks: data.test?.positiveMarks ?? test.positiveMarks,
        negativeMarks: data.test?.negativeMarks ?? test.negativeMarks
      });
    } catch (err: any) {
      setError(err.message || 'Unable to start live test.');
    } finally {
      setStartingId(null);
    }
  };

  const exitLiveTestRunner = useCallback((clearDraft = false) => {
    if (confirmDialogRef.current?.open) confirmDialogRef.current.close();
    if (exitDialogRef.current?.open) exitDialogRef.current.close();
    if (clearDraft && liveSession && currentUser) {
      try {
        sessionStorage.removeItem(`cg_smt_draft_${liveSession.testId}_${currentUser.uid}`);
      } catch {}
    }
    setLiveSession(null);
    setShowPaletteModal(false);
    setError('');
  }, [liveSession, currentUser]);

  const submitLiveTest = useCallback(async (_isAuto = false) => {
    if (!liveSession || !currentUser || submitLockRef.current) return;

    submitLockRef.current = true;
    autoSubmittedRef.current = true;
    if (confirmDialogRef.current?.open) confirmDialogRef.current.close();

    setSubmitting(true);
    setError('');
    try {
      const token = await currentUser.getIdToken();
      const targetTestId = liveSession.testId;
      const res = await fetch(getApiUrl(`/api/sunday-tests/${targetTestId}/submit`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          answers,
          timeTakenSeconds: Math.max(1, elapsedSec)
        })
      });
      const data = await res.json().catch(() => ({}));
      const isAlreadySubmitted = Boolean(data.alreadySubmitted) || /already submitted|pehle hi submit/i.test(data.error || '');

      if ((!res.ok || !data.success) && !isAlreadySubmitted) {
        throw new Error(data.error || 'Submission failed.');
      }

      try {
        sessionStorage.removeItem(`cg_smt_draft_${targetTestId}_${currentUser.uid}`);
      } catch {}

      if (data.submission) {
        setTests(prev =>
          prev.map(t =>
            t.id === targetTestId
              ? {
                  ...t,
                  hasSubmitted: true,
                  mySubmission: data.submission
                }
              : t
          )
        );
      }

      setSubmitNotice(
        isAlreadySubmitted
          ? 'Aapka Sunday Maha Test pehle hi submit ho chuka hai.'
          : 'Aapka Sunday Maha Test safaltapurvak submit ho gaya!'
      );
      setLiveSession(null);
      setShowPaletteModal(false);
      await loadTests(true, true);
    } catch (err: any) {
      setError(err.message || 'Failed to submit test.');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  }, [liveSession, currentUser, answers, elapsedSec, loadTests]);

  const submitLiveTestRef = useRef(submitLiveTest);
  useEffect(() => {
    submitLiveTestRef.current = submitLiveTest;
  }, [submitLiveTest]);

  // Live CBT countdown timer (wall-clock based so background tabs stay accurate and interval doesn't reset every second)
  useEffect(() => {
    if (!liveSession) return;
    const syncClock = () => {
      const now = Date.now();
      const rem = Math.max(0, Math.ceil((liveSession.deadlineMs - now) / 1000));
      const elp = Math.max(0, Math.floor((now - liveSession.startedAtMs) / 1000));
      setRemainingSec(rem);
      setElapsedSec(elp);
      if (rem <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        submitLiveTestRef.current(true);
      }
    };
    syncClock();
    const timer = window.setInterval(syncClock, 1000);
    return () => window.clearInterval(timer);
  }, [liveSession]);

  // Persist draft answers in sessionStorage during live test
  const handleSelectLiveOption = (optIdx: number) => {
    if (!liveSession || !currentUser) return;
    setAnswers(prev => {
      const next = [...prev];
      next[currentIdx] = next[currentIdx] === optIdx ? null : optIdx;
      try {
        sessionStorage.setItem(`cg_smt_draft_${liveSession.testId}_${currentUser.uid}`, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  // ── Render Live CBT Runner if active ──
  if (liveSession) {
    const activeQ = liveSession.questions[currentIdx];
    const attemptedCount = answers.filter(a => a !== null).length;

    return (
      <div className="min-h-screen bg-bg-s0 text-text flex flex-col w-full max-w-4xl mx-auto p-3 sm:p-5 gap-4 font-sans">
        {/* Live Header */}
        <div className="bg-bg-s2 border border-saffron/40 rounded-xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 sticky top-2 z-20 shadow-lg">
          <div className="flex flex-col min-w-0">
            <span className="text-[10px] font-black uppercase text-greenL tracking-wider flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-greenL animate-ping" />
              Sunday Maha Test Live
            </span>
            <h2 className="text-xs sm:text-sm font-black text-text truncate">{liveSession.title}</h2>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => exitDialogRef.current?.showModal()}
              className="px-2.5 py-1.5 bg-bg-s3 hover:bg-bg-s3/80 border border-border rounded-lg text-xs font-bold text-text-muted hover:text-text cursor-pointer flex items-center gap-1"
              title="Exit live test screen"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Exit</span>
            </button>

            <div className={`px-3 py-1.5 rounded-lg border font-mono text-xs sm:text-sm font-black flex items-center gap-1.5 ${
              remainingSec <= 120
                ? 'bg-red-500/15 border-red-500/40 text-redL animate-pulse'
                : 'bg-bg-s3 border-border text-saffron'
            }`}>
              <Clock className="w-4 h-4" />
              <span>{formatDurationMMSS(remainingSec)}</span>
            </div>

            <button
              type="button"
              onClick={() => setShowPaletteModal(v => !v)}
              className="px-3 py-1.5 bg-bg-s3 border border-border rounded-lg text-xs font-bold text-text cursor-pointer"
            >
              {attemptedCount}/{liveSession.questions.length} Qs
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => confirmDialogRef.current?.showModal()}
              className="px-3.5 py-1.5 bg-greenL hover:bg-green-600 text-bg-s1 text-xs font-black uppercase rounded-lg cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
              <span>Submit</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3.5 bg-red-500/10 border border-red-500/30 text-redL rounded-xl text-xs font-bold flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => submitLiveTest(false)}
                className="px-3 py-1.5 rounded-lg bg-greenL text-bg-s1 text-[11px] font-black uppercase cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : 'Retry Submit'}
              </button>
              <button
                type="button"
                onClick={() => {
                  exitLiveTestRunner(false);
                  loadTests(true, true);
                }}
                className="px-3 py-1.5 rounded-lg bg-bg-s3 border border-border text-text text-[11px] font-bold cursor-pointer"
              >
                Exit Test Screen
              </button>
            </div>
          </div>
        )}

        {/* Question Palette Collapsible */}
        {showPaletteModal && (
          <div className="bg-bg-s2 border border-border rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between text-xs font-black uppercase text-text-muted">
              <span>Question Palette</span>
              <button type="button" onClick={() => setShowPaletteModal(false)} className="cursor-pointer">✕</button>
            </div>
            <div className="grid grid-cols-6 sm:grid-cols-10 gap-2">
              {liveSession.questions.map((_, i) => {
                const isCurr = i === currentIdx;
                const isAns = answers[i] !== null;
                const isRev = markedForReview[i];
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setCurrentIdx(i);
                      setShowPaletteModal(false);
                    }}
                    className={`h-9 rounded-lg text-xs font-black border cursor-pointer transition-all ${
                      isCurr
                        ? 'ring-2 ring-saffron border-saffron bg-saffron text-bg-s1'
                        : isRev
                          ? 'bg-purple-500/20 border-purple-500/40 text-purple-300'
                          : isAns
                            ? 'bg-greenL/20 border-greenL/40 text-greenL'
                            : 'bg-bg-s3 border-border text-text-muted'
                    }`}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Question Card + Options */}
        {activeQ && (() => {
          const isActiveBookmarked = bookmarkedQuestions.some(
            (bq) => bq.question === activeQ.question || (activeQ.id && bq.id === activeQ.id)
          );
          return (
            <div className="flex flex-col gap-4 flex-1">
              <div className="flex items-center justify-between text-xs font-bold text-text-muted px-1">
                <span>Question {currentIdx + 1} of {liveSession.questions.length}</span>
                <span>+{liveSession.positiveMarks} / -{liveSession.negativeMarks}</span>
              </div>

              <MCQCard
                question={activeQ}
                index={currentIdx}
                isBookmarked={isActiveBookmarked}
                onToggleBookmark={() => {
                  if (!currentUser) {
                    onOpenAuth();
                    return;
                  }
                  onToggleBookmark?.({
                    ...activeQ,
                    subject: activeQ.subject || liveSession.title || 'Sunday Maha Test'
                  });
                }}
                onReport={() => {
                  if (!currentUser) {
                    onOpenAuth();
                    return;
                  }
                  onReportQuestion?.({
                    ...activeQ,
                    subject: activeQ.subject || liveSession.title || 'Sunday Maha Test',
                    sourcePattern: liveSession.title
                  });
                }}
              />

              <OptionList
                options={activeQ.options}
                correctIndex={-1}
                selectedIndex={answers[currentIdx]}
                answered={false}
                showFeedback={false}
                onSelectOption={handleSelectLiveOption}
              />
            </div>
          );
        })()}

        {/* Bottom Nav Controls */}
        <div className="bg-bg-s2 border border-border rounded-xl p-3 flex items-center justify-between gap-2 sticky bottom-2 z-20 shadow-lg">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setMarkedForReview(prev => {
                  const next = [...prev];
                  next[currentIdx] = !next[currentIdx];
                  return next;
                });
              }}
              className={`px-3 py-2 rounded-lg border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                markedForReview[currentIdx]
                  ? 'bg-purple-500/15 border-purple-500/40 text-purple-300'
                  : 'bg-bg-s3 border-border text-text-muted'
              }`}
            >
              <BookmarkCheck className="w-3.5 h-3.5" />
              <span>{markedForReview[currentIdx] ? 'Marked' : 'Review'}</span>
            </button>

            {answers[currentIdx] !== null && (
              <button
                type="button"
                onClick={() => handleSelectLiveOption(answers[currentIdx]!)}
                className="px-3 py-2 rounded-lg border border-border bg-bg-s3 text-xs font-bold text-text-muted hover:text-text cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx(prev => Math.max(0, prev - 1))}
              className="px-3 py-2 rounded-lg bg-bg-s3 border border-border text-xs font-bold disabled:opacity-40 cursor-pointer flex items-center gap-1"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Prev</span>
            </button>

            {currentIdx < liveSession.questions.length - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIdx(prev => Math.min(liveSession.questions.length - 1, prev + 1))}
                className="px-4 py-2 rounded-lg bg-saffron hover:bg-orange-500 text-bg-s1 text-xs font-black uppercase cursor-pointer flex items-center gap-1"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => confirmDialogRef.current?.showModal()}
                className="px-4 py-2 rounded-lg bg-greenL hover:bg-green-600 text-bg-s1 text-xs font-black uppercase cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
                <span>Submit Test</span>
              </button>
            )}
          </div>
        </div>

        {/* Native Modal Confirm Submit Dialog */}
        <dialog
          ref={confirmDialogRef}
          aria-labelledby="smt-submit-dialog-title"
          onClose={(e) => {
            e.currentTarget.returnValue = '';
          }}
          className="m-auto w-[min(92vw,420px)] rounded-2xl bg-bg-s2 border border-border p-5 text-text shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
        >
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <h1 id="smt-submit-dialog-title" className="text-base font-black text-text flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-greenL shrink-0" />
                <span>Sunday Maha Test Submit Karein?</span>
              </h1>
              <p className="text-xs text-text-muted leading-relaxed">
                Ek baar submit karne ke baad aap dubara attempt nahi kar payenge.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-center">
              <div className="p-2.5 rounded-xl bg-bg-s3 border border-border/70">
                <span className="text-[10px] font-bold uppercase text-text-muted block">Answered</span>
                <span className="text-sm font-black text-greenL">
                  {attemptedCount} / {liveSession.questions.length}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-bg-s3 border border-border/70">
                <span className="text-[10px] font-bold uppercase text-text-muted block">Unanswered</span>
                <span className="text-sm font-black text-saffron">
                  {liveSession.questions.length - attemptedCount}
                </span>
              </div>
            </div>

            <form method="dialog" className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="submit"
                value="cancel"
                autoFocus
                className="px-4 py-2 rounded-xl bg-bg-s3 border border-border text-xs font-bold text-text hover:bg-bg-s3/80 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => submitLiveTest(false)}
                className="px-4 py-2 rounded-xl bg-greenL hover:bg-green-600 text-bg-s1 text-xs font-black uppercase cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
                <span>Yes, Submit Now</span>
              </button>
            </form>
          </div>
        </dialog>

        {/* Native Modal Confirm Exit Dialog */}
        <dialog
          ref={exitDialogRef}
          aria-labelledby="smt-exit-dialog-title"
          onClose={(e) => {
            e.currentTarget.returnValue = '';
          }}
          className="m-auto w-[min(92vw,400px)] rounded-2xl bg-bg-s2 border border-border p-5 text-text shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
        >
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <h1 id="smt-exit-dialog-title" className="text-base font-black text-text">
                Test Screen se Bahar Niklein?
              </h1>
              <p className="text-xs text-text-muted leading-relaxed">
                Aapke abhi tak ke select kiye gaye answers saved rahenge. Jab tak test window live hai, aap dubara start karke resume kar sakte hain.
              </p>
            </div>
            <form method="dialog" className="flex items-center justify-end gap-2.5">
              <button
                type="submit"
                value="cancel"
                autoFocus
                className="px-4 py-2 rounded-xl bg-bg-s3 border border-border text-xs font-bold text-text cursor-pointer"
              >
                Stay in Test
              </button>
              <button
                type="button"
                onClick={() => {
                  exitLiveTestRunner(false);
                  loadTests(true, true);
                }}
                className="px-4 py-2 rounded-xl bg-saffron hover:bg-orange-500 text-bg-s1 text-xs font-black uppercase cursor-pointer"
              >
                Exit Screen
              </button>
            </form>
          </div>
        </dialog>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 w-full max-w-lg md:max-w-5xl mx-auto pb-12 font-sans">
      {/* 1. Hero Prize Pool Banner */}
      <div className="p-5 sm:p-7 bg-gradient-to-br from-[#121829] via-[#1B1726] to-[#2B190E] border border-amber-400/35 rounded-3xl shadow-2xl relative overflow-hidden text-white">
        {/* Decorative ambient glow & top shimmer accent */}
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-400 via-orange-400 to-yellow-300 opacity-90" />
        <div className="absolute -top-16 -right-16 w-56 h-56 bg-amber-500/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-16 -left-12 w-48 h-48 bg-orange-500/15 rounded-full blur-3xl pointer-events-none" />

        {/* Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 relative z-10">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 p-[1.5px] shadow-lg shadow-amber-500/25 shrink-0">
              <div className="w-full h-full rounded-[14px] bg-[#1A1625] flex items-center justify-center">
                <Trophy className="w-6 h-6 sm:w-7 sm:h-7 text-amber-300" />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-full bg-amber-400/15 border border-amber-300/30 text-[10px] font-black uppercase tracking-widest text-amber-300">
                <Crown className="w-3.5 h-3.5 text-amber-300" />
                <span>Weekly All-CG Scholarship Challenge</span>
              </span>
              <h2 className="text-xl sm:text-3xl font-black text-white tracking-tight flex items-center gap-2">
                <span>Sunday Maha Test</span>
                <Sparkles className="w-5 h-5 text-amber-300 shrink-0" />
              </h2>
              <p className="text-xs sm:text-[13px] text-slate-300 max-w-xl leading-relaxed">
                Har Sunday live test me participate karein! Pehle Enroll karein, scheduled time par live test dein, aur Top 10 me aakar cash prize jeetein.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start shrink-0">
            {onGoBack && (
              <button
                type="button"
                onClick={onGoBack}
                className="px-3.5 py-2 bg-white/10 hover:bg-white/20 border border-white/15 backdrop-blur-sm rounded-xl text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5 text-amber-300" />
                <span>Home</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => loadTests(false)}
              disabled={refreshing}
              className="px-3.5 py-2 bg-white/10 hover:bg-white/20 border border-white/15 backdrop-blur-sm rounded-xl text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-amber-300 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Podium Prize Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 relative z-10">
          <div className="relative p-3.5 rounded-2xl bg-gradient-to-b from-amber-400/25 via-amber-500/15 to-amber-900/20 border border-amber-300/60 shadow-lg shadow-amber-500/10 flex flex-col items-center text-center">
            <span className="px-2 py-0.5 rounded-full bg-amber-400 text-[#1A1205] text-[9px] font-black uppercase tracking-wider mb-1.5">
              Champion
            </span>
            <span className="text-2xl leading-none drop-shadow">🥇</span>
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-200 mt-1.5">1st Rank</span>
            <span className="text-xl sm:text-2xl font-black text-white mt-0.5 tracking-tight">₹101/-</span>
          </div>

          <div className="relative p-3.5 rounded-2xl bg-gradient-to-b from-slate-200/20 via-slate-300/10 to-slate-800/20 border border-slate-200/45 shadow-md flex flex-col items-center text-center">
            <span className="px-2 py-0.5 rounded-full bg-slate-200/25 text-slate-100 text-[9px] font-black uppercase tracking-wider mb-1.5">
              Runner-Up
            </span>
            <span className="text-2xl leading-none drop-shadow">🥈</span>
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-200 mt-1.5">2nd Rank</span>
            <span className="text-xl sm:text-2xl font-black text-white mt-0.5 tracking-tight">₹51/-</span>
          </div>

          <div className="relative p-3.5 rounded-2xl bg-gradient-to-b from-orange-400/25 via-orange-500/15 to-orange-950/20 border border-orange-300/50 shadow-md flex flex-col items-center text-center">
            <span className="px-2 py-0.5 rounded-full bg-orange-400/25 text-orange-100 text-[9px] font-black uppercase tracking-wider mb-1.5">
              3rd Place
            </span>
            <span className="text-2xl leading-none drop-shadow">🥉</span>
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-orange-200 mt-1.5">3rd Rank</span>
            <span className="text-xl sm:text-2xl font-black text-white mt-0.5 tracking-tight">₹21/-</span>
          </div>

          <div className="relative p-3.5 rounded-2xl bg-white/[0.07] border border-white/20 shadow-md flex flex-col items-center text-center">
            <span className="px-2 py-0.5 rounded-full bg-amber-300/20 text-amber-200 text-[9px] font-black uppercase tracking-wider mb-1.5">
              Top 10
            </span>
            <span className="text-2xl leading-none drop-shadow">🏅</span>
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-200 mt-1.5">4th – 10th Rank</span>
            <span className="text-xl sm:text-2xl font-black text-white mt-0.5 tracking-tight">₹11/- each</span>
          </div>
        </div>

        {/* 3-Step Micro-Guide Strip */}
        <div className="mt-4 pt-3.5 border-t border-white/10 flex flex-wrap items-center justify-center sm:justify-between gap-2.5 text-[11px] font-bold text-slate-200 relative z-10">
          <div className="flex items-center gap-1.5">
            <span className="w-5 h-5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 flex items-center justify-center text-[10px] font-black">1</span>
            <span>Enroll Free</span>
          </div>
          <span className="text-white/25 hidden sm:inline">•</span>
          <div className="flex items-center gap-1.5">
            <span className="w-5 h-5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 flex items-center justify-center text-[10px] font-black">2</span>
            <span>Attempt Live</span>
          </div>
          <span className="text-white/25 hidden sm:inline">•</span>
          <div className="flex items-center gap-1.5">
            <span className="w-5 h-5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 flex items-center justify-center text-[10px] font-black">3</span>
            <span>Win Top 10 Prize</span>
          </div>
        </div>
      </div>

      {submitNotice && (
        <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-xs text-emerald-400 font-bold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{submitNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setSubmitNotice('')}
            className="text-xs font-black px-2 py-0.5 rounded hover:bg-emerald-500/20 cursor-pointer"
            aria-label="Dismiss notice"
          >
            ✕
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 bg-red-500/10 border border-red-500/25 rounded-xl text-xs text-redL font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="p-16 bg-bg-s2 border border-border rounded-2xl flex flex-col items-center justify-center gap-3 text-text-muted">
          <Loader2 className="w-7 h-7 animate-spin text-saffron" />
          <span className="text-xs font-bold uppercase tracking-wider">Loading Sunday Maha Test...</span>
        </div>
      ) : tests.length === 0 ? (
        <div className="p-12 bg-bg-s2 border border-border rounded-2xl text-center flex flex-col items-center gap-2.5">
          <Trophy className="w-10 h-10 text-saffron/60" />
          <h3 className="text-sm font-black text-text">Agla Sunday Maha Test Jald Announce Hoga!</h3>
        </div>
      ) : (
        <>
          {/* Test Switcher if multiple tests exist */}
          {tests.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {tests.map(t => {
                const st = nowMs < t.startTimeMs ? 'upcoming' : nowMs < t.endTimeMs ? 'live' : 'ended';
                const isSel = selectedTest?.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTestId(t.id)}
                    className={`px-3.5 py-2 rounded-xl border text-xs font-black shrink-0 cursor-pointer transition-all flex items-center gap-2 ${
                      isSel
                        ? 'bg-saffron text-bg-s1 border-saffron shadow'
                        : 'bg-bg-s2 border-border text-text-muted hover:text-text'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${
                      st === 'live' ? 'bg-greenL animate-ping' : st === 'upcoming' ? 'bg-amber-400' : 'bg-blue-400'
                    }`} />
                    <span>{t.title}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Selected Sunday Maha Test Details & Action Card */}
          {selectedTest && (
            <motion.div
              key={selectedTest.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="p-5 sm:p-6 bg-bg-s2 border border-border rounded-2xl shadow-lg flex flex-col gap-5"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    {computedStatus === 'live' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-greenL/15 border border-greenL/40 text-greenL text-[10px] font-black uppercase">
                        <span className="w-2 h-2 rounded-full bg-greenL animate-ping" />
                        LIVE NOW
                      </span>
                    ) : computedStatus === 'upcoming' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-saffron/15 border border-saffron/40 text-saffron text-[10px] font-black uppercase">
                        <Calendar className="w-3 h-3" />
                        UPCOMING
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-500/15 border border-blue-500/40 text-blue-400 text-[10px] font-black uppercase">
                        <CheckCircle2 className="w-3 h-3" />
                        COMPLETED & RANKED
                      </span>
                    )}

                    {selectedTest.isEnrolled && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[10px] font-black uppercase">
                        <CheckCircle2 className="w-3 h-3" />
                        Enrolled
                      </span>
                    )}
                  </div>

                  <h3 className="text-lg sm:text-xl font-black text-text">{selectedTest.title}</h3>
                  {selectedTest.description && (
                    <p className="text-xs text-text-muted leading-relaxed">{selectedTest.description}</p>
                  )}
                </div>

                {/* Live Countdown Box */}
                {computedStatus !== 'ended' && (
                  <div className="px-4 py-3 bg-bg-s3 border border-saffron/30 rounded-xl flex flex-col items-start sm:items-end shrink-0">
                    <span className="text-[9px] font-black uppercase tracking-wider text-text-muted">
                      {computedStatus === 'upcoming' ? 'Test Starts In' : 'Test Ends In'}
                    </span>
                    <span className={`text-base sm:text-lg font-black font-mono mt-0.5 ${
                      computedStatus === 'live' ? 'text-greenL' : 'text-saffron'
                    }`}>
                      {formatCountdown(
                        computedStatus === 'upcoming'
                          ? selectedTest.startTimeMs - nowMs
                          : selectedTest.endTimeMs - nowMs
                      )}
                    </span>
                  </div>
                )}
              </div>

              {/* Meta Info Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 bg-bg-s3/70 border border-border/70 rounded-xl flex flex-col gap-0.5">
                  <span className="text-[9px] font-black uppercase text-text-muted">Start Time (IST)</span>
                  <span className="text-[11px] font-bold text-text">{formatDateTimeIST(selectedTest.startTimeMs)}</span>
                </div>
                <div className="p-3 bg-bg-s3/70 border border-border/70 rounded-xl flex flex-col gap-0.5">
                  <span className="text-[9px] font-black uppercase text-text-muted">Questions & Time</span>
                  <span className="text-xs font-black text-text">
                    {selectedTest.totalQuestions} Qs • {selectedTest.durationMinutes} Mins
                  </span>
                </div>
                <div className="p-3 bg-bg-s3/70 border border-border/70 rounded-xl flex flex-col gap-0.5">
                  <span className="text-[9px] font-black uppercase text-text-muted">Marking Scheme</span>
                  <span className="text-xs font-black text-saffron">
                    +{selectedTest.positiveMarks} / -{selectedTest.negativeMarks}
                  </span>
                </div>
                <div className="p-3 bg-bg-s3/70 border border-border/70 rounded-xl flex flex-col gap-0.5">
                  <span className="text-[9px] font-black uppercase text-text-muted">Enrolled Aspirants</span>
                  <span className="text-xs font-black text-text flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-saffron" />
                    {selectedTest.enrolledCount} Enrolled
                  </span>
                </div>
              </div>

              {/* User Action / Submission Status */}
              {!currentUser ? (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="w-full py-3.5 bg-saffron hover:bg-orange-500 text-bg-s1 text-xs font-black uppercase tracking-wider rounded-xl shadow cursor-pointer flex items-center justify-center gap-2"
                >
                  <Lock className="w-4 h-4" />
                  <span>Log In to Enroll in Sunday Maha Test</span>
                </button>
              ) : selectedTest.hasSubmitted && selectedTest.mySubmission ? (
                <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex flex-col gap-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-xs font-black uppercase text-emerald-400 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      Aapka Sunday Maha Test Submit Ho Chuka Hai!
                    </span>
                    {computedStatus === 'live' && (
                      <span className="text-[11px] font-bold text-saffron">
                        Top 10 Ranking test khatam hone ke baad ({formatDateTimeIST(selectedTest.endTimeMs)}) yahin show hogi.
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
                    <div className="p-2.5 bg-bg-s2 rounded-lg border border-border/60">
                      <span className="text-[9px] font-bold uppercase text-text-muted block">Score</span>
                      <span className="text-sm font-black text-saffron">
                        {selectedTest.mySubmission.score} / {selectedTest.mySubmission.maxScore}
                      </span>
                    </div>
                    <div className="p-2.5 bg-bg-s2 rounded-lg border border-border/60">
                      <span className="text-[9px] font-bold uppercase text-text-muted block">Correct</span>
                      <span className="text-sm font-black text-greenL">{selectedTest.mySubmission.correct}</span>
                    </div>
                    <div className="p-2.5 bg-bg-s2 rounded-lg border border-border/60">
                      <span className="text-[9px] font-bold uppercase text-text-muted block">Wrong</span>
                      <span className="text-sm font-black text-redL">{selectedTest.mySubmission.wrong}</span>
                    </div>
                    <div className="p-2.5 bg-bg-s2 rounded-lg border border-border/60">
                      <span className="text-[9px] font-bold uppercase text-text-muted block">Accuracy</span>
                      <span className="text-sm font-black text-text">{selectedTest.mySubmission.accuracy}%</span>
                    </div>
                    <div className="p-2.5 bg-bg-s2 rounded-lg border border-border/60">
                      <span className="text-[9px] font-bold uppercase text-text-muted block">Time</span>
                      <span className="text-sm font-black text-text">{formatDurationMMSS(selectedTest.mySubmission.timeTakenSeconds)}</span>
                    </div>
                  </div>
                  {onGoBack && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={onGoBack}
                        className="px-4 py-2 rounded-xl bg-bg-s2 hover:bg-bg-s3 border border-border text-xs font-black text-text flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <ChevronLeft className="w-3.5 h-3.5 text-saffron" />
                        <span>Back to Home</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : computedStatus === 'upcoming' ? (
                selectedTest.isEnrolled ? (
                  <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2.5">
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                      <div className="flex flex-col">
                        <span className="text-xs font-black text-emerald-400">You are Enrolled!</span>
                        <span className="text-[11px] text-text-muted">
                          {formatDateTimeIST(selectedTest.startTimeMs)} ko test live hote hi yahin Start button active ho jayega.
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={enrollingId === selectedTest.id}
                    onClick={() => handleEnroll(selectedTest.id)}
                    className="w-full py-3.5 bg-saffron hover:bg-orange-500 disabled:opacity-50 text-bg-s1 text-xs font-black uppercase tracking-wider rounded-xl shadow-lg cursor-pointer flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
                  >
                    {enrollingId === selectedTest.id ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Enrolling...</span>
                      </>
                    ) : (
                      <>
                        <Award className="w-4 h-4" />
                        <span>Enroll Now for Sunday Maha Test</span>
                      </>
                    )}
                  </button>
                )
              ) : computedStatus === 'live' ? (
                selectedTest.isEnrolled ? (
                  <button
                    type="button"
                    disabled={startingId === selectedTest.id}
                    onClick={() => handleStartLiveTest(selectedTest)}
                    className="w-full py-3.5 bg-gradient-to-r from-greenL to-emerald-500 hover:brightness-110 disabled:opacity-50 text-bg-s1 text-xs sm:text-sm font-black uppercase tracking-wider rounded-xl shadow-lg cursor-pointer flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
                  >
                    {startingId === selectedTest.id ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Loading Live Questions...</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-bg-s1" />
                        <span>Start Live Sunday Maha Test Now</span>
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={enrollingId === selectedTest.id}
                    onClick={() => handleEnroll(selectedTest.id)}
                    className="w-full py-3.5 bg-saffron hover:bg-orange-500 disabled:opacity-50 text-bg-s1 text-xs font-black uppercase tracking-wider rounded-xl shadow-lg cursor-pointer flex items-center justify-center gap-2"
                  >
                    {enrollingId === selectedTest.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Award className="w-4 h-4" />}
                    <span>Enroll Now &amp; Join Live Test</span>
                  </button>
                )
              ) : (
                <div className="p-3.5 bg-bg-s3 border border-border rounded-xl text-xs text-text-muted font-semibold text-center">
                  Ye Sunday Maha Test samapt ho chuka hai. Niche Top 10 Rankers aur Prizes dekhein!
                </div>
              )}

              {/* Top 10 Ranking & Prizes Section (Visible on same page once test ends) */}
              {computedStatus === 'ended' && (
                <div className="border-t border-border/70 pt-5 flex flex-col gap-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <h4 id="smt-rankers-heading" className="text-sm font-black uppercase tracking-wider text-text flex items-center gap-2">
                      <Trophy className="w-4.5 h-4.5 text-saffron" />
                      <span>Top 10 Rankers &amp; Cash Prizes</span>
                    </h4>
                    <span className="text-[11px] font-bold text-text-muted">
                      Total Participants: {selectedTest.submittedCount || selectedTest.top10?.length || 0}
                    </span>
                  </div>

                  {/* Current User's Final Rank Card */}
                  {selectedTest.myRank && (
                    <div className="p-4 bg-gradient-to-r from-saffron/15 to-amber-500/10 border border-saffron/40 rounded-xl flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-saffron text-bg-s1 font-black flex items-center justify-center text-sm">
                          #{selectedTest.myRank.rank}
                        </div>
                        <div className="flex flex-col">
                          <span className="text-xs font-black text-text">
                            Your Rank: #{selectedTest.myRank.rank} out of {selectedTest.myRank.totalParticipants}
                          </span>
                          <span className="text-[11px] text-text-muted">
                            {selectedTest.myRank.prizeAmount > 0
                              ? `Badhai ho! Aapne Top 10 me sthan banaya aur ₹${selectedTest.myRank.prizeAmount}/- prize jeeta hai!`
                              : 'Agle Sunday Maha Test me Top 10 ke liye aur behtar taiyari karein!'}
                          </span>
                        </div>
                      </div>
                      {selectedTest.myRank.prizeAmount > 0 && (
                        <span className="px-3.5 py-1.5 rounded-lg bg-greenL text-bg-s1 font-black text-xs uppercase">
                          Prize: ₹{selectedTest.myRank.prizeAmount}/-
                        </span>
                      )}
                    </div>
                  )}

                  {!selectedTest.top10 || selectedTest.top10.length === 0 ? (
                    <div className="p-8 bg-bg-s3/50 border border-dashed border-border rounded-xl text-center text-xs text-text-muted">
                      Is Sunday Maha Test me koi submissions record nahi hue.
                    </div>
                  ) : (
                    <div
                      tabIndex={0}
                      role="region"
                      aria-labelledby="smt-rankers-heading"
                      className="overflow-x-auto border border-border rounded-xl"
                    >
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-bg-s3 text-[10px] font-black uppercase text-text-muted tracking-wider">
                          <tr>
                            <th className="py-3 px-3.5 border-b border-border">Rank</th>
                            <th className="py-3 px-3.5 border-b border-border">Participant</th>
                            <th className="py-3 px-3.5 border-b border-border text-right">Score</th>
                            <th className="py-3 px-3.5 border-b border-border text-right">Accuracy</th>
                            <th className="py-3 px-3.5 border-b border-border text-right">Time</th>
                            <th className="py-3 px-3.5 border-b border-border text-right">Prize</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/50">
                          {selectedTest.top10.map((r) => {
                            const medal = r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : `#${r.rank}`;
                            return (
                              <tr
                                key={`${r.rank}_${r.displayName}`}
                                className={`${r.isMe ? 'bg-saffron/10' : 'hover:bg-bg-s3/40'} transition-colors`}
                              >
                                <td className="py-3 px-3.5 font-black text-text whitespace-nowrap">
                                  <span className={r.rank <= 3 ? 'text-base' : 'text-xs text-saffron'}>{medal}</span>
                                </td>
                                <td className="py-3 px-3.5 font-bold text-text">
                                  {r.displayName}
                                  {r.isMe && (
                                    <span className="ml-2 px-1.5 py-0.5 rounded bg-saffron text-bg-s1 text-[9px] font-black uppercase">
                                      You
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 px-3.5 text-right font-black text-saffron whitespace-nowrap">
                                  {r.score} / {r.maxScore}
                                </td>
                                <td className="py-3 px-3.5 text-right font-bold text-text-muted whitespace-nowrap">
                                  {r.accuracy}%
                                </td>
                                <td className="py-3 px-3.5 text-right font-mono text-text-muted whitespace-nowrap">
                                  {formatDurationMMSS(r.timeTakenSeconds)}
                                </td>
                                <td className="py-3 px-3.5 text-right whitespace-nowrap">
                                  <span className="inline-block px-2.5 py-0.5 rounded-full bg-greenL/15 border border-greenL/35 text-greenL font-black text-[11px]">
                                    ₹{r.prizeAmount}/-
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </>
      )}
    </div>
  );
};
