import React, { useState, useEffect, useRef } from 'react';
import { 
  Send, Trash2, StopCircle, 
  Brain, ChevronRight, Globe,
  Bot, Trees, FileText, Users, Newspaper,
  Crown, Zap, Lock
} from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';
import { hasUnlimitedAccess, PRO_PLAN_PRICE } from '../utils/userTierLimits';
import type { UserPlan } from '../utils/userTierLimits';
import { getApiUrl } from '../utils/api';

interface ChatMessage {
  id: string;
  role: 'user' | 'ai';
  content: string;
  timestamp: string;
}

interface AiTutorTabProps {
  activeExam: any;
  userPlan?: UserPlan;
  onOpenUpgrade?: () => void;
  currentUser?: any;
  onOpenAuth?: () => void;
  initialPrompt?: string | null;
  onConsumeInitialPrompt?: () => void;
}


export const AiTutorTab: React.FC<AiTutorTabProps> = ({ 
  activeExam, 
  userPlan = 'free_pass', 
  onOpenUpgrade, 
  currentUser,
  onOpenAuth,
  initialPrompt,
  onConsumeInitialPrompt
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputVal, setInputVal] = useState<string>('');
  const [generating, setGenerating] = useState<boolean>(false);
  const [chatLanguage, setChatLanguage] = useState<'hi' | 'en'>('hi');

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Auto-scroll messages list directly (never scroll window/parent containers)
  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTo({
        top: messagesContainerRef.current.scrollHeight,
        behavior
      });
    }
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Real-time chat sync across all logged-in devices & LocalStorage cache
  useEffect(() => {
    const examId = activeExam?.id || 'default';
    const key = `cg_chat_history_${examId}`;

    // Step 1: Immediate local storage load for 0-latency display
    const stored = localStorage.getItem(key);
    if (stored) {
      try {
        setMessages(JSON.parse(stored));
      } catch (e) {
        console.error('Failed to parse local chat history', e);
      }
    } else {
      setMessages([]);
    }

    if (!currentUser?.uid) return;

    let isCancelled = false;
    let unsubscribe: (() => void) | null = null;

    const fetchServerHistory = async () => {
      if (isCancelled || !currentUser) return;
      try {
        const token = await currentUser.getIdToken();
        const res = await fetch(getApiUrl(`/api/chat/history?examId=${encodeURIComponent(examId)}`), {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.messages) && !isCancelled && !abortControllerRef.current) {
            setMessages(data.messages);
            try {
              localStorage.setItem(key, JSON.stringify(data.messages));
            } catch (_) {}
          }
        }
      } catch (e) {
        console.warn('[Fetch Server Chat History Error]:', e);
      }
    };

    // Step 2: Real-time listener across all devices via Firestore Client SDK
    const firebase = (window as any).firebase;
    if (firebase && firebase.apps && firebase.apps.length > 0) {
      try {
        const db = firebase.firestore();
        const chatDocRef = db.collection('users').doc(currentUser.uid).collection('chats').doc(examId);
        unsubscribe = chatDocRef.onSnapshot(
          (docSnap: any) => {
            if (isCancelled) return;
            // Never overwrite while locally generating AI response
            if (abortControllerRef.current) return;

            if (docSnap && docSnap.exists) {
              const data = docSnap.data();
              if (Array.isArray(data.messages)) {
                setMessages(data.messages);
                try {
                  localStorage.setItem(key, JSON.stringify(data.messages));
                } catch (_) {}
              }
            } else {
              fetchServerHistory();
            }
          },
          (err: any) => {
            console.warn('[Realtime Chat Listener error, using server fallback]:', err);
            fetchServerHistory();
          }
        );
      } catch (e) {
        console.warn('[Firestore Chat Listener Setup Error]:', e);
        fetchServerHistory();
      }
    } else {
      fetchServerHistory();
    }

    return () => {
      isCancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, [activeExam?.id, currentUser?.uid]);

  // Save chat history to LocalStorage & Firestore (Cloud sync across all logged-in devices)
  const saveChatHistory = async (msgs: ChatMessage[]) => {
    const examId = activeExam?.id || 'default';
    const key = `cg_chat_history_${examId}`;
    try {
      localStorage.setItem(key, JSON.stringify(msgs));
    } catch (_) {}

    if (currentUser?.uid) {
      const clean = msgs.slice(-100).map(m => ({
        id: String(m.id),
        role: m.role === 'user' ? 'user' : 'ai',
        content: String(m.content || ''),
        timestamp: String(m.timestamp || '')
      }));

      // 1. Direct Firestore write for instant real-time sync across devices
      let savedDirectly = false;
      const firebase = (window as any).firebase;
      if (firebase && firebase.apps && firebase.apps.length > 0) {
        try {
          const db = firebase.firestore();
          await db.collection('users').doc(currentUser.uid).collection('chats').doc(examId).set({
            examId,
            messages: clean,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          }, { merge: true });
          savedDirectly = true;
        } catch (fsErr) {
          console.warn('[Firestore direct chat save failed, fallback to API]:', fsErr);
        }
      }

      // 2. Server API fallback only if direct write failed/unavailable
      if (!savedDirectly) {
        try {
          const token = await currentUser.getIdToken();
          await fetch(getApiUrl('/api/chat/history'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
              examId,
              messages: clean
            })
          });
        } catch (_) {}
      }
    }
  };

  const handleClearHistory = async () => {
    if (window.confirm('Clear all chat conversation history?')) {
      const examId = activeExam?.id || 'default';
      setMessages([]);
      const key = `cg_chat_history_${examId}`;
      try {
        localStorage.removeItem(key);
      } catch (_) {}

      if (currentUser?.uid) {
        const firebase = (window as any).firebase;
        if (firebase && firebase.apps && firebase.apps.length > 0) {
          try {
            await firebase.firestore().collection('users').doc(currentUser.uid).collection('chats').doc(examId).delete();
          } catch (_) {}
        }
        try {
          const token = await currentUser.getIdToken();
          await fetch(getApiUrl(`/api/chat/history?examId=${encodeURIComponent(examId)}`), {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
          });
        } catch (_) {}
      }
    }
  };

  const handleSend = async (textToSend: string) => {
    const query = textToSend.trim();
    if (!query) return;

    if (!currentUser) {
      if (onOpenAuth) onOpenAuth();
      else alert('Please log in or sign up to ask AI Guru.');
      return;
    }

    const hasAccess = hasUnlimitedAccess(userPlan);
    if (!hasAccess) {
      if (onOpenUpgrade) {
        onOpenUpgrade();
      } else {
        alert(`आपका 3 महीने का Free Pass समाप्त हो चुका है। असीमित AI Guru सवालों के लिए ₹${PRO_PLAN_PRICE} का Pro Plan लें।`);
      }
      return;
    }

    setInputVal('');
    const userTimestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}-user`,
      role: 'user',
      content: query,
      timestamp: userTimestamp
    };

    const updatedMessages = [...messages, userMsg];
    setMessages(updatedMessages);
    saveChatHistory(updatedMessages);

    // Initializing AI Response placeholder
    setGenerating(true);
    const aiMsgId = `msg-${Date.now() + 1}-ai`;
    const aiTimestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const initialAiMsg: ChatMessage = {
      id: aiMsgId,
      role: 'ai',
      content: '',
      timestamp: aiTimestamp
    };

    setMessages(prev => [...prev, initialAiMsg]);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    try {
      const examName = activeExam ? activeExam.fullName || activeExam.name : 'CGPSC/CG Vyapam Exam';
      // Prepare raw history payloads
      const chatHistoryPayload = updatedMessages.slice(-6).map(m => ({
        role: m.role === 'ai' ? 'assistant' : 'user',
        content: m.content
      }));

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (currentUser) {
        try {
          const token = await currentUser.getIdToken();
          headers['Authorization'] = `Bearer ${token}`;
        } catch (_) {}
      }

      const response = await fetch(getApiUrl('/api/chat'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: query,
          examName,
          language: chatLanguage === 'hi' ? 'hindi' : 'english',
          history: chatHistoryPayload,
          stream: true
        }),
        signal: abortController.signal
      });

      if (!response.ok) {
        let errMsg = 'Failed to reach AI Tutor endpoints';
        try {
          const errData = await response.json();
          if (response.status === 403 && errData.limitReached && onOpenUpgrade) {
            onOpenUpgrade();
          }
          errMsg = errData.error || errMsg;
        } catch (_) {}
        throw new Error(errMsg);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      if (!reader) throw new Error('No readable body stream');

      let accumulatedContent = '';
      let sseBuffer = '';

      const processLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data: ')) return;
        let data: any;
        try {
          data = JSON.parse(trimmed.slice(6));
        } catch {
          return;
        }
        if (data.type === 'error') {
          throw new Error(data.content || 'Error from AI service');
        }
        if (data.type === 'text') {
          accumulatedContent += data.content;
          setMessages(prev => prev.map(m => {
            if (m.id === aiMsgId) {
              return { ...m, content: accumulatedContent };
            }
            return m;
          }));
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split('\n');
        sseBuffer = lines.pop() ?? '';

        for (const line of lines) {
          processLine(line);
        }
      }

      const trailing = sseBuffer + decoder.decode();
      if (trailing.trim()) {
        for (const line of trailing.split('\n')) {
          processLine(line);
        }
      }

      // Save final message history
      setMessages(prev => {
        saveChatHistory(prev);
        return prev;
      });

    } catch (err: any) {
      if (err.name === 'AbortError') {
        console.log('Chat generation aborted');
      } else {
        console.error('Chat error:', err);
        setMessages(prev => prev.map(m => {
          if (m.id === aiMsgId) {
            return { 
              ...m, 
              content: 'Sorry, I encountered an issue connecting to the AI model. Please verify your connection and try again.' 
            };
          }
          return m;
        }));
      }
    } finally {
      setGenerating(false);
      abortControllerRef.current = null;
    }
  };

  const handleSendRef = useRef(handleSend);
  useEffect(() => {
    handleSendRef.current = handleSend;
  });

  useEffect(() => {
    if (initialPrompt && initialPrompt.trim() && !generating) {
      const promptToAsk = initialPrompt.trim();
      if (onConsumeInitialPrompt) onConsumeInitialPrompt();
      handleSendRef.current(promptToAsk);
    }
  }, [initialPrompt, generating, onConsumeInitialPrompt]);

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      setGenerating(false);
    }
  };

  const quickPrompts = [
    { label: 'CG National Parks', icon: <Trees className="w-4 h-4 text-saffron" />, prompt: 'छत्तीसगढ़ के प्रमुख राष्ट्रीय उद्यान और अभयारण्य बताओ' },
    { label: 'CG History Practice', icon: <FileText className="w-4 h-4 text-saffron" />, prompt: 'Generate 5 MCQs on Chhattisgarh history for Patwari exam practice' },
    { label: 'CG Tribes Overview', icon: <Users className="w-4 h-4 text-saffron" />, prompt: 'छत्तीसगढ़ की प्रमुख जनजातियाँ और उनकी सामाजिक विशेषताएं बताओ' },
    { label: 'CG Current Affairs', icon: <Newspaper className="w-4 h-4 text-saffron" />, prompt: 'Summarize latest notifications or current affairs in Chhattisgarh for the upcoming exam' }
  ];

  return (
    <div className="flex-1 flex flex-col w-full h-full max-h-full min-h-0 bg-bg-s1 relative font-sans overflow-hidden">
      
      {/* 1. Header controls */}
      <div className="flex items-center justify-between border-b border-border pb-3 bg-bg-s1 z-10 shrink-0">
        <div className="flex items-center gap-2">
          <Brain className="w-5.5 h-5.5 text-saffron" />
          <div className="flex flex-col">
            <h3 className="text-sm font-black uppercase text-text leading-tight">AI Guru Tutor</h3>
            <span className="text-[9px] text-text-muted font-bold tracking-wider">Powered by LLM</span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {/* Plan Access Badge */}
          {userPlan === 'paid' ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[10px] font-black text-emerald-400">
              <Crown className="w-3 h-3 fill-emerald-400" />
              <span>Pro: असीमित सवाल</span>
            </div>
          ) : userPlan === 'free_pass' ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[10px] font-black text-emerald-400">
              <Zap className="w-3 h-3 fill-emerald-400" />
              <span>3M Free Pass: असीमित</span>
            </div>
          ) : (
            <button
              onClick={onOpenUpgrade}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-saffron/15 border border-saffron/30 text-[10px] font-black text-saffron hover:bg-saffron/25 transition-all cursor-pointer shadow-sm"
              title="Get Pro Plan for unlimited doubts"
            >
              <Crown className="w-3 h-3" />
              <span>Free Pass समाप्त</span>
              <span className="text-[9px] font-bold ml-1 text-white bg-saffron px-1.5 py-0.5 rounded">₹{PRO_PLAN_PRICE} Pro</span>
            </button>
          )}

          {/* Language toggle */}
          <button
            onClick={() => setChatLanguage(prev => prev === 'hi' ? 'en' : 'hi')}
            className="px-2.5 py-1 rounded bg-bg-s3 border border-border text-[9px] font-black uppercase text-text flex items-center gap-1 cursor-pointer transition-colors hover:border-saffron-border"
            title="Toggle output language"
          >
            <Globe className="w-3.5 h-3.5 text-saffron" />
            <span>{chatLanguage === 'hi' ? 'हिंदी' : 'English'}</span>
          </button>

          {messages.length > 0 && (
            <button
              onClick={handleClearHistory}
              className="p-1.5 rounded bg-bg-s3 border border-border text-redL hover:bg-red-500/10 cursor-pointer"
              title="Clear chat history"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 2. Messages panel */}
      <div ref={messagesContainerRef} className="flex-1 overflow-y-auto pr-1 flex flex-col gap-4 min-h-0 no-scrollbar py-2">
        {messages.length === 0 ? (
          /* Welcome panel */
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 bg-bg-s2 border border-border rounded-xl shadow-md my-auto gap-4">
            <div className="w-16 h-16 bg-saffron-dim/20 rounded-full border border-saffron-border/30 flex items-center justify-center text-saffron select-none animate-pulse shrink-0">
              <Bot className="w-8 h-8" />
            </div>
            <div className="flex flex-col gap-1">
              <h3 className="text-base font-black text-text">CG Guru AI Educator</h3>
              <p className="text-xs text-text-muted leading-relaxed max-w-xs">
                Ask me any questions about Chhattisgarh History, Polity, Geography, Tribe festivals, or practice tests!
              </p>
            </div>

            {/* Quick prompt chips */}
            <div className="flex flex-col gap-2.5 w-full mt-2">
              <span className="text-[9px] font-black uppercase text-text-muted tracking-wider">Suggested doubts</span>
              <div className="flex flex-col gap-2">
                {quickPrompts.map((qp, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleSend(qp.prompt)}
                    className="w-full p-2.5 bg-bg-s3 hover:bg-saffron-dim/25 border border-border rounded text-left text-xs font-bold text-text-muted hover:text-saffron transition-all flex items-center justify-between cursor-pointer group"
                  >
                    <div className="flex items-center gap-2.5">
                      {qp.icon}
                      <span>{qp.label}</span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-text-muted group-hover:text-saffron group-hover:translate-x-0.5 transition-all" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          /* Message bubbles */
          <div className="flex flex-col gap-3.5">
            {messages.map((m) => {
              const isAi = m.role === 'ai';
              return (
                <div
                  key={m.id}
                  className={`flex flex-col max-w-[85%] ${isAi ? 'self-start items-start' : 'self-end items-end'}`}
                >
                  <div className={`p-3.5 rounded-lg text-xs leading-relaxed font-medium shadow-sm border ${
                    isAi 
                      ? 'bg-bg-s2 border-border text-text rounded-tl-none w-full' 
                      : 'bg-saffron border-saffron text-bg-s1 rounded-tr-none font-bold'
                  }`}>
                    {isAi ? (
                      <MarkdownRenderer content={m.content || (generating && messages[messages.length - 1].id === m.id ? 'Writing explanation...' : '')} />
                    ) : (
                      <div className="whitespace-pre-line font-sans leading-relaxed tracking-wide">
                        {m.content}
                      </div>
                    )}
                  </div>
                  <span className="text-[9px] text-text-muted mt-1 px-1 font-bold uppercase">{m.timestamp}</span>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* 3. Message typing input field (Pinned to bottom) */}
      <div className="border-t border-border pt-2.5 pb-2 md:pb-1 bg-bg-s1 shrink-0 z-20 mt-auto">
        {!hasUnlimitedAccess(userPlan) && (
          <div className="mb-2 p-2.5 bg-saffron/10 border border-saffron/30 rounded-lg flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-saffron font-bold text-[11px]">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>आपका 3 महीने का Free Pass समाप्त हो चुका है।</span>
            </div>
            <button
              type="button"
              onClick={onOpenUpgrade}
              className="px-2.5 py-1 bg-gradient-to-r from-saffron to-orange-500 hover:from-orange-500 hover:to-saffron text-white rounded font-black text-[10px] uppercase tracking-wider shrink-0 shadow cursor-pointer transition-all active:scale-95"
            >
              ₹{PRO_PLAN_PRICE} Pro Plan लें
            </button>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend(inputVal);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            placeholder={
              !hasUnlimitedAccess(userPlan)
                ? `Free Pass समाप्त (₹${PRO_PLAN_PRICE} Pro Plan अनलॉक करें)...` 
                : 'Ask anything about your exam...'
            }
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            onFocus={() => {
              setTimeout(() => {
                scrollToBottom('auto');
              }, 250);
            }}
            disabled={generating || !hasUnlimitedAccess(userPlan)}
            className="flex-1 bg-bg-s3 text-xs text-text border border-border focus:border-saffron px-4 py-2.5 sm:py-3 rounded-full outline-none transition-colors disabled:opacity-60 shadow-inner"
          />

          {generating ? (
            <button
              type="button"
              onClick={handleStop}
              className="w-10 h-10 sm:w-11 sm:h-11 bg-red-600 hover:bg-red-500 text-bg-s1 rounded-full flex items-center justify-center cursor-pointer transition-colors shadow shrink-0"
              title="Stop generation"
            >
              <StopCircle className="w-4.5 h-4.5 text-white" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!inputVal.trim() || !hasUnlimitedAccess(userPlan)}
              className="w-10 h-10 sm:w-11 sm:h-11 bg-saffron hover:bg-orange-500 disabled:opacity-50 text-bg-s1 rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-95 shadow shrink-0"
            >
              <Send className="w-4.5 h-4.5 fill-bg-s1" />
            </button>
          )}
        </form>
      </div>

    </div>
  );
};
