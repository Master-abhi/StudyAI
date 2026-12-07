import React, { useState, useEffect, useCallback } from 'react';
import {
  Crown,
  Calendar,
  Clock,
  Plus,
  Trash2,
  Pencil,
  Users,
  Trophy,
  Loader2,
  CheckCircle,
  AlertCircle,
  Upload,
  FileJson,
  ListPlus,
  RefreshCw,
  Eye
} from 'lucide-react';
import { getApiUrl } from '../../utils/api';
import { QuestionBodyRenderer } from './AdminTests';

interface AdminSundayTestsProps {
  currentUser: any;
}

type SundayQType = 'standard' | 'assertion_reason' | 'match_column' | 'ordering' | 'multi_statement';

interface SundayQuestionDraft {
  id?: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  subject: string;
  qType?: SundayQType;
  assertion?: string;
  reason?: string;
  columnI?: string[];
  columnII?: string[];
  statements?: string[];
  statementLabels?: string[];
  difficulty?: 'easy' | 'medium' | 'moderate' | 'hard';
  weightage?: 'high' | 'medium' | 'low';
  isCgSpecific?: boolean;
  examRelevance?: string;
  topic?: string;
  sourcePattern?: string;
  yearTrend?: string;
  expectedIn2026?: boolean;
}

function normalizeSundayQType(rawType: any): SundayQType {
  const upper = String(rawType || 'standard').trim().toUpperCase();
  if (!upper || upper === 'MCQ' || upper === 'STANDARD') return 'standard';
  if (upper === 'ASSERTION_REASON' || upper === 'ASSERTION-REASON') return 'assertion_reason';
  if (upper === 'MATCH_COLUMN' || upper === 'MATCH-COLUMN' || upper === 'MATCH') return 'match_column';
  if (upper === 'ORDERING') return 'ordering';
  if (upper === 'MULTI_STATEMENT' || upper === 'MULTI-STATEMENT' || upper === 'STATEMENTS') return 'multi_statement';
  return 'standard';
}

function extractSundayTextList(rawList: any): string[] {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .map((item: any) => {
      if (item && typeof item === 'object') {
        return String(item.text ?? item.label ?? item.value ?? '').trim();
      }
      return String(item ?? '').trim();
    })
    .filter(Boolean);
}

function normalizeSundayQuestion(q: any): SundayQuestionDraft {
  const assertion = String(q.assertion || '').trim();
  const reason = String(q.reason || '').trim();
  const columnI = extractSundayTextList(Array.isArray(q.columnI) && q.columnI.length > 0 ? q.columnI : q.columnA);
  const columnII = extractSundayTextList(Array.isArray(q.columnII) && q.columnII.length > 0 ? q.columnII : q.columnB);

  const rawStmtSrc = Array.isArray(q.itemsToOrder) && q.itemsToOrder.length > 0
    ? q.itemsToOrder
    : (Array.isArray(q.statements) ? q.statements : []);
  const existingLabels = Array.isArray(q.statementLabels) ? q.statementLabels.map((l: any) => String(l ?? '').trim()) : [];
  const statements: string[] = [];
  const statementLabels: string[] = [];
  rawStmtSrc.forEach((item: any, idx: number) => {
    if (item && typeof item === 'object') {
      const txt = String(item.text ?? item.statement ?? '').trim();
      if (txt) {
        statements.push(txt);
        statementLabels.push(String(item.id ?? existingLabels[idx] ?? '').trim());
      }
    } else {
      const txt = String(item ?? '').trim();
      if (txt) {
        statements.push(txt);
        statementLabels.push(existingLabels[idx] || '');
      }
    }
  });

  let qType = normalizeSundayQType(q.qType);
  if (qType === 'standard') {
    if (assertion && reason) qType = 'assertion_reason';
    else if (columnI.length > 0 && columnII.length > 0) qType = 'match_column';
    else if (statements.length > 0) qType = 'multi_statement';
  }

  let questionText = String(q.question || '').trim();
  if (!questionText) {
    if (qType === 'assertion_reason' && (assertion || reason)) {
      questionText = 'नीचे दिए गए कथन [As] और कारण [R] के लिए सही विकल्प चुनिए:';
    } else if (qType === 'match_column' && (columnI.length > 0 || columnII.length > 0)) {
      questionText = 'निम्नलिखित को सुमेलित कीजिए-';
    } else if ((qType === 'multi_statement' || qType === 'ordering') && statements.length > 0) {
      questionText = 'नीचे दिए गए कथनों को पढ़िए और सही विकल्प चुनिए:';
    }
  }

  const options = Array.isArray(q.options)
    ? q.options.map((o: any) => (o && typeof o === 'object' ? String(o.text ?? o.label ?? '') : String(o ?? '')))
    : [];

  return {
    ...(q.id ? { id: String(q.id) } : {}),
    question: questionText,
    options,
    correctIndex: typeof q.correctIndex === 'number' ? q.correctIndex : parseInt(q.correctIndex, 10) || 0,
    explanation: String(q.explanation || '').trim(),
    subject: String(q.subject || 'General Knowledge').trim() || 'General Knowledge',
    qType,
    ...(assertion ? { assertion } : {}),
    ...(reason ? { reason } : {}),
    ...(columnI.length > 0 ? { columnI } : {}),
    ...(columnII.length > 0 ? { columnII } : {}),
    ...(statements.length > 0 ? { statements } : {}),
    ...(statementLabels.some(Boolean) ? { statementLabels } : {}),
    ...(q.difficulty ? { difficulty: q.difficulty } : {}),
    ...(q.weightage ? { weightage: q.weightage } : {}),
    ...(typeof q.isCgSpecific === 'boolean' ? { isCgSpecific: q.isCgSpecific } : {}),
    ...(q.examRelevance ? { examRelevance: String(q.examRelevance) } : {}),
    ...(q.topic ? { topic: String(q.topic) } : {}),
    ...(q.sourcePattern ? { sourcePattern: String(q.sourcePattern) } : {}),
    ...(q.yearTrend ? { yearTrend: String(q.yearTrend) } : {}),
    ...(typeof q.expectedIn2026 === 'boolean' ? { expectedIn2026: q.expectedIn2026 } : {})
  };
}

