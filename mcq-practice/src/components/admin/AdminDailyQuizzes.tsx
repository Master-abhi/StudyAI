import React, { useState, useEffect, useCallback } from 'react';
import {
  Calendar,
  Plus,
  Trash2,
  Eye,
  Pencil,
  Upload,
  Loader2,
  CheckCircle,
  AlertCircle,
  RefreshCw,
  FileJson,
  ListPlus
} from 'lucide-react';
import type { Exam } from '../syllabus/syllabusData';
import { getApiUrl } from '../../utils/api';

interface DailyQuizMeta {
  id: string;
  title: string;
  quizDate: string;
  examId: string;
  examIds: string[];
  examName: string;
  examNames: string[];
  subject: string;
  mode: string;
  language: 'hindi' | 'english';
  totalQuestions: number;
  pattern?: {
    durationMinutes?: number;
  };
  createdAt: string;
  updatedAt?: string;
}

interface DraftQuestion {
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  subject: string;
}

interface AdminDailyQuizzesProps {
  currentUser: any;
  exams: Exam[];
  onPreviewTest: (testId: string) => void;
  onEditTest: (testId: string) => void;
  onTestsChanged: () => void;
}

function getTodayIstDate(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function formatDateLabel(dateStr: string): string {
  if (!dateStr) return '';
  try {
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return dateStr;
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
}

export const AdminDailyQuizzes: React.FC<AdminDailyQuizzesProps> = ({
  currentUser,
  exams,
  onPreviewTest,
  onEditTest,
  onTestsChanged
}) => {
  const [quizDate, setQuizDate] = useState<string>(getTodayIstDate());
  const [title, setTitle] = useState<string>('');
  const [language, setLanguage] = useState<'hindi' | 'english'>('hindi');
  const [durationMinutes, setDurationMinutes] = useState<number>(10);
  const [appendToDate, setAppendToDate] = useState<boolean>(true);
  const [allExamsTarget, setAllExamsTarget] = useState<boolean>(true);
  const [selectedExamIds, setSelectedExamIds] = useState<string[]>(exams[0]?.id ? [exams[0].id] : []);

  const [inputMode, setInputMode] = useState<'manual' | 'json'>('manual');

  // Manual builder states
  const [qText, setQText] = useState<string>('');
  const [optA, setOptA] = useState<string>('');
  const [optB, setOptB] = useState<string>('');
  const [optC, setOptC] = useState<string>('');
  const [optD, setOptD] = useState<string>('');
  const [correctIdx, setCorrectIdx] = useState<number>(0);
  const [qSubject, setQSubject] = useState<string>('Daily Quizes');
  const [qExplanation, setQExplanation] = useState<string>('');
  const [draftQuestions, setDraftQuestions] = useState<DraftQuestion[]>([]);

  // JSON upload states
  const [jsonText, setJsonText] = useState<string>('');
  const [jsonError, setJsonError] = useState<string>('');
  const [parsedJsonQuestions, setParsedJsonQuestions] = useState<any[]>([]);

  // Submit & Registry states
  const [saving, setSaving] = useState<boolean>(false);
  const [loadingList, setLoadingList] = useState<boolean>(true);
  const [dailyQuizzes, setDailyQuizzes] = useState<DailyQuizMeta[]>([]);
  const [filterDate, setFilterDate] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchDailyQuizzes = useCallback(async () => {
    if (!currentUser) return;
    setLoadingList(true);
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(getApiUrl('/api/admin/daily-quizzes'), {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.quizzes)) {
        setDailyQuizzes(data.quizzes);
      }
    } catch (err) {
      console.error('[Fetch Daily Quizzes Error]:', err);
    } finally {
      setLoadingList(false);
    }
  }, [currentUser]);

  useEffect(() => {
    fetchDailyQuizzes();
  }, [fetchDailyQuizzes]);

  // Parse JSON whenever jsonText changes
  useEffect(() => {
    const trimmed = jsonText.trim();
    if (!trimmed) {
      setJsonError('');
      setParsedJsonQuestions([]);
      return;
    }
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed) ? parsed : parsed?.questions;
      if (!Array.isArray(arr) || arr.length === 0) {
        setJsonError('JSON me kam se kam 1 valid question array hona chahiye.');
        setParsedJsonQuestions([]);
        return;
      }
      for (let i = 0; i < arr.length; i++) {
        const q = arr[i];
        if (!q || typeof q.question !== 'string' || !q.question.trim()) {
          setJsonError(`Question #${i + 1}: "question" text missing hai.`);
          setParsedJsonQuestions([]);
          return;
        }
        if (!Array.isArray(q.options) || q.options.length < 2) {
          setJsonError(`Question #${i + 1}: kam se kam 2 options chahiye.`);
          setParsedJsonQuestions([]);
          return;
        }
      }
      setJsonError('');
      setParsedJsonQuestions(arr);
    } catch (e: any) {
      setJsonError(`Invalid JSON: ${e.message}`);
      setParsedJsonQuestions([]);
    }
  }, [jsonText]);

  const handleAddDraftQuestion = () => {
    setErrorMsg('');
    if (!qText.trim()) {
      setErrorMsg('Please enter question text.');
      return;
    }
    if (!optA.trim() || !optB.trim() || !optC.trim() || !optD.trim()) {
      setErrorMsg('Please fill all 4 options (A, B, C, D).');
      return;
    }
    setDraftQuestions(prev => [
      ...prev,
      {
        question: qText.trim(),
        options: [optA.trim(), optB.trim(), optC.trim(), optD.trim()],
        correctIndex: correctIdx,
        explanation: qExplanation.trim(),
        subject: qSubject.trim() || 'Daily Quizes'
      }
    ]);
    setQText('');
    setOptA('');
    setOptB('');
    setOptC('');
    setOptD('');
    setCorrectIdx(0);
    setQExplanation('');
  };

  const handleJsonFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = ev.target?.result;
      if (typeof content === 'string') {
        setJsonText(content);
      }
    };
    reader.readAsText(file);
  };

  const handleSaveDailyQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const questionsToSubmit = inputMode === 'manual' ? draftQuestions : parsedJsonQuestions;
    if (!questionsToSubmit || questionsToSubmit.length === 0) {
      setErrorMsg(
        inputMode === 'manual'
          ? 'Pehle kam se kam 1 question "Add to Draft" karein.'
          : 'Valid JSON questions paste ya upload karein.'
      );
      return;
    }

    if (!allExamsTarget && selectedExamIds.length === 0) {
      setErrorMsg('Kam se kam 1 target exam select karein ya "All Exams" choose karein.');
      return;
    }

    setSaving(true);
    try {
      const token = await currentUser.getIdToken();
      const targetExamIds = allExamsTarget ? ['all'] : selectedExamIds;
      const targetExamNames = allExamsTarget
        ? ['All Exams']
        : exams.filter(ex => selectedExamIds.includes(ex.id)).map(ex => ex.name);

      const res = await fetch(getApiUrl('/api/admin/daily-quizzes'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          quizDate,
          title: title.trim(),
          language,
          durationMinutes,
          examIds: targetExamIds,
          examNames: targetExamNames,
          questions: questionsToSubmit,
          appendToDate
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save Daily Quiz.');
      }

      setSuccessMsg(
        data.merged
          ? `${formatDateLabel(quizDate)} ke Daily Quiz me ${data.test.addedCount} naye questions add ho gaye (Total: ${data.test.totalQuestions} Qs)!`
          : `${formatDateLabel(quizDate)} ke liye Daily Quiz publish ho gaya (${data.test.totalQuestions} Qs)!`
      );
      setDraftQuestions([]);
      setJsonText('');
      setTitle('');
      await fetchDailyQuizzes();
      onTestsChanged();
    } catch (err: any) {
      setErrorMsg(err.message || 'Error saving Daily Quiz.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDailyQuiz = async (id: string) => {
    if (!window.confirm('Kya aap is Daily Quiz ko permanently delete karna chahte hain?')) return;
    setDeletingId(id);
    setErrorMsg('');
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(getApiUrl(`/api/admin/tests/${id}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error('Delete failed');
      setDailyQuizzes(prev => prev.filter(q => q.id !== id));
      setSuccessMsg('Daily Quiz deleted successfully.');
      onTestsChanged();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to delete Daily Quiz.');
    } finally {
      setDeletingId(null);
    }
  };

  const filteredQuizzes = dailyQuizzes.filter(q => {
    if (!filterDate) return true;
    return q.quizDate === filterDate;
  });

  const activeDraftCount = inputMode === 'manual' ? draftQuestions.length : parsedJsonQuestions.length;

  return (
    <div className="flex flex-col gap-6 font-sans">
      {/* Header Banner */}
      <div className="p-4 bg-gradient-to-r from-saffron/15 via-bg-s3 to-bg-s2 border border-saffron/35 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <span className="text-[10px] font-black uppercase text-saffron tracking-wider flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" />
            <span>Date-wise Daily Quizes Manager</span>
          </span>
          <h3 className="text-xs sm:text-sm font-black text-text">
            Tests Tab &rarr; Quizzes &rarr; Daily Quizes Folder ke liye Date-wise Questions Dalein
          </h3>
        </div>
        <span className="text-[10px] font-black uppercase bg-saffron/15 border border-saffron/30 text-saffron px-3 py-1 rounded-full self-start sm:self-auto">
          {dailyQuizzes.length} Daily {dailyQuizzes.length === 1 ? 'Quiz' : 'Quizzes'} Published
        </span>
      </div>

      {successMsg && (
        <div className="p-3.5 bg-greenL/10 border border-greenL/25 text-greenL rounded-xl flex items-center gap-2 text-xs">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1 font-semibold">{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg('')} className="cursor-pointer font-bold">✕</button>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 bg-red-500/10 border border-red-500/25 text-redL rounded-xl flex items-center gap-2 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1 font-semibold">{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')} className="cursor-pointer font-bold">✕</button>
        </div>
      )}

      {/* Creator Form */}
      <form onSubmit={handleSaveDailyQuiz} className="flex flex-col gap-4 bg-bg-s3/40 border border-border rounded-xl p-4 sm:p-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-black uppercase text-text-muted">Quiz Date (दिनांक)</label>
            <input
              type="date"
              value={quizDate}
              onChange={(e) => setQuizDate(e.target.value)}
              required
              className="w-full bg-bg-s2 border border-border focus:border-saffron rounded-lg px-3 py-2 text-xs text-text outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-black uppercase text-text-muted">Quiz Title (Optional)</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={`Daily Quiz - ${formatDateLabel(quizDate)}`}
              className="w-full bg-bg-s2 border border-border focus:border-saffron rounded-lg px-3 py-2 text-xs text-text outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-black uppercase text-text-muted">Language</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'hindi' | 'english')}
              className="w-full bg-bg-s2 border border-border focus:border-saffron rounded-lg px-3 py-2 text-xs text-text outline-none cursor-pointer"
            >
              <option value="hindi">Hindi (Devanagari)</option>
              <option value="english">English</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-black uppercase text-text-muted">Duration (Mins)</label>
            <input
              type="number"
              min={1}
              max={180}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Math.max(1, parseInt(e.target.value, 10) || 10))}
              className="w-full bg-bg-s2 border border-border focus:border-saffron rounded-lg px-3 py-2 text-xs text-text outline-none"
            />
          </div>
        </div>

        {/* Options Row: Merge by Date & Target Exams */}
        <div className="flex flex-col gap-2.5 p-3 bg-bg-s2 border border-border/80 rounded-lg">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs font-bold text-text cursor-pointer select-none">
              <input
                type="checkbox"
                checked={appendToDate}
                onChange={(e) => setAppendToDate(e.target.checked)}
                className="accent-saffron rounded"
              />
              <span>Same date par existing Daily Quiz me questions merge/add karein</span>
            </label>

            <label className="flex items-center gap-2 text-xs font-bold text-saffron cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allExamsTarget}
                onChange={(e) => setAllExamsTarget(e.target.checked)}
                className="accent-saffron rounded"
              />
              <span>Show for All Exams (Recommended)</span>
            </label>
          </div>

          {!allExamsTarget && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2 pt-2 border-t border-border/50">
              {exams.map(ex => (
                <label key={ex.id} className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedExamIds.includes(ex.id)}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedExamIds(prev => [...prev, ex.id]);
                      } else {
                        setSelectedExamIds(prev => prev.filter(id => id !== ex.id));
                      }
                    }}
                    className="accent-saffron rounded"
                  />
                  <span className="truncate">{ex.name}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        {/* Input Mode Switcher: Manual vs JSON */}
        <div className="flex items-center gap-2 bg-bg-s2 p-1 rounded-lg border border-border self-start">
          <button
            type="button"
            onClick={() => setInputMode('manual')}
            className={`px-3 py-1.5 rounded-md text-[11px] font-black uppercase flex items-center gap-1.5 cursor-pointer transition-all ${
              inputMode === 'manual' ? 'bg-saffron text-bg-s1 shadow-sm' : 'text-text-muted hover:text-text'
            }`}
          >
            <ListPlus className="w-3.5 h-3.5" />
            <span>Manual Question Form ({draftQuestions.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setInputMode('json')}
            className={`px-3 py-1.5 rounded-md text-[11px] font-black uppercase flex items-center gap-1.5 cursor-pointer transition-all ${
              inputMode === 'json' ? 'bg-saffron text-bg-s1 shadow-sm' : 'text-text-muted hover:text-text'
            }`}
          >
            <FileJson className="w-3.5 h-3.5" />
            <span>Paste / Upload JSON ({parsedJsonQuestions.length})</span>
          </button>
        </div>

        {inputMode === 'manual' ? (
          <div className="flex flex-col gap-3.5 p-4 bg-bg-s2 border border-border rounded-xl">
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] font-black uppercase text-text-muted">Question Text</label>
              <textarea
                rows={2}
                value={qText}
                onChange={(e) => setQText(e.target.value)}
                placeholder="Yahan question likhein..."
                className="w-full bg-bg-s3 border border-border focus:border-saffron rounded-lg p-2.5 text-xs text-text outline-none resize-y"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {[
                { label: 'Option A', val: optA, set: setOptA, idx: 0 },
                { label: 'Option B', val: optB, set: setOptB, idx: 1 },
                { label: 'Option C', val: optC, set: setOptC, idx: 2 },
                { label: 'Option D', val: optD, set: setOptD, idx: 3 }
              ].map((opt) => (
                <div key={opt.idx} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-black uppercase text-text-muted">{opt.label}</label>
                    <label className="flex items-center gap-1 text-[10px] font-bold text-greenL cursor-pointer">
                      <input
                        type="radio"
                        name="dqCorrectOpt"
                        checked={correctIdx === opt.idx}
                        onChange={() => setCorrectIdx(opt.idx)}
                        className="accent-greenL"
                      />
                      <span>Correct</span>
                    </label>
                  </div>
                  <input
                    type="text"
                    value={opt.val}
                    onChange={(e) => opt.set(e.target.value)}
                    placeholder={`Enter ${opt.label}`}
                    className={`w-full bg-bg-s3 border rounded-lg px-3 py-2 text-xs text-text outline-none ${
                      correctIdx === opt.idx ? 'border-greenL/60' : 'border-border focus:border-saffron'
                    }`}
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-black uppercase text-text-muted">Topic / Subject Tag (Optional)</label>
                <input
                  type="text"
                  value={qSubject}
                  onChange={(e) => setQSubject(e.target.value)}
                  placeholder="e.g. Current Affairs, CG GK"
                  className="w-full bg-bg-s3 border border-border focus:border-saffron rounded-lg px-3 py-2 text-xs text-text outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-black uppercase text-text-muted">Explanation (Optional)</label>
                <input
                  type="text"
                  value={qExplanation}
                  onChange={(e) => setQExplanation(e.target.value)}
                  placeholder="Short explanation..."
                  className="w-full bg-bg-s3 border border-border focus:border-saffron rounded-lg px-3 py-2 text-xs text-text outline-none"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleAddDraftQuestion}
              className="self-start px-4 py-2 bg-bg-s3 hover:bg-saffron hover:text-bg-s1 border border-saffron/40 text-saffron rounded-lg text-xs font-black uppercase flex items-center gap-1.5 cursor-pointer transition-all"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Question to Draft</span>
            </button>

            {/* Draft List */}
            {draftQuestions.length > 0 && (
              <div className="mt-2 border-t border-border/60 pt-3 flex flex-col gap-2">
                <span className="text-[10px] font-black uppercase text-saffron">
                  Draft Questions Ready ({draftQuestions.length})
                </span>
                <div className="max-h-56 overflow-y-auto flex flex-col gap-2 pr-1">
                  {draftQuestions.map((dq, idx) => (
                    <div key={idx} className="p-2.5 bg-bg-s3 border border-border/70 rounded-lg flex items-start justify-between gap-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-text line-clamp-2">
                          Q{idx + 1}. {dq.question}
                        </p>
                        <p className="text-[10px] text-greenL font-bold mt-0.5">
                          Ans: {dq.options[dq.correctIndex]}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDraftQuestions(prev => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-text-muted hover:text-redL cursor-pointer shrink-0"
                        title="Remove from draft"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3 p-4 bg-bg-s2 border border-border rounded-xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[10px] font-black uppercase text-text-muted">
                Paste Daily Quiz Questions JSON (Array or {'{ questions: [...] }'})
              </label>
              <div className="flex items-center gap-3">
                <label className="text-[10px] font-black uppercase text-saffron hover:underline cursor-pointer flex items-center gap-1">
                  <Upload className="w-3 h-3" />
                  <span>Upload .json</span>
                  <input type="file" accept=".json,application/json" onChange={handleJsonFileUpload} className="hidden" />
                </label>
                <button
                  type="button"
                  onClick={() => setJsonText(JSON.stringify([
                    {
                      question: 'छत्तीसगढ़ राज्य का स्थापना दिवस कब मनाया जाता है?',
                      options: ['1 नवंबर', '15 नवंबर', '26 जनवरी', '9 नवंबर'],
                      correctIndex: 0,
                      explanation: '1 नवंबर 2000 को छत्तीसगढ़ राज्य का गठन हुआ था।',
                      subject: 'CG GK'
                    }
                  ], null, 2))}
                  className="text-[10px] font-black uppercase text-saffron hover:underline cursor-pointer"
                >
                  Insert Template
                </button>
              </div>
            </div>

            <textarea
              rows={6}
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              placeholder='[{"question": "...", "options": ["A", "B", "C", "D"], "correctIndex": 0, "explanation": "..."}]'
              className="w-full bg-bg-s3 border border-border focus:border-saffron rounded-lg p-3 text-[11px] font-mono text-text outline-none resize-y"
            />

            {jsonError ? (
              <span className="text-[11px] text-redL font-bold">{jsonError}</span>
            ) : parsedJsonQuestions.length > 0 ? (
              <span className="text-[11px] text-greenL font-bold">
                Valid JSON: {parsedJsonQuestions.length} questions ready to publish for {formatDateLabel(quizDate)}
              </span>
            ) : null}
          </div>
        )}

        <button
          type="submit"
          disabled={saving || activeDraftCount === 0 || (inputMode === 'json' && !!jsonError)}
          className="w-full py-3 bg-saffron hover:bg-orange-500 disabled:opacity-40 text-bg-s1 text-xs font-black uppercase tracking-wider rounded-lg flex items-center justify-center gap-2 cursor-pointer transition-all shadow-md"
        >
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Saving Daily Quiz...</span>
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" />
              <span>
                Publish {activeDraftCount > 0 ? `${activeDraftCount} Questions ` : ''}for {formatDateLabel(quizDate)}
              </span>
            </>
          )}
        </button>
      </form>

      {/* Date-wise Daily Quizzes Registry */}
      <div className="bg-bg-s3/40 border border-border rounded-xl p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60 pb-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-saffron" />
            <h4 className="text-xs font-black uppercase tracking-wider text-text">
              Published Daily Quizes (Date-wise)
            </h4>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="date"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
              className="bg-bg-s2 border border-border focus:border-saffron rounded-lg px-2.5 py-1 text-xs text-text outline-none"
            />
            {filterDate && (
              <button
                type="button"
                onClick={() => setFilterDate('')}
                className="text-[10px] font-black uppercase text-saffron hover:underline cursor-pointer"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={fetchDailyQuizzes}
              className="p-1.5 bg-bg-s2 border border-border rounded-lg text-text-muted hover:text-saffron cursor-pointer"
              title="Refresh"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {loadingList ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-text-muted">
            <Loader2 className="w-4 h-4 animate-spin text-saffron" />
            <span>Loading Daily Quizes...</span>
          </div>
        ) : filteredQuizzes.length === 0 ? (
          <div className="py-10 text-center text-xs text-text-muted border border-dashed border-border rounded-lg">
            Abhi is date ke liye koi Daily Quiz upload nahi kiya gaya hai.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredQuizzes.map((dq) => (
              <div
                key={dq.id}
                className="p-4 bg-bg-s2 border border-border rounded-xl flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-col gap-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-saffron/15 border border-saffron/30 text-saffron text-[10px] font-black">
                        <Calendar className="w-3 h-3" />
                        {formatDateLabel(dq.quizDate || dq.createdAt?.slice(0, 10))}
                      </span>
                      <span className="text-[10px] font-bold uppercase text-text-muted">
                        {dq.language}
                      </span>
                    </div>
                    <h5 className="text-xs font-black text-text truncate" title={dq.title}>
                      {dq.title || `Daily Quiz - ${formatDateLabel(dq.quizDate)}`}
                    </h5>
                    <span className="text-[10px] font-semibold text-text-muted">
                      {dq.totalQuestions} Questions • {dq.pattern?.durationMinutes || 10} mins • {dq.examNames?.join(', ') || 'All Exams'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 border-t border-border/50 pt-2.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      if (dq.quizDate) setQuizDate(dq.quizDate);
                      setTitle(dq.title || '');
                      setAppendToDate(true);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="px-2.5 py-1.5 bg-saffron/15 hover:bg-saffron hover:text-bg-s1 border border-saffron/30 text-saffron rounded-lg text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Qs</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onPreviewTest(dq.id)}
                    className="px-2.5 py-1.5 bg-bg-s3 hover:bg-bg-s3/80 border border-border text-text rounded-lg text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3 h-3" />
                    <span>Preview</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onEditTest(dq.id)}
                    className="px-2.5 py-1.5 bg-bg-s3 hover:bg-bg-s3/80 border border-border text-text rounded-lg text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Edit</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteDailyQuiz(dq.id)}
                    disabled={deletingId === dq.id}
                    className="ml-auto px-2.5 py-1.5 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-redL rounded-lg text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer disabled:opacity-40"
                  >
                    {deletingId === dq.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