function getNextSundayDefaultLocal(): string {
  const now = new Date();
  const day = now.getDay(); // 0 = Sunday
  const daysUntilSunday = day === 0 ? 0 : 7 - day;
  const target = new Date(now);
  target.setDate(now.getDate() + daysUntilSunday);
  target.setHours(10, 0, 0, 0);
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 7);
  }
  const yyyy = target.getFullYear();
  const mm = String(target.getMonth() + 1).padStart(2, '0');
  const dd = String(target.getDate()).padStart(2, '0');
  const hh = String(target.getHours()).padStart(2, '0');
  const min = String(target.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

function toLocalDatetimeInput(ms: number): string {
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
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

function formatDurationMMSS(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export const AdminSundayTests: React.FC<AdminSundayTestsProps> = ({ currentUser }) => {
  const [tests, setTests] = useState<any[]>([]);
  const [loadingList, setLoadingList] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState<string>('Sunday Maha Test');
  const [description, setDescription] = useState<string>('');
  const [startTimeLocal, setStartTimeLocal] = useState<string>(getNextSundayDefaultLocal());
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [language, setLanguage] = useState<'hindi' | 'english'>('hindi');
  const [positiveMarks, setPositiveMarks] = useState<number>(1);
  const [negativeMarks, setNegativeMarks] = useState<number>(0.25);

  const [inputMode, setInputMode] = useState<'manual' | 'json'>('manual');
  const [questions, setQuestions] = useState<SundayQuestionDraft[]>([]);

  // Manual Question Fields
  const [editingQuestionIdx, setEditingQuestionIdx] = useState<number | null>(null);
  const [qType, setQType] = useState<SundayQType>('standard');
  const [qText, setQText] = useState<string>('');
  const [qAssertion, setQAssertion] = useState<string>('');
  const [qReason, setQReason] = useState<string>('');
  const [qColumnRows, setQColumnRows] = useState<{ left: string; right: string }[]>([
    { left: '', right: '' },
    { left: '', right: '' },
    { left: '', right: '' },
    { left: '', right: '' }
  ]);
  const [qStatements, setQStatements] = useState<{ label: string; text: string }[]>([
    { label: '1', text: '' },
    { label: '2', text: '' },
    { label: '3', text: '' }
  ]);
  const [optA, setOptA] = useState<string>('');
  const [optB, setOptB] = useState<string>('');
  const [optC, setOptC] = useState<string>('');
  const [optD, setOptD] = useState<string>('');
  const [correctIdx, setCorrectIdx] = useState<number>(0);
  const [qSubject, setQSubject] = useState<string>('General Knowledge');
  const [qExplanation, setQExplanation] = useState<string>('');

  // JSON Import Field
  const [jsonText, setJsonText] = useState<string>('');
  const [jsonErr, setJsonErr] = useState<string>('');

  // Detail Drawer (Enrolled & Rankers)
  const [inspectData, setInspectData] = useState<{
    test: any;
    enrollments: any[];
    rankedSubmissions: any[];
  } | null>(null);
  const [inspectLoading, setInspectLoading] = useState<boolean>(false);
  const [inspectTab, setInspectTab] = useState<'rankers' | 'enrolled'>('rankers');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchTests = useCallback(async () => {
    if (!currentUser) return;
    setLoadingList(true);
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(getApiUrl('/api/sunday-tests/admin/list'), {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.tests)) {
        setTests(data.tests);
      }
    } catch (err) {
      console.error('[AdminSundayTests List Error]:', err);
    } finally {
      setLoadingList(false);
    }
  }, [currentUser]);

  useEffect(() => {
    fetchTests();
  }, [fetchTests]);

  const resetManualQuestionForm = () => {
    setEditingQuestionIdx(null);
    setQType('standard');
    setQText('');
    setQAssertion('');
    setQReason('');
    setQColumnRows([
      { left: '', right: '' },
      { left: '', right: '' },
      { left: '', right: '' },
      { left: '', right: '' }
    ]);
    setQStatements([
      { label: '1', text: '' },
      { label: '2', text: '' },
      { label: '3', text: '' }
    ]);
    setOptA('');
    setOptB('');
    setOptC('');
    setOptD('');
    setCorrectIdx(0);
    setQExplanation('');
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle('Sunday Maha Test');
    setDescription('');
    setStartTimeLocal(getNextSundayDefaultLocal());
    setDurationMinutes(60);
    setLanguage('hindi');
    setPositiveMarks(1);
    setNegativeMarks(0.25);
    setQuestions([]);
    setJsonText('');
    setJsonErr('');
    resetManualQuestionForm();
  };

  const handleAddManualQuestion = () => {
    setErrorMsg('');
    if (!optA.trim() || !optB.trim() || !optC.trim() || !optD.trim()) {
      setErrorMsg('Please fill all 4 options.');
      return;
    }

    if (qType === 'standard' && !qText.trim()) {
      setErrorMsg('Please fill question text.');
      return;
    }
    if (qType === 'assertion_reason' && (!qAssertion.trim() || !qReason.trim())) {
      setErrorMsg('Please fill both Assertion (कथन) and Reason (कारण).');
      return;
    }
    const validCols = qColumnRows.filter(r => r.left.trim() || r.right.trim());
    if (qType === 'match_column' && validCols.length < 2) {
      setErrorMsg('Please fill at least 2 rows for Column-I and Column-II.');
      return;
    }
    const validStmts = qStatements.filter(s => s.text.trim());
    if ((qType === 'multi_statement' || qType === 'ordering') && validStmts.length < 2) {
      setErrorMsg('Please fill at least 2 statements.');
      return;
    }

    const existingId = editingQuestionIdx !== null ? questions[editingQuestionIdx]?.id : undefined;
    const built = normalizeSundayQuestion({
      ...(existingId ? { id: existingId } : {}),
      qType,
      question: qText.trim(),
      options: [optA.trim(), optB.trim(), optC.trim(), optD.trim()],
      correctIndex: correctIdx,
      explanation: qExplanation.trim(),
      subject: qSubject.trim() || 'General Knowledge',
      ...(qType === 'assertion_reason' ? { assertion: qAssertion.trim(), reason: qReason.trim() } : {}),
      ...(qType === 'match_column'
        ? {
            columnI: validCols.map(r => r.left.trim()),
            columnII: validCols.map(r => r.right.trim())
          }
        : {}),
      ...(qType === 'multi_statement' || qType === 'ordering'
        ? {
            statements: validStmts.map(s => s.text.trim()),
            statementLabels: validStmts.map((s, i) => s.label.trim() || String(i + 1))
          }
        : {})
    });

    if (editingQuestionIdx !== null) {
      setQuestions(prev => prev.map((item, i) => (i === editingQuestionIdx ? built : item)));
      setSuccessMsg(`Question #${editingQuestionIdx + 1} updated!`);
    } else {
      setQuestions(prev => [...prev, built]);
    }
    resetManualQuestionForm();
  };

  const handleEditManualQuestion = (idx: number) => {
    const q = normalizeSundayQuestion(questions[idx]);
    setEditingQuestionIdx(idx);
    setInputMode('manual');
    setQType(q.qType || 'standard');
    setQText(q.question || '');
    setQAssertion(q.assertion || '');
    setQReason(q.reason || '');
    const colLen = Math.max(q.columnI?.length || 0, q.columnII?.length || 0, 4);
    setQColumnRows(
      Array.from({ length: colLen }).map((_, i) => ({
        left: q.columnI?.[i] || '',
        right: q.columnII?.[i] || ''
      }))
    );
    const stmtLen = Math.max(q.statements?.length || 0, 3);
    setQStatements(
      Array.from({ length: stmtLen }).map((_, i) => ({
        label: q.statementLabels?.[i] || String(i + 1),
        text: q.statements?.[i] || ''
      }))
    );
    setOptA(q.options?.[0] || '');
    setOptB(q.options?.[1] || '');
    setOptC(q.options?.[2] || '');
    setOptD(q.options?.[3] || '');
    setCorrectIdx(q.correctIndex ?? 0);
    setQSubject(q.subject || 'General Knowledge');
    setQExplanation(q.explanation || '');
  };

  const handleImportJson = () => {
    setJsonErr('');
    let trimmed = jsonText.trim();
    if (!trimmed) {
      setJsonErr('Please paste JSON questions first.');
      return;
    }
    // Strip markdown code fences if admin pasted from an AI response
    trimmed = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed) ? parsed : parsed?.questions;
      if (!Array.isArray(arr) || arr.length === 0) {
        throw new Error('JSON must contain a non-empty array of questions.');
      }
      const imported: SundayQuestionDraft[] = arr.map((q: any, idx: number) => {
        const normalized = normalizeSundayQuestion(q);
        if (!normalized.question || !Array.isArray(normalized.options) || normalized.options.length < 2) {
          throw new Error(`Question #${idx + 1} is missing question text or options.`);
        }
        return normalized;
      });
      setQuestions(prev => [...prev, ...imported]);
      setJsonText('');
      setInputMode('manual');
      setSuccessMsg(`${imported.length} questions added to test!`);
    } catch (err: any) {
      setJsonErr(err.message || 'Invalid JSON format.');
    }
  };

  const handleJsonFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        setJsonText(ev.target.result);
      }
    };
    reader.readAsText(file);
  };

  const handleSaveSundayTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!title.trim()) {
      setErrorMsg('Please enter test title.');
      return;
    }
    if (!startTimeLocal) {
      setErrorMsg('Please select start date and time.');
      return;
    }
    if (questions.length === 0) {
      setErrorMsg('Kam se kam 1 question add karein.');
      return;
    }

    const startDateObj = new Date(startTimeLocal);
    if (Number.isNaN(startDateObj.getTime())) {
      setErrorMsg('Invalid start date/time.');
      return;
    }

    setSaving(true);
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(getApiUrl('/api/sunday-tests/admin/save'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          id: editingId || undefined,
          title: title.trim(),
          description: description.trim(),
          startTime: startDateObj.toISOString(),
          durationMinutes,
          language,
          positiveMarks,
          negativeMarks,
          questions
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save Sunday Maha Test.');
      }

      setSuccessMsg(
        editingId
          ? `Sunday Maha Test "${title.trim()}" updated successfully!`
          : `Sunday Maha Test "${title.trim()}" scheduled & published!`
      );
      resetForm();
      await fetchTests();
    } catch (err: any) {
      setErrorMsg(err.message || 'Error saving Sunday Maha Test.');
    } finally {
      setSaving(false);
    }
  };

  const handleLoadEdit = async (testId: string) => {
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(getApiUrl(`/api/sunday-tests/admin/${testId}`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.test) {
        throw new Error(data.error || 'Failed to load test for editing.');
      }
      const t = data.test;
      setEditingId(t.id);
      setTitle(t.title || 'Sunday Maha Test');
      setDescription(t.description || '');
      setStartTimeLocal(t.startTimeMs ? toLocalDatetimeInput(t.startTimeMs) : getNextSundayDefaultLocal());
      setDurationMinutes(t.durationMinutes || 60);
      setLanguage(t.language === 'english' ? 'english' : 'hindi');
      setPositiveMarks(typeof t.positiveMarks === 'number' ? t.positiveMarks : 1);
      setNegativeMarks(typeof t.negativeMarks === 'number' ? t.negativeMarks : 0.25);
      setQuestions(Array.isArray(t.questions) ? t.questions.map((q: any) => normalizeSundayQuestion(q)) : []);
      resetManualQuestionForm();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      setErrorMsg(err.message || 'Error loading test.');
    }
  };

  const handleInspectTest = async (testId: string) => {
    setInspectLoading(true);
    setErrorMsg('');
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(getApiUrl(`/api/sunday-tests/admin/${testId}`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.test) {
        throw new Error(data.error || 'Failed to load details.');
      }
      setInspectData({
        test: data.test,
        enrollments: data.enrollments || [],
        rankedSubmissions: data.rankedSubmissions || []
      });
      setInspectTab('rankers');
    } catch (err: any) {
      setErrorMsg(err.message || 'Error loading participants & ranking.');
    } finally {
      setInspectLoading(false);
    }
  };

  const handleTogglePrizePaid = async (testId: string, uid: string, nextPaid: boolean) => {
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(getApiUrl(`/api/sunday-tests/admin/${testId}/prize-status`), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ uid, prizePaid: nextPaid })
      });
      if (res.ok && inspectData) {
        setInspectData({
          ...inspectData,
          rankedSubmissions: inspectData.rankedSubmissions.map(r =>
            r.uid === uid ? { ...r, prizePaid: nextPaid } : r
          )
        });
      }
    } catch (err) {
      console.error('Prize status update failed:', err);
    }
  };

  const handleDeleteTest = async (testId: string) => {
    if (!window.confirm('Kya aap is Sunday Maha Test ko permanently delete karna chahte hain?')) return;
    setDeletingId(testId);
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(getApiUrl(`/api/sunday-tests/admin/${testId}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error('Delete failed');
      setTests(prev => prev.filter(t => t.id !== testId));
      if (inspectData?.test?.id === testId) setInspectData(null);
      setSuccessMsg('Sunday Maha Test deleted.');
    } catch (err: any) {
      setErrorMsg(err.message || 'Delete failed.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6 font-sans">
      {/* Header */}
      <div className="p-5 bg-gradient-to-r from-saffron/15 via-bg-s2 to-bg-s3 border border-saffron/40 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-black uppercase text-saffron tracking-wider flex items-center gap-1.5">
            <Crown className="w-4 h-4" />
            <span>Sunday Maha Test Organizer</span>
          </span>
          <h2 className="text-base font-black text-text">
            Schedule Live Sunday Maha Test &amp; Manage Top 10 Prizes
          </h2>
          <p className="text-xs text-text-muted">
            Prizes: 1st ₹101/- • 2nd ₹51/- • 3rd ₹21/- • 4th–10th ₹11/- each
          </p>
        </div>

        <button
          type="button"
          onClick={fetchTests}
          className="px-3.5 py-2 bg-bg-s2 border border-border rounded-lg text-xs font-bold text-text flex items-center gap-1.5 cursor-pointer self-start sm:self-center"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-saffron ${loadingList ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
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

      {/* Create / Edit Form */}
      <form onSubmit={handleSaveSundayTest} className="bg-bg-s2 border border-border rounded-xl p-5 flex flex-col gap-5 shadow-md">
        <div className="flex items-center justify-between border-b border-border/60 pb-3">
          <h3 className="text-xs font-black uppercase tracking-wider text-saffron">
            {editingId ? 'Edit Sunday Maha Test' : 'Create New Sunday Maha Test'}
          </h3>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-bold text-text-muted hover:text-text cursor-pointer"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-black uppercase text-text-muted">Test Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Sunday Maha Test - 06 Dec 2026"
              required
              className="w-full bg-bg-s3 border border-border focus:border-saffron rounded-lg px-3 py-2 text-xs text-text outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-black uppercase text-text-muted">Start Date &amp; Time (Local/IST)</label>
            <input
              type="datetime-local"
              value={startTimeLocal}
              onChange={(e) => setStartTimeLocal(e.target.value)}
              required
              className="w-full bg-bg-s3 border border-border focus:border-saffron rounded-lg px-3 py-2 text-xs text-text outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-black uppercase text-text-muted">Duration (Minutes)</label>
            <input
              type="number"
              min={1}
              max={360}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Math.max(1, parseInt(e.target.value, 10) || 60))}
              required
              className="w-full bg-bg-s3 border border-border focus:border-saffron rounded-lg px-3 py-2 text-xs text-text outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-black uppercase text-text-muted">Language</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'hindi' | 'english')}
              className="w-full bg-bg-s3 border border-border focus:border-saffron rounded-lg px-3 py-2 text-xs text-text outline-none cursor-pointer"
            >
              <option value="hindi">Hindi (Devanagari)</option>
              <option value="english">English</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-black uppercase text-text-muted">Positive Marks (+ per Correct)</label>
            <input
              type="number"
              step="0.25"
              min={0.25}
              value={positiveMarks}
              onChange={(e) => setPositiveMarks(Math.max(0.25, parseFloat(e.target.value) || 1))}
              className="w-full bg-bg-s3 border border-border focus:border-saffron rounded-lg px-3 py-2 text-xs text-text outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-black uppercase text-text-muted">Negative Marks (- per Wrong)</label>
            <input
              type="number"
              step="0.01"
              min={0}
              value={negativeMarks}
              onChange={(e) => setNegativeMarks(Math.max(0, parseFloat(e.target.value) || 0))}
              className="w-full bg-bg-s3 border border-border focus:border-saffron rounded-lg px-3 py-2 text-xs text-text outline-none"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[10px] font-black uppercase text-text-muted">Syllabus / Instructions (Optional)</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Full CGPSC Prelims Pattern: CG GK + India GS + Current Affairs"
            className="w-full bg-bg-s3 border border-border focus:border-saffron rounded-lg px-3 py-2 text-xs text-text outline-none"
          />
        </div>

        {/* Questions Builder Switcher */}
        <div className="flex items-center gap-2 bg-bg-s3 p-1 rounded-lg border border-border self-start">
          <button
            type="button"
            onClick={() => setInputMode('manual')}
            className={`px-3 py-1.5 rounded-md text-[11px] font-black uppercase flex items-center gap-1.5 cursor-pointer ${
              inputMode === 'manual' ? 'bg-saffron text-bg-s1 shadow-sm' : 'text-text-muted hover:text-text'
            }`}
          >
            <ListPlus className="w-3.5 h-3.5" />
            <span>Manual Form ({questions.length} Added)</span>
          </button>
          <button
            type="button"
            onClick={() => setInputMode('json')}
            className={`px-3 py-1.5 rounded-md text-[11px] font-black uppercase flex items-center gap-1.5 cursor-pointer ${
              inputMode === 'json' ? 'bg-saffron text-bg-s1 shadow-sm' : 'text-text-muted hover:text-text'
            }`}
          >
            <FileJson className="w-3.5 h-3.5" />
            <span>Import JSON</span>
          </button>
        </div>

        {inputMode === 'manual' ? (
          <div className="p-4 bg-bg-s3/60 border border-border rounded-xl flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <label className="text-[10px] font-black uppercase text-text-muted">Question Type</label>
                <select
                  value={qType}
                  onChange={(e) => setQType(e.target.value as SundayQType)}
                  className="bg-bg-s2 border border-border focus:border-saffron rounded-lg px-2.5 py-1.5 text-xs font-bold text-text outline-none cursor-pointer"
                >
                  <option value="standard">Standard MCQ</option>
                  <option value="match_column">Match Column (सुमेलित / Table)</option>
                  <option value="assertion_reason">Assertion &amp; Reason (कथन / कारण)</option>
                  <option value="multi_statement">Multi-Statement (कथनों पर विचार)</option>
                  <option value="ordering">Ordering / Chronology (क्रम)</option>
                </select>
              </div>
              {editingQuestionIdx !== null && (
                <button
                  type="button"
                  onClick={resetManualQuestionForm}
                  className="text-[11px] font-bold text-text-muted hover:text-text cursor-pointer"
                >
                  Cancel Editing Q#{editingQuestionIdx + 1}
                </button>
              )}
            </div>

            <textarea
              rows={2}
              value={qText}
              onChange={(e) => setQText(e.target.value)}
              placeholder={
                qType === 'match_column'
                  ? 'Directive likhein (e.g. निम्नलिखित को सुमेलित कीजिए-)'
                  : qType === 'assertion_reason'
                    ? 'Directive likhein (e.g. नीचे दिए गए कथन [As] और कारण [R] के लिए सही विकल्प चुनिए:)'
                    : 'Question likhein...'
              }
              className="w-full bg-bg-s2 border border-border focus:border-saffron rounded-lg p-2.5 text-xs text-text outline-none"
            />

            {qType === 'assertion_reason' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] font-black uppercase text-saffron">कथन [Assertion - As]</span>
                  <textarea
                    rows={2}
                    value={qAssertion}
                    onChange={(e) => setQAssertion(e.target.value)}
                    placeholder="कथन (As) लिखें..."
                    className="w-full bg-bg-s2 border border-border focus:border-saffron rounded-lg p-2.5 text-xs text-text outline-none"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] font-black uppercase text-blue-400">कारण [Reason - R]</span>
                  <textarea
                    rows={2}
                    value={qReason}
                    onChange={(e) => setQReason(e.target.value)}
                    placeholder="कारण (R) लिखें..."
                    className="w-full bg-bg-s2 border border-border focus:border-saffron rounded-lg p-2.5 text-xs text-text outline-none"
                  />
                </div>
              </div>
            )}

            {qType === 'match_column' && (
              <div className="flex flex-col gap-2 bg-bg-s2/60 border border-border/70 rounded-lg p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase text-saffron">Column-I &amp; Column-II Rows</span>
                  <button
                    type="button"
                    onClick={() => setQColumnRows(prev => [...prev, { left: '', right: '' }])}
                    className="text-[10px] font-black uppercase text-saffron hover:underline cursor-pointer"
                  >
                    + Add Row
                  </button>
                </div>
                {qColumnRows.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center">
                    <input
                      type="text"
                      value={row.left}
                      onChange={(e) => setQColumnRows(prev => prev.map((r, i) => (i === idx ? { ...r, left: e.target.value } : r)))}
                      placeholder={`Column-I (${String.fromCharCode(65 + idx)})`}
                      className="w-full bg-bg-s2 border border-border focus:border-saffron rounded-lg px-2.5 py-1.5 text-xs text-text outline-none"
                    />
                    <input
                      type="text"
                      value={row.right}
                      onChange={(e) => setQColumnRows(prev => prev.map((r, i) => (i === idx ? { ...r, right: e.target.value } : r)))}
                      placeholder={`Column-II (${idx + 1})`}
                      className="w-full bg-bg-s2 border border-border focus:border-saffron rounded-lg px-2.5 py-1.5 text-xs text-text outline-none"
                    />
                    {qColumnRows.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setQColumnRows(prev => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-text-muted hover:text-redL cursor-pointer"
                        title="Remove row"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {(qType === 'multi_statement' || qType === 'ordering') && (
              <div className="flex flex-col gap-2 bg-bg-s2/60 border border-border/70 rounded-lg p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase text-saffron">Statements / Items</span>
                  <button
                    type="button"
                    onClick={() => setQStatements(prev => [...prev, { label: String(prev.length + 1), text: '' }])}
                    className="text-[10px] font-black uppercase text-saffron hover:underline cursor-pointer"
                  >
                    + Add Statement
                  </button>
                </div>
                {qStatements.map((stmt, idx) => (
                  <div key={idx} className="grid grid-cols-[64px_1fr_auto] gap-2 items-center">
                    <input
                      type="text"
                      value={stmt.label}
                      onChange={(e) => setQStatements(prev => prev.map((s, i) => (i === idx ? { ...s, label: e.target.value } : s)))}
                      placeholder={`${idx + 1}`}
                      className="w-full bg-bg-s2 border border-border focus:border-saffron rounded-lg px-2 py-1.5 text-xs text-center font-bold text-saffron outline-none"
                    />
                    <input
                      type="text"
                      value={stmt.text}
                      onChange={(e) => setQStatements(prev => prev.map((s, i) => (i === idx ? { ...s, text: e.target.value } : s)))}
                      placeholder={`Statement ${idx + 1}...`}
                      className="w-full bg-bg-s2 border border-border focus:border-saffron rounded-lg px-2.5 py-1.5 text-xs text-text outline-none"
                    />
                    {qStatements.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setQStatements(prev => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-text-muted hover:text-redL cursor-pointer"
                        title="Remove statement"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {[
                { label: 'Option A', val: optA, set: setOptA, idx: 0 },
                { label: 'Option B', val: optB, set: setOptB, idx: 1 },
                { label: 'Option C', val: optC, set: setOptC, idx: 2 },
                { label: 'Option D', val: optD, set: setOptD, idx: 3 }
              ].map((opt) => (
                <div key={opt.idx} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-black uppercase text-text-muted">{opt.label}</span>
                    <label className="flex items-center gap-1 font-bold text-greenL cursor-pointer">
                      <input
                        type="radio"
                        name="smtCorrectOpt"
                        checked={correctIdx === opt.idx}
                        onChange={() => setCorrectIdx(opt.idx)}
                        className="accent-greenL"
                      />
                      Correct
                    </label>
                  </div>
                  <input
                    type="text"
                    value={opt.val}
                    onChange={(e) => opt.set(e.target.value)}
                    placeholder={opt.label}
                    className="w-full bg-bg-s2 border border-border focus:border-saffron rounded-lg px-3 py-1.5 text-xs text-text outline-none"
                  />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={qSubject}
                onChange={(e) => setQSubject(e.target.value)}
                placeholder="Subject (e.g. CG GK)"
                className="w-full bg-bg-s2 border border-border focus:border-saffron rounded-lg px-3 py-1.5 text-xs text-text outline-none"
              />
              <input
                type="text"
                value={qExplanation}
                onChange={(e) => setQExplanation(e.target.value)}
                placeholder="Explanation (optional)"
                className="w-full bg-bg-s2 border border-border focus:border-saffron rounded-lg px-3 py-1.5 text-xs text-text outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleAddManualQuestion}
              className="self-start px-4 py-2 bg-bg-s2 hover:bg-saffron hover:text-bg-s1 border border-saffron/40 text-saffron text-xs font-black uppercase rounded-lg cursor-pointer flex items-center gap-1.5 transition-all"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{editingQuestionIdx !== null ? `Update Question #${editingQuestionIdx + 1}` : 'Add Question to Test'}</span>
            </button>
          </div>
        ) : (
          <div className="p-4 bg-bg-s3/60 border border-border rounded-xl flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-[10px] font-black uppercase text-text-muted">
                Paste JSON Array or {'{ questions: [...] }'} (Supports match_column, assertion_reason, multi_statement)
              </span>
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
                      qType: 'match_column',
                      question: 'छत्तीसगढ़ के प्रमुख खनिजों को उनके प्रमुख प्राप्ति स्थलों से सुमेलित कीजिए-',
                      columnI: ['कोयला', 'लौह अयस्क', 'टिन', 'बॉक्साइट'],
                      columnII: ['कोरबा', 'बैलाडीला', 'दंतेवाड़ा', 'मैनपाट'],
                      options: ['a-I, b-II, c-III, d-IV', 'a-II, b-I, c-IV, d-III', 'a-III, b-IV, c-I, d-II', 'a-IV, b-III, c-II, d-I'],
                      correctIndex: 0,
                      explanation: 'सही मिलान: कोयला-कोरबा, लौह अयस्क-बैलाडीला, टिन-दंतेवाड़ा, बॉक्साइट-मैनपाट।',
                      subject: 'CG GK'
                    },
                    {
                      qType: 'assertion_reason',
                      question: 'नीचे दिए गए कथन [As] और कारण [R] के लिए सही विकल्प चुनिए:',
                      assertion: 'छत्तीसगढ़ को धान का कटोरा कहा जाता है।',
                      reason: 'यहाँ की अधिकांश कृषि भूमि में धान की खेती की जाती है।',
                      options: ['[As] और [R] दोनों सही हैं तथा [R], [As] की सही व्याख्या है।', '[As] और [R] दोनों सही हैं, किंतु [R], [As] की सही व्याख्या नहीं है।', '[As] सही है, किंतु [R] गलत है।', '[As] गलत है, किंतु [R] सही है।'],
                      correctIndex: 0,
                      explanation: 'दोनों कथन सत्य हैं और कारण सही व्याख्या करता है।',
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
              rows={5}
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              placeholder='[{"qType": "match_column", "question": "...", "columnI": [...], "columnII": [...], "options": [...], "correctIndex": 0}]'
              className="w-full bg-bg-s2 border border-border focus:border-saffron rounded-lg p-3 text-[11px] font-mono text-text outline-none"
            />
            {jsonErr && <span className="text-xs text-redL font-bold">{jsonErr}</span>}
            <button
              type="button"
              onClick={handleImportJson}
              className="self-start px-4 py-2 bg-saffron text-bg-s1 text-xs font-black uppercase rounded-lg cursor-pointer"
            >
              Add Imported Questions to Test
            </button>
          </div>
        )}

        {/* Added Questions Preview List */}
        {questions.length > 0 && (
          <div className="border border-border rounded-xl p-3.5 bg-bg-s3/40 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase text-saffron">
                Questions Ready in Test ({questions.length})
              </span>
              <button
                type="button"
                onClick={() => { if (window.confirm('Clear all added questions?')) setQuestions([]); }}
                className="text-[10px] font-bold text-redL hover:underline cursor-pointer"
              >
                Clear All
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto flex flex-col gap-2 pr-1">
              {questions.map((q, idx) => (
                <div key={idx} className="p-3 bg-bg-s2 border border-border/70 rounded-lg flex items-start justify-between gap-2 text-xs">
                  <div className="min-w-0 flex-1 flex flex-col gap-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-black uppercase text-saffron">Q{idx + 1}</span>
                      {q.qType && q.qType !== 'standard' && (
                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-saffron/15 text-saffron border border-saffron/30">
                          {q.qType.replace('_', ' ')}
                        </span>
                      )}
                    </div>
                    <QuestionBodyRenderer q={q} textClassName="text-xs font-bold text-text leading-relaxed font-hindi" />
                    <p className="text-[10px] text-greenL font-bold mt-0.5">
                      Ans: {q.options[q.correctIndex] || ''} ({q.subject})
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEditManualQuestion(idx)}
                      className="p-1 text-text-muted hover:text-saffron cursor-pointer"
                      title="Edit Question"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setQuestions(prev => prev.filter((_, i) => i !== idx));
                        if (editingQuestionIdx === idx) resetManualQuestionForm();
                      }}
                      className="p-1 text-text-muted hover:text-redL cursor-pointer"
                      title="Delete Question"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={saving || questions.length === 0}
          className="w-full py-3 bg-saffron hover:bg-orange-500 disabled:opacity-40 text-bg-s1 text-xs font-black uppercase tracking-wider rounded-lg cursor-pointer flex items-center justify-center gap-2 shadow-md"
        >
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Saving Sunday Maha Test...</span>
            </>
          ) : (
            <>
              <Crown className="w-4 h-4" />
              <span>{editingId ? 'Update Sunday Maha Test' : `Schedule & Publish Sunday Maha Test (${questions.length} Qs)`}</span>
            </>
          )}
        </button>
      </form>

      {/* Scheduled / Live / Ended Sunday Maha Tests List */}
      <div className="bg-bg-s2 border border-border rounded-xl p-5 flex flex-col gap-4 shadow-md">
        <h3 className="text-xs font-black uppercase tracking-wider text-text flex items-center gap-2">
          <Calendar className="w-4 h-4 text-saffron" />
          <span>Organized Sunday Maha Tests ({tests.length})</span>
        </h3>

        {loadingList ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-text-muted">
            <Loader2 className="w-4 h-4 animate-spin text-saffron" />
            <span>Loading Sunday Maha Tests...</span>
          </div>
        ) : tests.length === 0 ? (
          <div className="py-10 text-center text-xs text-text-muted border border-dashed border-border rounded-xl">
            Abhi koi Sunday Maha Test schedule nahi hua hai.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {tests.map(t => (
              <div key={t.id} className="p-4 bg-bg-s3/60 border border-border rounded-xl flex flex-col justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase border ${
                      t.status === 'live'
                        ? 'bg-greenL/15 border-greenL/40 text-greenL'
                        : t.status === 'upcoming'
                          ? 'bg-saffron/15 border-saffron/40 text-saffron'
                          : 'bg-blue-500/15 border-blue-500/40 text-blue-400'
                    }`}>
                      {t.status}
                    </span>
                    <span className="text-[10px] font-bold text-text-muted">
                      {t.totalQuestions} Qs • {t.durationMinutes}m
                    </span>
                  </div>
                  <h4 className="text-sm font-black text-text mt-1">{t.title}</h4>
                  <span className="text-[11px] text-text-muted flex items-center gap-1">
                    <Clock className="w-3 h-3 text-saffron" />
                    {formatDateTimeIST(t.startTimeMs)}
                  </span>
                  <div className="flex items-center gap-3 text-[11px] font-bold text-text-muted mt-1">
                    <span className="flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-saffron" />
                      {t.enrolledCount} Enrolled
                    </span>
                    <span>•</span>
                    <span className="flex items-center gap-1">
                      <Trophy className="w-3.5 h-3.5 text-greenL" />
                      {t.submittedCount} Submitted
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 border-t border-border/60 pt-2.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleInspectTest(t.id)}
                    className="px-2.5 py-1.5 bg-saffron/15 hover:bg-saffron hover:text-bg-s1 border border-saffron/30 text-saffron rounded-lg text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Eye className="w-3 h-3" />
                    <span>Enrolled &amp; Top 10</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadEdit(t.id)}
                    className="px-2.5 py-1.5 bg-bg-s2 border border-border text-text rounded-lg text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === t.id}
                    onClick={() => handleDeleteTest(t.id)}
                    className="ml-auto px-2.5 py-1.5 bg-red-500/10 border border-red-500/30 text-redL rounded-lg text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer disabled:opacity-40"
                  >
                    {deletingId === t.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Inspect Enrolled Users & Top 10 Rankers + Prize Payout Manager */}
      {(inspectLoading || inspectData) && (
        <div className="bg-bg-s2 border border-saffron/40 rounded-xl p-5 flex flex-col gap-4 shadow-lg">
          {inspectLoading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-text-muted">
              <Loader2 className="w-5 h-5 animate-spin text-saffron" />
              <span>Loading participants &amp; rankings...</span>
            </div>
          ) : inspectData ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <h4 className="text-sm font-black text-text">{inspectData.test.title}</h4>
                  <span className="text-[11px] text-text-muted">
                    {inspectData.enrollments.length} Enrolled • {inspectData.rankedSubmissions.length} Submissions
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setInspectTab('rankers')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-black uppercase cursor-pointer ${
                      inspectTab === 'rankers' ? 'bg-saffron text-bg-s1' : 'bg-bg-s3 text-text-muted'
                    }`}
                  >
                    Rankings &amp; Prizes ({inspectData.rankedSubmissions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectTab('enrolled')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-black uppercase cursor-pointer ${
                      inspectTab === 'enrolled' ? 'bg-saffron text-bg-s1' : 'bg-bg-s3 text-text-muted'
                    }`}
                  >
                    Enrolled ({inspectData.enrollments.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectData(null)}
                    className="px-2.5 py-1.5 bg-bg-s3 rounded-lg text-xs font-bold cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {inspectTab === 'rankers' ? (
                inspectData.rankedSubmissions.length === 0 ? (
                  <p className="text-xs text-text-muted py-6 text-center">No submissions yet.</p>
                ) : (
                  <div className="overflow-x-auto border border-border rounded-xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-bg-s3 text-[10px] font-black uppercase text-text-muted">
                        <tr>
                          <th className="py-2.5 px-3 border-b border-border">Rank</th>
                          <th className="py-2.5 px-3 border-b border-border">Name / Email</th>
                          <th className="py-2.5 px-3 border-b border-border text-right">Score</th>
                          <th className="py-2.5 px-3 border-b border-border text-right">Accuracy</th>
                          <th className="py-2.5 px-3 border-b border-border text-right">Time</th>
                          <th className="py-2.5 px-3 border-b border-border text-right">Prize</th>
                          <th className="py-2.5 px-3 border-b border-border text-right">Payout</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50">
                        {inspectData.rankedSubmissions.map((r) => (
                          <tr key={r.uid} className={r.rank <= 10 ? 'bg-saffron/5' : ''}>
                            <td className="py-2.5 px-3 font-black text-saffron">#{r.rank}</td>
                            <td className="py-2.5 px-3">
                              <div className="font-bold text-text">{r.displayName}</div>
                              <div className="text-[10px] text-text-muted">{r.email || r.uid}</div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-black text-text">
                              {r.score}/{r.maxScore}
                            </td>
                            <td className="py-2.5 px-3 text-right text-text-muted">{r.accuracy}%</td>
                            <td className="py-2.5 px-3 text-right font-mono text-text-muted">
                              {formatDurationMMSS(r.timeTakenSeconds)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-black text-greenL">
                              {r.prizeAmount > 0 ? `₹${r.prizeAmount}/-` : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              {r.prizeAmount > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => handleTogglePrizePaid(inspectData.test.id, r.uid, !r.prizePaid)}
                                  className={`px-2.5 py-1 rounded text-[10px] font-black uppercase cursor-pointer border ${
                                    r.prizePaid
                                      ? 'bg-greenL/20 border-greenL/40 text-greenL'
                                      : 'bg-bg-s3 border-border text-saffron hover:border-saffron'
                                  }`}
                                >
                                  {r.prizePaid ? 'Paid ✓' : 'Mark Paid'}
                                </button>
                              ) : (
                                <span className="text-text-muted">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : (
                inspectData.enrollments.length === 0 ? (
                  <p className="text-xs text-text-muted py-6 text-center">No enrolled users yet.</p>
                ) : (
                  <div className="overflow-x-auto border border-border rounded-xl max-h-80 overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-bg-s3 text-[10px] font-black uppercase text-text-muted sticky top-0">
                        <tr>
                          <th className="py-2.5 px-3 border-b border-border">#</th>
                          <th className="py-2.5 px-3 border-b border-border">Name</th>
                          <th className="py-2.5 px-3 border-b border-border">Email</th>
                          <th className="py-2.5 px-3 border-b border-border">Enrolled At</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50">
                        {inspectData.enrollments.map((en, i) => (
                          <tr key={en.uid}>
                            <td className="py-2 px-3 text-text-muted">{i + 1}</td>
                            <td className="py-2 px-3 font-bold text-text">{en.displayName}</td>
                            <td className="py-2 px-3 text-text-muted">{en.email || en.uid}</td>
                            <td className="py-2 px-3 text-text-muted">
                              {en.enrolledAtMs ? formatDateTimeIST(en.enrolledAtMs) : en.enrolledAt}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}
            </>
          ) : null}
        </div>
      )}
    </div>
  );
};
