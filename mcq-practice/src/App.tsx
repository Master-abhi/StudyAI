import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  CheckCircle, 
  RotateCcw, 
  BookOpen, 
  Award, 
  BookmarkCheck, 
  ChevronLeft, 
  ChevronRight,
  Home,
  Trophy,
  MessageSquare,
  Newspaper,
  User,
  Settings,
  ShieldAlert,
  Shield,
  Flame,
  FileText,
  Landmark,
  HelpCircle,
  Briefcase,
  Share2,
  Bell,
  Smartphone,
  Download,
  Keyboard,
  X,
  BellRing,
  Gift,
  Zap,
  Lock
} from 'lucide-react';

import type { Question } from './types';
import { PracticeHeader } from './components/PracticeHeader';
import { ProgressBarSection } from './components/ProgressBarSection';
import { MCQCard, stripAssertionReason } from './components/MCQCard';
import { OptionList } from './components/OptionList';
import { ExplanationCard } from './components/ExplanationCard';
import { QuestionPalette } from './components/QuestionPalette';
import { PerformancePanel } from './components/PerformancePanel';
import { AiTutorModal } from './components/AiTutorModal';
import { 
  requestPushNotificationPermission, 
  registerServiceWorker, 
  ensureNotificationChannel,
  setupBackgroundMotivationalNotifications,
  scheduleRecurringReminders,
  scheduleJobDeadlineNotifications,
  initNativePushNotifications,
  sendSystemPushNotification,
  playNotificationChime,
  isCapacitorNative
} from './services/pushNotificationService';
import { getApiUrl } from './utils/api';

// Instant Home Dashboard Component
import { DashboardTab, type DailyTasksState } from './components/DashboardTab';

// Lazy Loaded Secondary Tabs for instant startup & code splitting
const PracticeTab = lazy(() => import('./components/PracticeTab').then(m => ({ default: m.PracticeTab })));
const SundayMahaTestTab = lazy(() => import('./components/SundayMahaTestTab').then(m => ({ default: m.SundayMahaTestTab })));
const TypingTest = lazy(() => import('./components/TypingTest').then(m => ({ default: m.TypingTest })));
const AiTutorTab = lazy(() => import('./components/AiTutorTab').then(m => ({ default: m.AiTutorTab })));
const NewsTab = lazy(() => import('./components/NewsTab').then(m => ({ default: m.NewsTab })));
const JobsTab = lazy(() => import('./components/JobsTab').then(m => ({ default: m.JobsTab })));
const ProfileTab = lazy(() => import('./components/ProfileTab').then(m => ({ default: m.ProfileTab })));
const SyllabusPage = lazy(() => import('./components/syllabus/SyllabusPage').then(m => ({ default: m.SyllabusPage })));
const AdminDashboard = lazy(() => import('./components/admin/AdminDashboard').then(m => ({ default: m.AdminDashboard })));
const StaffDashboard = lazy(() => import('./components/staff/StaffDashboard').then(m => ({ default: m.StaffDashboard })));
const LandingTab = lazy(() => import('./components/LandingTab').then(m => ({ default: m.LandingTab })));

// Lazy Loaded Modals
const AuthModal = lazy(() => import('./components/AuthModal').then(m => ({ default: m.AuthModal })));
const SettingsModal = lazy(() => import('./components/SettingsModal').then(m => ({ default: m.SettingsModal })));
const PublicProfileModal = lazy(() => import('./components/PublicProfileModal').then(m => ({ default: m.PublicProfileModal })));
const NotificationsModal = lazy(() => import('./components/NotificationsModal').then(m => ({ default: m.NotificationsModal })));
const UpgradeModal = lazy(() => import('./components/UpgradeModal').then(m => ({ default: m.UpgradeModal })));
import type { UpgradeReason } from './components/UpgradeModal';
import { 
  canTakeMockTest, 
  canSolveMcq, 
  getRemainingMcqs, 
  incrementDailyMockTests, 
  incrementDailyMcqs 
} from './utils/userTierLimits';
import { getCurrentDeviceInfo } from './utils/deviceSession';
import { sendVisitorTrack, sendVisitorLeave } from './utils/visitorTracker';

const TabFallback = () => (
  <div className="flex flex-col items-center justify-center min-h-[340px] w-full py-12 gap-4 text-text-muted select-none">
    <div className="relative flex items-center justify-center">
      <div className="absolute inset-0 rounded-full bg-saffron/15 blur-xl scale-110 animate-pulse pointer-events-none" />
      <img
        src="/CG_GURU.png"
        alt="CG Guru"
        className="relative w-24 h-24 sm:w-28 sm:h-28 object-contain drop-shadow-md animate-pulse"
      />
    </div>
    <div className="flex items-center gap-2 mt-1">
      <div className="w-4 h-4 border-2 border-saffron border-t-transparent rounded-full animate-spin" />
      <span className="text-[11px] font-black uppercase tracking-widest text-saffron">Loading...</span>
    </div>
  </div>
);

import type { Exam } from './components/syllabus/syllabusData';
import { SUPABASE_APK_URL, CURRENT_APP_VERSION, CURRENT_APP_BUILD, isNewerVersion, isUpdateNeeded, getApkFilename } from './constants';
import { 
  EXAMS_DATA, 
  orderExamsList,
  getProgressFromLocalStorage, 
  saveProgressToLocalStorage 
} from './components/syllabus/syllabusData';

// High-quality mock questions targeting CGPSC / CG Vyapam
const MOCK_QUESTIONS: Question[] = [
  {
    id: 'cg-001',
    question: 'छत्तीसगढ़ राज्य का गठन किस वर्ष में और किस तिथि को हुआ था?',
    options: [
      '1 नवंबर 1999',
      '1 नवंबर 2000',
      '9 नवंबर 2000',
      '15 नवंबर 2000'
    ],
    correctIndex: 1,
    explanation: 'छत्तीसगढ़ राज्य का गठन 1 नवंबर 2000 को मध्य प्रदेश पुनर्गठन अधिनियम, 2000 के तहत हुआ था। यह भारत संघ का 26वां राज्य बना था। गठन के समय इसमें 3 संभाग और 16 जिले शामिल थे।',
    subject: 'छत्तीसगढ़ सामान्य ज्ञान (CG GK)',
    difficulty: 'easy',
    weightage: 'high',
    isCgSpecific: true,
    examRelevance: 'CGPSC Pre 2003, CG Vyapam'
  },
  {
    id: 'cg-002',
    question: 'छत्तीसगढ़ के किस मंदिर को "छत्तीसगढ़ का खजुराहो" भी कहा जाता है?',
    options: [
      'राजीव लोचन मंदिर (राजिम)',
      'भोरमदेव मंदिर (कवर्धा)',
      'दन्तेश्वरी मंदिर (दन्तेवाड़ा)',
      'महामाया मंदिर (रतनपुर)'
    ],
    correctIndex: 1,
    explanation: 'कबीरधाम (कवर्धा) जिले में स्थित भोरमदेव मंदिर को अपनी कामुक मूर्तियों और नागर शैली की स्थापत्य कला के कारण "छत्तीसगढ़ का खजुराहो" कहा जाता है। इसका निर्माण 11वीं शताब्दी में फणिनागवंशी राजा रामचंद्र देव द्वारा कराया गया था।',
    subject: 'छत्तीसगढ़ पर्यटन एवं कला-संस्कृति',
    difficulty: 'medium',
    weightage: 'high',
    isCgSpecific: true,
    examRelevance: 'CGPSC Pre 2012, 2018'
  },
  {
    id: 'cg-003',
    question: 'छत्तीसगढ़ की सबसे प्रमुख और सबसे बड़ी नदी कौन सी है जिसे राज्य की जीवन रेखा भी कहा जाता है?',
    options: [
      'शिवनाथ नदी',
      'महानदी',
      'इन्द्रावती नदी',
      'हसदेव नदी'
    ],
    correctIndex: 1,
    explanation: 'महानदी छत्तीसगढ़ की जीवन रेखा कहलाती है। इसका उद्गम धमतरी जिले के सिहावा पर्वत से होता है। इसकी कुल लंबाई 858 किमी है जिसमें से 286 किमी यह छत्तीसगढ़ में बहती है। इसकी मुख्य सहायक नदियाँ शिवनाथ, हसदेव, अरपा, जोंक आदि हैं।',
    subject: 'छत्तीसगढ़ का भूगोल',
    difficulty: 'easy',
    weightage: 'medium',
    isCgSpecific: true,
    examRelevance: 'CGPSC Pre 2008, CG Forest'
  },
  {
    id: 'cg-004',
    question: 'सरहुल त्योहार मुख्य रूप से छत्तीसगढ़ की किस आदिवासी जनजाति द्वारा मनाया जाता है?',
    options: [
      'गोंड जनजाति',
      'बैगा जनजाति',
      'उरांव जनजाति',
      'हलबा जनजाति'
    ],
    correctIndex: 2,
    explanation: 'सरहुल उरांव जनजाति का एक अत्यंत महत्वपूर्ण लोक त्योहार है। यह वसंत ऋतु में साल के वृक्ष (सर्जुन) पर फूल आने के अवसर पर मनाया जाता है। इस अवसर पर साल वृक्ष की पूजा कर धरती माता और सूर्य देव (धर्मेश) का विवाह रचाया जाता है।',
    subject: 'छत्तीसगढ़ की जनजातियाँ',
    difficulty: 'hard',
    weightage: 'high',
    isCgSpecific: true,
    examRelevance: 'CGPSC Pre 2016, 2020'
  },
  {
    id: 'cg-005',
    question: 'छत्तीसगढ़ राज्य विधानसभा के प्रथम अध्यक्ष (Speaker) कौन थे?',
    options: [
      'श्री बनवारी लाल अग्रवाल',
      'श्री राजेन्द्र प्रसाद शुक्ल',
      'श्री धरमलाल कौशिक',
      'श्री चरणदास महंत'
    ],
    correctIndex: 1,
    explanation: 'राजेन्द्र प्रसाद शुक्ल छत्तीसगढ़ विधानसभा के प्रथम अध्यक्ष थे। जबकि प्रथम उपाध्यक्ष श्री बनवारी लाल अग्रवाल थे। वर्तमान विधानसभा अध्यक्ष डॉ. रमन सिंह हैं।',
    subject: 'छत्तीसगढ़ की प्रशासनिक व्यवस्था',
    difficulty: 'medium',
    weightage: 'medium',
    isCgSpecific: true,
    examRelevance: 'CGPSC Pre 2005'
  },
  {
    id: 'cg-006',
    question: 'छत्तीसगढ़ का एकमात्र जूट उद्योग कहाँ स्थित है?',
    options: [
      'धमतरी',
      'रायगढ़',
      'बिलासपुर',
      'राजनांदगांव'
    ],
    correctIndex: 1,
    explanation: 'छत्तीसगढ़ का एकमात्र जूट कारखाना (मोहन जूट मिल) रायगढ़ जिले में स्थित है। इसकी स्थापना 1935 में की गई थी। वर्तमान समय में यह मिल बंद अवस्था में है।',
    subject: 'छत्तीसगढ़ के उद्योग',
    difficulty: 'hard',
    weightage: 'medium',
    isCgSpecific: true,
    examRelevance: 'CGPSC Pre 2019'
  }
];

type AppTab = 'home' | 'practice' | 'sunday_test' | 'typing' | 'chat' | 'news' | 'jobs' | 'profile' | 'syllabus' | 'admin' | 'staff' | 'landing';

const resolveTabFromPathname = (pathname: string): AppTab | null => {
  const clean = (pathname || '').replace(/\/+$/, '').toLowerCase();
  if (clean === '/admin' || clean.startsWith('/admin/')) return 'admin';
  if (clean === '/landing' || clean.startsWith('/landing/')) return 'landing';
  if (clean === '/tests' || clean === '/practice') return 'practice';
  if (clean === '/sunday-test' || clean === '/maha-test') return 'sunday_test';
  if (clean === '/syllabus') return 'syllabus';
  if (clean === '/jobs') return 'jobs';
  if (clean === '/news') return 'news';
  if (clean === '/chat') return 'chat';
  if (clean === '/typing') return 'typing';
  if (clean === '/profile') return 'profile';
  return null;
};

const isPlanExpired = (expiresAt?: string | null): boolean => {
  if (!expiresAt) return false;
  const ms = new Date(expiresAt).getTime();
  return !Number.isNaN(ms) && ms <= Date.now();
};

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    if (typeof window !== 'undefined') {
      const isNative = !!(window as any).Capacitor?.isNativePlatform?.();
      const params = new URLSearchParams(window.location.search);
      const urlTab = params.get('tab') || params.get('page');
      if (urlTab && ['home', 'practice', 'sunday_test', 'typing', 'chat', 'news', 'jobs', 'profile', 'syllabus', 'admin', 'staff', 'landing'].includes(urlTab)) {
        return urlTab as AppTab;
      }
      if (params.get('testId')) {
        return 'practice';
      }
      if (params.get('notes') || params.get('topicId')) {
        return 'syllabus';
      }
      const pathTab = resolveTabFromPathname(window.location.pathname);
      if (pathTab) {
        return pathTab;
      }
      // If running inside Android/iOS native app, go straight to home or saved tab!
      if (isNative) {
        const savedTab = localStorage.getItem('cg_active_tab');
        if (savedTab && ['home', 'practice', 'sunday_test', 'typing', 'chat', 'news', 'jobs', 'profile', 'syllabus'].includes(savedTab)) {
          return savedTab as AppTab;
        }
        return 'home';
      }
      // Opening main URL on web (https://cg-guru.web.app/ without ?tab) directly shows Home page
      return 'home';
    }
    return 'home';
  });
  const [tabVisibility, setTabVisibility] = useState<Record<string, boolean>>({
    home: true,
    practice: true,
    sunday_test: true,
    typing: true,
    chat: true,
    news: true,
    jobs: true,
    syllabus: true,
    profile: true,
    practice_pyq: true,
    syllabus_ai_planner: true,
    syllabus_revision: true,
    syllabus_analytics: true,
    syllabus_strategy: true
  });
  const [examVisibility, setExamVisibility] = useState<Record<string, boolean>>({});
  const [isTestActive, setIsTestActive] = useState<boolean>(false);
  const [isSundayTestRunning, setIsSundayTestRunning] = useState<boolean>(false);
  const [appLanguage, setAppLanguage] = useState<'hi' | 'en'>('hi');
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [isStaff, setIsStaff] = useState<boolean>(false);
  const [staffRoles, setStaffRoles] = useState<string[]>([]);
  const [initialSelectedArticle, setInitialSelectedArticle] = useState<any>(null);
  const [latestNotificationAlert, setLatestNotificationAlert] = useState<any | null>(null);
  const [notificationPermissionNeeded, setNotificationPermissionNeeded] = useState<boolean>(false);

  const [activeTestId, setActiveTestId] = useState<string | null>(null);
  const isMountTestChecked = useRef(false);
  const mainScrollRef = useRef<HTMLElement>(null);

  // Always reset scroll to top on tab changes
  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
  }, [activeTab]);

  const saveTestProgress = (testId: string | null, currentAnswers: (number | null)[], completed = false) => {
    if (!testId) return;
    try {
      const stored = localStorage.getItem('examprep_test_progress');
      const progressMap = stored ? JSON.parse(stored) : {};
      progressMap[testId] = {
        answers: currentAnswers,
        completed: completed || (progressMap[testId]?.completed || false)
      };
      localStorage.setItem('examprep_test_progress', JSON.stringify(progressMap));
    } catch (e) {
      console.error('[saveTestProgress] Error saving progress:', e);
    }
  };

  // Persist activeTab selection & synchronize browser URL search params
  useEffect(() => {
    localStorage.setItem('cg_active_tab', activeTab);

    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    let changed = false;

    // Default root URL '/' is Home! Landing page has dedicated '/landing' route
    if (activeTab === 'home') {
      if (url.pathname !== '/') {
        url.pathname = '/';
        changed = true;
      }
      if (url.searchParams.has('tab') || url.searchParams.has('page')) {
        url.searchParams.delete('tab');
        url.searchParams.delete('page');
        changed = true;
      }
    } else if (activeTab === 'landing') {
      if (url.pathname !== '/landing') {
        url.pathname = '/landing';
        changed = true;
      }
      if (url.searchParams.has('tab') || url.searchParams.has('page')) {
        url.searchParams.delete('tab');
        url.searchParams.delete('page');
        changed = true;
      }
    } else if (activeTab === 'admin') {
      if (url.pathname !== '/admin' && !url.pathname.startsWith('/admin/')) {
        if (url.pathname !== '/') {
          url.pathname = '/';
          changed = true;
        }
        if (url.searchParams.get('tab') !== 'admin') {
          url.searchParams.set('tab', 'admin');
          url.searchParams.delete('page');
          changed = true;
        }
      }
    } else {
      if (url.pathname !== '/') {
        url.pathname = '/';
        changed = true;
      }
      const currentUrlTab = url.searchParams.get('tab') || url.searchParams.get('page');
      if (currentUrlTab !== activeTab) {
        url.searchParams.set('tab', activeTab);
        url.searchParams.delete('page');
        changed = true;
      }
    }

    // Sync testId parameter
    const currentUrlTestId = url.searchParams.get('testId');
    if (isTestActive && activeTestId) {
      if (currentUrlTestId !== activeTestId) {
        url.searchParams.set('testId', activeTestId);
        changed = true;
      }
    } else if (!isTestActive && isMountTestChecked.current) {
      if (currentUrlTestId) {
        url.searchParams.delete('testId');
        changed = true;
      }
    }

    // Clean up syllabus notes param if navigating to a non-syllabus tab
    if (activeTab !== 'syllabus') {
      if (url.searchParams.has('notes')) {
        url.searchParams.delete('notes');
        changed = true;
      }
      if (url.searchParams.has('topicId')) {
        url.searchParams.delete('topicId');
        changed = true;
      }
    }

    if (changed) {
      const newSearch = url.searchParams.toString();
      const newRelativePath = url.pathname + (newSearch ? '?' + newSearch : '') + url.hash;
      window.history.pushState({ tab: activeTab, testId: activeTestId }, '', newRelativePath);
    }
  }, [activeTab, activeTestId, isTestActive]);

  // Handle browser Back / Forward popstate navigation
  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const urlTab = params.get('tab') || params.get('page');
      const urlTestId = params.get('testId');
      const urlNotes = params.get('notes') || params.get('topicId');
      const pathname = window.location.pathname;

      const pathTab = resolveTabFromPathname(pathname);
      if (urlTab && ['home', 'practice', 'sunday_test', 'typing', 'chat', 'news', 'jobs', 'profile', 'syllabus', 'admin', 'staff', 'landing'].includes(urlTab)) {
        setActiveTab(urlTab as AppTab);
      } else if (pathTab) {
        setActiveTab(pathTab);
      } else if (urlTestId) {
        setActiveTab('practice');
      } else if (urlNotes) {
        setActiveTab('syllabus');
      } else {
        setActiveTab('home');
      }

      if (!urlTestId && isTestActive) {
        setIsTestActive(false);
        setActiveTestId(null);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [isTestActive]);

  // 2. Authentication & User Profile State
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [isGuest, setIsGuest] = useState<boolean>(false);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState<boolean>(false);
  const [notificationsModalOpen, setNotificationsModalOpen] = useState<boolean>(false);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(0);
  const [reportModalOpen, setReportModalOpen] = useState<boolean>(false);
  const [reportingQuestion, setReportingQuestion] = useState<Question | null>(null);
  const [reportReason, setReportReason] = useState<string>('');
  const [submittingReport, setSubmittingReport] = useState<boolean>(false);
  const [theme, setTheme] = useState<'dark' | 'light' | 'system'>(() => {
    return (localStorage.getItem('cg_theme') as any) || 'dark';
  });

  useEffect(() => {
    const root = window.document.documentElement;
    const applyTheme = (t: 'dark' | 'light' | 'system') => {
      let resolvedTheme: 'dark' | 'light' = 'dark';
      if (t === 'system') {
        resolvedTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      } else {
        resolvedTheme = t;
      }

      if (resolvedTheme === 'light') {
        root.setAttribute('data-theme', 'light');
        root.classList.add('light-theme');
        root.classList.remove('dark-theme');
      } else {
        root.removeAttribute('data-theme');
        root.classList.remove('light-theme');
        root.classList.add('dark-theme');
      }

      // Update Capacitor Status Bar style dynamically
      import('@capacitor/core').then(({ Capacitor }) => {
        if (Capacitor.isNativePlatform()) {
          import('@capacitor/status-bar').then(async ({ StatusBar, Style }) => {
            const isDark = resolvedTheme === 'dark';
            try {
              await StatusBar.setOverlaysWebView({ overlay: false });
            } catch (_) {}
            try {
              const info = await StatusBar.getInfo();
              const h = info && info.height > 0 ? info.height : 28;
              document.documentElement.style.setProperty('--app-status-bar-height', `${h}px`);
            } catch (_) {
              document.documentElement.style.setProperty('--app-status-bar-height', '28px');
            }
            StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light }).catch(() => {});
            StatusBar.setBackgroundColor({ color: isDark ? '#121620' : '#ffffff' }).catch(() => {});
          });
        }
      }).catch(() => {});
    };

    applyTheme(theme);
    localStorage.setItem('cg_theme', theme);

    if (theme === 'system') {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const listener = () => applyTheme('system');
      mediaQuery.addEventListener('change', listener);
      return () => mediaQuery.removeEventListener('change', listener);
    }
  }, [theme]);

  const [selectedProfileUid, setSelectedProfileUid] = useState<string | null>(null);
  const [publicProfileOpen, setPublicProfileOpen] = useState<boolean>(false);
  const [userMobile, setUserMobile] = useState<string>(() => {
    return localStorage.getItem('examprep_userMobile') || '';
  });

  // User Profile Metrics initialized from legacy localStorage keys
  const [xp, setXp] = useState<number>(() => {
    const val = localStorage.getItem('examprep_points');
    return val ? parseInt(val, 10) : 0;
  });
  const [streak, setStreak] = useState<number>(() => {
    const val = localStorage.getItem('examprep_streak');
    return val ? parseInt(val, 10) : 0;
  });
  const [streakLastDate, setStreakLastDate] = useState<string>(() => {
    return localStorage.getItem('examprep_streak_last_date') || '';
  });
  const [solvedMcqsCount, setSolvedMcqsCount] = useState<number>(() => {
    const val = localStorage.getItem('examprep_mcqsSolved');
    return val ? parseInt(val, 10) : 0;
  });
  const [testHistory, setTestHistory] = useState<any[]>(() => {
    const val = localStorage.getItem('examprep_testResults');
    try {
      return val ? JSON.parse(val) : [];
    } catch {
      return [];
    }
  });

  const [typingResults, setTypingResults] = useState<any[]>(() => {
    const val = localStorage.getItem('examprep_typingResults');
    try {
      return val ? JSON.parse(val) : [];
    } catch {
      return [];
    }
  });

  // Syllabus / Exam State
  const [activeExamId, setActiveExamId] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const urlExam = params.get('examId') || params.get('exam');
      if (urlExam) return urlExam;
    }
    return localStorage.getItem('examprep_selectedExam') || 'cgv_master';
  });
  const [activeExamTargetDate, setActiveExamTargetDate] = useState<string>(() => {
    const activeSelected = localStorage.getItem('examprep_selectedExam') || 'cgv_master';
    let stored = localStorage.getItem(`examprep_target_date_${activeSelected}`);
    if (!stored) {
      const initDate = new Date();
      initDate.setDate(initDate.getDate() + 365);
      stored = initDate.toISOString().split('T')[0];
      localStorage.setItem(`examprep_target_date_${activeSelected}`, stored);
    }
    return stored;
  });

  useEffect(() => {
    let stored = localStorage.getItem(`examprep_target_date_${activeExamId}`);
    if (!stored) {
      const initDate = new Date();
      initDate.setDate(initDate.getDate() + 365);
      stored = initDate.toISOString().split('T')[0];
      localStorage.setItem(`examprep_target_date_${activeExamId}`, stored);
    }
    setActiveExamTargetDate(stored);
  }, [activeExamId]);
  const [showFirstTimeExamSelector, setShowFirstTimeExamSelector] = useState<boolean>(false);
  const [hasSelectedExamThisSession, setHasSelectedExamThisSession] = useState<boolean>(false);
  const [topicProgress, setTopicProgress] = useState<Record<string, any>>({});
  const [serverAnalytics, setServerAnalytics] = useState<any>(null);
  const [userPlan, setUserPlanState] = useState<'free' | 'paid'>(() => {
    try {
      return (localStorage.getItem('cgguru_user_plan') as 'free' | 'paid') || 'free';
    } catch {
      return 'free';
    }
  });
  const [planExpiresAt, setPlanExpiresAtState] = useState<string | null>(() => {
    try {
      return localStorage.getItem('cgguru_plan_expires_at');
    } catch {
      return null;
    }
  });

  const setUserPlan = (plan: 'free' | 'paid', expiresAt?: string | null) => {
    const expired = plan === 'paid' && isPlanExpired(expiresAt);
    const effectivePlan: 'free' | 'paid' = expired ? 'free' : plan;
    const effectiveExpiry = expired ? null : expiresAt;

    setUserPlanState(effectivePlan);
    try {
      localStorage.setItem('cgguru_user_plan', effectivePlan);
      if (effectiveExpiry !== undefined) {
        if (effectiveExpiry) {
          localStorage.setItem('cgguru_plan_expires_at', effectiveExpiry);
          setPlanExpiresAtState(effectiveExpiry);
        } else {
          localStorage.removeItem('cgguru_plan_expires_at');
          setPlanExpiresAtState(null);
        }
      }
    } catch (_) {}
  };

  const [upgradeModalOpen, setUpgradeModalOpen] = useState<boolean>(false);
  const [upgradeModalReason, setUpgradeModalReason] = useState<UpgradeReason>('general');
  const [upgradeModalTopic, setUpgradeModalTopic] = useState<string>('');
  const [upgradeModalInitialPlan, setUpgradeModalInitialPlan] = useState<'6_months' | '1_year'>('1_year');
  const [pendingAiPrompt, setPendingAiPrompt] = useState<string | null>(null);
  const [practiceInitialMode, setPracticeInitialMode] = useState<'quiz' | 'mock' | 'pyq' | 'offline' | 'saved' | undefined>(undefined);
  const [practiceInitialModeNonce, setPracticeInitialModeNonce] = useState<number>(0);

  useEffect(() => {
    if (activeTab !== 'practice' && practiceInitialMode) {
      setPracticeInitialMode(undefined);
    }
  }, [activeTab, practiceInitialMode]);
  const profileExamAppliedForUidRef = useRef<string | null>(null);

  // 3. Quiz Taking Workspace State (from old App)
  const [questions, setQuestions] = useState<Question[]>(MOCK_QUESTIONS);
  const [mode, setMode] = useState<'quiz' | 'mock' | 'pyq'>('quiz');
  const [subjectName, setSubjectName] = useState<string>('CG VYAPAM BASICS');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<(number | null)[]>(Array(MOCK_QUESTIONS.length).fill(null));
  const [markedForReview, setMarkedForReview] = useState<boolean[]>(Array(MOCK_QUESTIONS.length).fill(false));
  const [visited, setVisited] = useState<boolean[]>(Array(MOCK_QUESTIONS.length).fill(false));
  const [bookmarks, setBookmarks] = useState<Question[]>(() => {
    try {
      const val = localStorage.getItem('examprep_bookmarks');
      return val ? JSON.parse(val) : [];
    } catch {
      return [];
    }
  });
  const [elapsedTime, setElapsedTime] = useState(0);
  const [testDuration, setTestDuration] = useState<number>(30 * 60); // in seconds
  const [sessionCompleted, setSessionCompleted] = useState(false);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [feedbackEnabled, setFeedbackEnabled] = useState<boolean>(false);
  const [rulesAccepted, setRulesAccepted] = useState<boolean>(false);
  const [isReviewMode, setIsReviewMode] = useState<boolean>(false);
  const [rankingData, setRankingData] = useState<any>(null);

  const [exams, setExams] = useState<Exam[]>(() => {
    try {
      const cached = localStorage.getItem('cg_cached_syllabus_exams_v1');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const merged = [...parsed];
          EXAMS_DATA.forEach(builtIn => {
            const idx = merged.findIndex(e => e.id === builtIn.id);
            if (idx === -1) {
              merged.push(builtIn);
            } else if (builtIn.id === 'cspdcl_deo') {
              merged[idx] = builtIn;
            }
          });
          return orderExamsList(merged);
        }
      }
    } catch (_) {}
    return orderExamsList(EXAMS_DATA);
  });
  const getDaysRemainingForExam = (examId: string): number => {
    let storedTarget = localStorage.getItem(`examprep_target_date_${examId}`);
    if (examId === activeExamId) {
      storedTarget = activeExamTargetDate;
    }
    if (!storedTarget) {
      return 365;
    }
    const target = new Date(storedTarget);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    target.setHours(0, 0, 0, 0);
    const diffTime = target.getTime() - today.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return Math.max(0, diffDays);
  };

  const visibleExams = (() => {
    const filtered = exams.filter(ex => examVisibility[ex.id] !== false);
    const mapped = filtered.map(ex => ({
      ...ex,
      daysRemaining: getDaysRemainingForExam(ex.id)
    }));
    return mapped.length > 0 ? mapped : exams.map(ex => ({
      ...ex,
      daysRemaining: getDaysRemainingForExam(ex.id)
    }));
  })();
  const activeExam = visibleExams.find(e => e.id === activeExamId) || visibleExams.find(e => e.id === 'cgv_master') || visibleExams[0];


  const fetchCustomSyllabi = async (forceRefresh = false) => {
    try {
      const isAdminOrStaff = activeTab === 'admin' || activeTab === 'staff';
      const lastFetch = Number(localStorage.getItem('cg_cached_syllabus_time_v1') || 0);
      const isFresh = Date.now() - lastFetch < 30 * 60 * 1000; // 30 minutes for normal users
      if (!forceRefresh && !isAdminOrStaff && isFresh) {
        return; // Use localStorage directly for normal users
      }

      const shouldBypass = forceRefresh || isAdminOrStaff;
      const res = await fetch(getApiUrl(`/api/syllabus/custom${shouldBypass ? `?force=true&_t=${Date.now()}` : ''}`));
      if (res.ok) {
        const customExams = await res.json();
        if (Array.isArray(customExams)) {
          const merged = [...customExams];
          EXAMS_DATA.forEach(builtIn => {
            if (!merged.some(e => e.id === builtIn.id)) {
              merged.push(builtIn);
            }
          });
          const ordered = orderExamsList(merged);
          setExams(ordered);
          try {
            localStorage.setItem('cg_cached_syllabus_exams_v1', JSON.stringify(ordered));
            localStorage.setItem('cg_cached_syllabus_time_v1', String(Date.now()));
          } catch (_) {}
        }
      }
    } catch (e) {
      console.error('[Fetch Custom Syllabi Error]:', e);
    }
  };

  const fetchTabVisibility = async () => {
    try {
      const cachedRaw = localStorage.getItem('cg_cached_tab_visibility_v1');
      const cachedAt = Number(localStorage.getItem('cg_cached_tab_visibility_time_v1') || 0);
      if (cachedRaw && Date.now() - cachedAt < 10 * 60 * 1000) {
        try {
          const parsed = JSON.parse(cachedRaw);
          if (parsed && typeof parsed === 'object') {
            setTabVisibility(parsed);
            return;
          }
        } catch (_) {}
      }

      // Fetch via CDN-cached server API (avoids per-user Firestore reads)
      const res = await fetch(getApiUrl('/api/admin/config/tabs'));
      if (res.ok) {
        const data = await res.json();
        if (data && data.success && data.visibility) {
          setTabVisibility(data.visibility);
          try {
            localStorage.setItem('cg_cached_tab_visibility_v1', JSON.stringify(data.visibility));
            localStorage.setItem('cg_cached_tab_visibility_time_v1', String(Date.now()));
          } catch (_) {}

          // Redirect if current active tab is hidden
          const currentTab = activeTab;
          if (data.visibility[currentTab] === false) {
            const tabsOrder = ['home', 'practice', 'chat', 'news', 'syllabus', 'profile'];
            const firstVisible = tabsOrder.find(t => data.visibility[t] !== false);
            if (firstVisible) {
              setActiveTab(firstVisible as any);
            }
          }
        }
      }
    } catch (e) {
      console.error('[Fetch Tab Visibility Error]:', e);
    }
  };

  const fetchExamVisibility = async () => {
    try {
      const cachedRaw = localStorage.getItem('cg_cached_exam_visibility_v1');
      const cachedAt = Number(localStorage.getItem('cg_cached_exam_visibility_time_v1') || 0);
      if (cachedRaw && Date.now() - cachedAt < 10 * 60 * 1000) {
        try {
          const parsed = JSON.parse(cachedRaw);
          if (parsed && typeof parsed === 'object') {
            setExamVisibility(parsed);
            return;
          }
        } catch (_) {}
      }

      const res = await fetch(getApiUrl('/api/admin/config/exams'));
      if (res.ok) {
        const data = await res.json();
        if (data && data.success && data.visibility) {
          setExamVisibility(data.visibility);
          try {
            localStorage.setItem('cg_cached_exam_visibility_v1', JSON.stringify(data.visibility));
            localStorage.setItem('cg_cached_exam_visibility_time_v1', String(Date.now()));
          } catch (_) {}
        }
      }
    } catch (e) {
      console.error('[Fetch Exam Visibility Error]:', e);
    }
  };

  const getInitialInstalledVersion = (): string => {
    const stored = (localStorage.getItem('cg_device_app_version') || '').trim();
    if (!stored) return CURRENT_APP_VERSION;
    // Android preserves WebView localStorage across APK updates — never let an older cached version override the bundled version
    return isNewerVersion(CURRENT_APP_VERSION, stored) ? CURRENT_APP_VERSION : stored;
  };

  const [deviceAppVersion, setDeviceAppVersion] = useState<string>(getInitialInstalledVersion);
  const [appUpdateVersion, setAppUpdateVersion] = useState<string>(() => {
    return localStorage.getItem('cg_app_update_version') || '';
  });
  const [appUpdateUrl, setAppUpdateUrl] = useState<string>(() => {
    return localStorage.getItem('cg_app_update_url') || SUPABASE_APK_URL;
  });

  // Track latest state with refs to prevent stale closure issues in listeners
  const deviceAppVersionRef = useRef<string>(getInitialInstalledVersion());
  const deviceAppBuildRef = useRef<string>(
    localStorage.getItem('cg_device_app_build') || CURRENT_APP_BUILD
  );
  const appUpdateVersionRef = useRef<string>(
    localStorage.getItem('cg_app_update_version') || ''
  );
  const appUpdateFlagRef = useRef<boolean>(
    localStorage.getItem('cg_app_update_flag') === 'true'
  );

  const [appUpdateAvailable, setAppUpdateAvailable] = useState<boolean>(() => {
    const flag = localStorage.getItem('cg_app_update_flag') === 'true';
    const remoteVer = (localStorage.getItem('cg_app_update_version') || '').trim();
    const localVer = getInitialInstalledVersion();
    if (!flag || !remoteVer) return false;
    return isUpdateNeeded(remoteVer, localVer);
  });

  // Re-usable config applier that evaluates strictly whether remote version is newer than installed app version
  const applyAppUpdateConfig = (data: any) => {
    const flag = !!data?.appUpdateAvailable;
    const remoteVersion = (data?.appUpdateVersion || '').trim();
    const updateUrl = data?.appUpdateUrl || SUPABASE_APK_URL;

    appUpdateFlagRef.current = flag;
    appUpdateVersionRef.current = remoteVersion;

    setAppUpdateUrl(updateUrl);
    setAppUpdateVersion(remoteVersion);
    localStorage.setItem('cg_app_update_url', updateUrl);
    localStorage.setItem('cg_app_update_version', remoteVersion);
    localStorage.setItem('cg_app_update_flag', String(flag));

    // Update is only needed if flag is true AND remote version is strictly newer than installed version
    const installedVer = (deviceAppVersionRef.current || deviceAppVersion || CURRENT_APP_VERSION).trim();
    const effectiveInstalled = isNewerVersion(CURRENT_APP_VERSION, installedVer) ? CURRENT_APP_VERSION : installedVer;
    const isNeeded = flag && isUpdateNeeded(remoteVersion, effectiveInstalled);

    setAppUpdateAvailable(isNeeded);
    localStorage.setItem('cg_app_update_available', String(isNeeded));
  };

  // Query installed app version dynamically from native app package info
  useEffect(() => {
    let isMounted = true;
    const detectAppInfo = async () => {
      if (isCapacitorNative()) {
        try {
          const { App: CapApp } = await import('@capacitor/app');
          const info = await CapApp.getInfo();
          if (!isMounted) return;

          const nativeVer = (info.version || '').trim();
          const currentVer = isNewerVersion(CURRENT_APP_VERSION, nativeVer)
            ? CURRENT_APP_VERSION
            : (nativeVer || CURRENT_APP_VERSION);
          const currentBld = info.build || CURRENT_APP_BUILD;

          deviceAppVersionRef.current = currentVer;
          deviceAppBuildRef.current = currentBld;
          setDeviceAppVersion(currentVer);
          localStorage.setItem('cg_device_app_version', currentVer);
          localStorage.setItem('cg_device_app_build', currentBld);

          // Re-evaluate update requirement immediately with fresh version info
          const remoteVer = (appUpdateVersionRef.current || localStorage.getItem('cg_app_update_version') || '').trim();
          const flag = appUpdateFlagRef.current || localStorage.getItem('cg_app_update_flag') === 'true';
          const isNeeded = flag && isUpdateNeeded(remoteVer, currentVer);

          setAppUpdateAvailable(isNeeded);
          localStorage.setItem('cg_app_update_available', String(isNeeded));
        } catch (e) {
          console.warn('[Get App Info Warning]:', e);
        }
      }
    };
    detectAppInfo();
    return () => { isMounted = false; };
  }, []);

  const fetchAppUpdateConfig = async () => {
    try {
      if (isCapacitorNative()) {
        try {
          const { App: CapApp } = await import('@capacitor/app');
          const info = await CapApp.getInfo();
          const nativeVer = (info.version || '').trim();
          const resolvedVer = isNewerVersion(CURRENT_APP_VERSION, nativeVer)
            ? CURRENT_APP_VERSION
            : (nativeVer || CURRENT_APP_VERSION);
          deviceAppVersionRef.current = resolvedVer;
          setDeviceAppVersion(resolvedVer);
          localStorage.setItem('cg_device_app_version', resolvedVer);
          if (info.build) {
            deviceAppBuildRef.current = info.build;
            localStorage.setItem('cg_device_app_build', info.build);
          }
        } catch (_) {}
      }

      const lastBrandingFetch = Number(localStorage.getItem('cg_branding_fetched_at') || 0);
      if (Date.now() - lastBrandingFetch < 15 * 60 * 1000 && localStorage.getItem('cg_app_update_version') !== null) {
        return;
      }

      const res = await fetch(getApiUrl('/api/admin/config/branding'));
      if (res.ok) {
        const data = await res.json();
        applyAppUpdateConfig(data);
        try {
          localStorage.setItem('cg_branding_fetched_at', String(Date.now()));
        } catch (_) {}
      }
    } catch (_) {}
  };

  // Notifications Listener & Background Scheduler Setup
  useEffect(() => {
    let appStateListenerSub: any = null;

    const checkAndSubscribe = async () => {
      // 1. Ensure Notification Channel & Request Permissions
      await ensureNotificationChannel();
      await requestPushNotificationPermission();
      registerServiceWorker();

      // 2. Initialize Native Push (FCM) & Deep Link Action Listeners
      initNativePushNotifications(getApiUrl());

      // 3. Schedule 7-day rolling background motivational notifications in Android AlarmManager
      // These will ring and show banners even when the app is completely closed/killed!
      setupBackgroundMotivationalNotifications();

      // Setup App State listener: When user minimizes or leaves the app, ensure fresh background alarms are locked in
      if (isCapacitorNative()) {
        try {
          const { App: CapApp } = await import('@capacitor/app');
          appStateListenerSub = await CapApp.addListener('appStateChange', ({ isActive }) => {
            if (!isActive) {
              setupBackgroundMotivationalNotifications();
            }
          });
        } catch (_) {}
      }

      // Check if browser permission needs user gesture prompt
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default' && !isCapacitorNative()) {
        setNotificationPermissionNeeded(true);
      }

      const getReadIds = (): string[] => {
        try {
          const storedRead = localStorage.getItem('examprep_read_notifications');
          return storedRead ? JSON.parse(storedRead) : [];
        } catch {
          return [];
        }
      };

      const getDismissedToastIds = (): string[] => {
        try {
          const d = sessionStorage.getItem('cgguru_dismissed_toasts');
          return d ? JSON.parse(d) : [];
        } catch {
          return [];
        }
      };

      const processNotifications = (notifs: any[], _isLiveSnapshot: boolean = false) => {
        const todayStr = new Date().toISOString().split('T')[0];
        const currentReadIds = getReadIds();
        const dismissedToastIds = getDismissedToastIds();
        
        // Filter out expired job deadline notifications (deadline < today)
        const validNotifs = notifs.filter(n => {
          const lDate = n.lastDate || n.deadline || n.expiresAt;
          if (lDate && lDate < todayStr) return false;
          return true;
        });

        const unreadNotifs = validNotifs.filter(n => !currentReadIds.includes(n.id));
        setUnreadNotificationsCount(unreadNotifs.length);

        // Schedule future job deadline reminders in Android AlarmManager so alarms trigger when app is closed
        scheduleJobDeadlineNotifications(validNotifs);

        // Display In-App Floating Toast & System push for latest unread alert
        if (unreadNotifs.length > 0) {
          const topAlert = unreadNotifs[0];
          
          if (!dismissedToastIds.includes(topAlert.id)) {
            setLatestNotificationAlert(topAlert);

            // Trigger sound & push notification if not alerted yet in this session
            const alertedIds: string[] = (() => {
              try {
                const a = sessionStorage.getItem('cgguru_alerted_notifs');
                return a ? JSON.parse(a) : [];
              } catch { return []; }
            })();

            if (!alertedIds.includes(topAlert.id)) {
              // 1. Play sweet audio chime
              playNotificationChime();

              // 2. Vibrate phone if supported
              if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                try { navigator.vibrate([150, 75, 150]); } catch (_) {}
              }

              // 3. Trigger native status bar or browser push notification
              sendSystemPushNotification(
                topAlert.title || '🔔 CG Guru Alert',
                topAlert.message || 'New notification update',
                '/icon-192.png',
                topAlert.actionUrl || '/?tab=tests',
                topAlert.id
              );

              // 4. Record to alerted session list
              alertedIds.push(topAlert.id);
              sessionStorage.setItem('cgguru_alerted_notifs', JSON.stringify(alertedIds));
            }
          }
        } else {
          setLatestNotificationAlert(null);
        }
      };

      const fetchNotificationsApi = async () => {
        try {
          const res = await fetch(getApiUrl('/api/notifications'));
          if (res.ok) {
            const data = await res.json();
            if (data && Array.isArray(data.notifications)) {
              processNotifications(data.notifications, false);
            }
          }
        } catch (e) {}
      };

      // 1. Initial API fetch from CDN/shared-cached server endpoint (avoids direct Firestore listener reads)
      await fetchNotificationsApi();

      // 2. Gentle periodic refresh every 5 minutes only while tab/app is visible
      const pollInterval = setInterval(() => {
        if (typeof document === 'undefined' || document.visibilityState === 'visible') {
          fetchNotificationsApi();
        }
      }, 5 * 60 * 1000);

      return () => {
        clearInterval(pollInterval);
        if (appStateListenerSub && typeof appStateListenerSub.remove === 'function') {
          appStateListenerSub.remove();
        }
      };
    };

    let cleanupPromise = checkAndSubscribe();

    return () => {
      cleanupPromise.then(cleanup => cleanup && cleanup());
    };
  }, []);

  // Fetch initial configs once on mount (served via CDN/localStorage cache, no persistent Firestore listener)
  useEffect(() => {
    fetchCustomSyllabi(false);
    fetchTabVisibility();
    fetchExamVisibility();
    fetchAppUpdateConfig();
  }, []);

  // Refresh custom syllabi when entering syllabus or management tabs
  useEffect(() => {
    if (activeTab === 'syllabus' || activeTab === 'admin' || activeTab === 'staff') {
      fetchCustomSyllabi(true);
    }
  }, [activeTab]);

  // Ensure active exam is valid and visible for regular users
  useEffect(() => {
    if (exams.length === 0) return;
    const isUserAdminOrStaff = isAdmin || isStaff;
    if (!isUserAdminOrStaff && Object.keys(examVisibility).length > 0) {
      const isCurrentVisible = exams.some(ex => ex.id === activeExamId && examVisibility[ex.id] !== false);
      if (!isCurrentVisible) {
        const firstVisible = exams.find(ex => examVisibility[ex.id] !== false);
        if (firstVisible) {
          handleSelectExam(firstVisible.id);
        }
      }
    }
  }, [examVisibility, exams, activeExamId, isAdmin, isStaff]);

  // Fetch Global Ranking and Leaderboard when Profile tab is viewed
  useEffect(() => {
    if (activeTab === 'profile' && currentUser && !isGuest) {
      currentUser.getIdToken().then(async (token: string) => {
        try {
          const res = await fetch(getApiUrl('/api/user/ranking'), {
            headers: {
              'Authorization': `Bearer ${token}`
            }
          });
          if (res.ok) {
            const data = await res.json();
            setRankingData(data);
          }
        } catch (err) {
          console.warn('Failed to load ranking data:', err);
        }
      });
    }
  }, [activeTab, currentUser, isGuest]);

  // Helper to clear all session states and localStorage keys
  const getTodayKey = () => new Date().toISOString().split('T')[0];

  const getLocalReadArticles = (dateKey: string): string[] => {
    try {
      const parsed = JSON.parse(localStorage.getItem(`cg_read_articles_${dateKey}`) || '[]');
      return Array.isArray(parsed)
        ? parsed.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        : [];
    } catch {
      return [];
    }
  };

  const getLocalDailyTasks = (dateKey: string): DailyTasksState => {
    let qsSolved = 0;
    try {
      qsSolved = Math.max(0, Number(localStorage.getItem(`cg_qs_solved_${dateKey}`) || 0) || 0);
    } catch {}
    return {
      date: dateKey,
      qsSolved,
      completedTopic: Boolean(localStorage.getItem(`cg_topic_completed_${dateKey}`)),
      mockTestDone: Boolean(localStorage.getItem(`cg_mock_done_${dateKey}`)),
      revisedTopic: Boolean(localStorage.getItem(`cg_topic_revised_${dateKey}`)),
      readArticles: getLocalReadArticles(dateKey),
      bonusClaimed: Boolean(localStorage.getItem(`cg_daily_bonus_claimed_${dateKey}`))
    };
  };

  const persistDailyTasksToLocal = (state: DailyTasksState) => {
    const dateKey = state.date;
    try {
      if (state.qsSolved > 0) {
        localStorage.setItem(`cg_qs_solved_${dateKey}`, String(state.qsSolved));
      }
      if (state.completedTopic) {
        localStorage.setItem(`cg_topic_completed_${dateKey}`, 'true');
      }
      if (state.mockTestDone) {
        localStorage.setItem(`cg_mock_done_${dateKey}`, 'true');
      }
      if (state.revisedTopic) {
        localStorage.setItem(`cg_topic_revised_${dateKey}`, 'true');
      }
      if (state.bonusClaimed) {
        localStorage.setItem(`cg_daily_bonus_claimed_${dateKey}`, 'true');
      }
      localStorage.setItem(`cg_read_articles_${dateKey}`, JSON.stringify(state.readArticles));
    } catch {}
  };

  const extractServerDailyTasks = (data: any, dateKey: string): DailyTasksState => {
    const dt = (data && data.dailyTasks && typeof data.dailyTasks === 'object') ? data.dailyTasks : {};
    const legacyTasks = (data && data.completedTasksDate === dateKey && data.completedTasksToday && typeof data.completedTasksToday === 'object')
      ? data.completedTasksToday
      : {};
    const serverReadArticles =
      data && data.readArticlesDate === dateKey && Array.isArray(data.readArticlesToday)
        ? data.readArticlesToday.filter((t: unknown): t is string => typeof t === 'string' && t.trim().length > 0)
        : [];
    const dtQs = dt.qsSolvedDate === dateKey ? Math.max(0, Number(dt.qsSolvedCount) || 0) : 0;
    const legacyQs = Math.max(0, Number(legacyTasks.qsSolved) || 0);
    return {
      date: dateKey,
      qsSolved: Math.max(dtQs, legacyQs),
      completedTopic: dt.completedTopicDate === dateKey || Boolean(legacyTasks.completedTopic),
      mockTestDone: dt.mockTestDate === dateKey || Boolean(legacyTasks.mockTestDone),
      revisedTopic: dt.revisedTopicDate === dateKey || Boolean(legacyTasks.revisedTopic),
      readArticles: Array.from(new Set(serverReadArticles)),
      bonusClaimed: dt.bonusClaimedDate === dateKey || Boolean(legacyTasks.bonusClaimed)
    };
  };

  const mergeDailyTasksStates = (a: DailyTasksState, b: DailyTasksState, dateKey: string): DailyTasksState => {
    const left = a.date === dateKey ? a : { date: dateKey, qsSolved: 0, completedTopic: false, mockTestDone: false, revisedTopic: false, readArticles: [], bonusClaimed: false };
    const right = b.date === dateKey ? b : { date: dateKey, qsSolved: 0, completedTopic: false, mockTestDone: false, revisedTopic: false, readArticles: [], bonusClaimed: false };
    return {
      date: dateKey,
      qsSolved: Math.max(left.qsSolved || 0, right.qsSolved || 0),
      completedTopic: Boolean(left.completedTopic || right.completedTopic),
      mockTestDone: Boolean(left.mockTestDone || right.mockTestDone),
      revisedTopic: Boolean(left.revisedTopic || right.revisedTopic),
      readArticles: Array.from(new Set([...(left.readArticles || []), ...(right.readArticles || [])])),
      bonusClaimed: Boolean(left.bonusClaimed || right.bonusClaimed)
    };
  };

  const [dailyTasksState, setDailyTasksState] = useState<DailyTasksState>(() => getLocalDailyTasks(getTodayKey()));
  const [dailyTasksReady, setDailyTasksReady] = useState<boolean>(false);
  const dailyTasksSyncedUidRef = useRef<string | null>(null);
  const realtimeUserDocAppliedRef = useRef<string | null>(null);
  const dailyBonusAwardedRef = useRef<string | null>(null);

  const [readArticlesState, setReadArticlesState] = useState<{ date: string; titles: string[] }>(() => {
    const todayKey = getTodayKey();
    return { date: todayKey, titles: getLocalReadArticles(todayKey) };
  });

  const applyDailyTasksMerged = (incoming: DailyTasksState, dateKey: string) => {
    const local = getLocalDailyTasks(dateKey);
    const baseMerged = mergeDailyTasksStates(local, incoming, dateKey);
    persistDailyTasksToLocal(baseMerged);
    setReadArticlesState({ date: dateKey, titles: baseMerged.readArticles });
    setDailyTasksState(prev => {
      const next = mergeDailyTasksStates(prev, baseMerged, dateKey);
      persistDailyTasksToLocal(next);
      return next;
    });
    return baseMerged;
  };

  const buildDailyTasksApiPayload = (state: DailyTasksState, extraQsDelta?: number) => {
    const dateKey = state.date;
    const dailyTasksPayload: Record<string, any> = {};
    if (state.qsSolved > 0 || (extraQsDelta && extraQsDelta > 0)) {
      dailyTasksPayload.qsSolvedDate = dateKey;
      dailyTasksPayload.qsSolvedCount = state.qsSolved;
      if (extraQsDelta && extraQsDelta > 0) {
        dailyTasksPayload.qsSolvedDelta = extraQsDelta;
      }
    }
    if (state.completedTopic) dailyTasksPayload.completedTopicDate = dateKey;
    if (state.mockTestDone) dailyTasksPayload.mockTestDate = dateKey;
    if (state.revisedTopic) dailyTasksPayload.revisedTopicDate = dateKey;
    if (state.bonusClaimed) dailyTasksPayload.bonusClaimedDate = dateKey;

    const completedTasksTodayPayload: Record<string, any> = {};
    if (state.completedTopic) completedTasksTodayPayload.completedTopic = true;
    if (state.mockTestDone) completedTasksTodayPayload.mockTestDone = true;
    if (state.revisedTopic) completedTasksTodayPayload.revisedTopic = true;
    if (state.bonusClaimed) completedTasksTodayPayload.bonusClaimed = true;
    if (state.qsSolved > 0) completedTasksTodayPayload.qsSolved = state.qsSolved;

    const payload: Record<string, any> = {};
    if (Object.keys(dailyTasksPayload).length > 0) {
      payload.dailyTasks = dailyTasksPayload;
    }
    if (Object.keys(completedTasksTodayPayload).length > 0) {
      payload.completedTasksDate = dateKey;
      payload.completedTasksToday = completedTasksTodayPayload;
    }
    if (state.readArticles.length > 0) {
      payload.readArticlesDate = dateKey;
      payload.readArticlesToday = state.readArticles;
    }
    return payload;
  };

  const recordDailyTaskUpdate = async (patch: {
    qsSolvedDelta?: number;
    completedTopic?: boolean;
    mockTestDone?: boolean;
    revisedTopic?: boolean;
    readArticleTitle?: string;
    bonusClaimed?: boolean;
  }) => {
    const todayKey = getTodayKey();
    const localBefore = getLocalDailyTasks(todayKey);
    const qsDelta = Math.max(0, Math.trunc(patch.qsSolvedDelta || 0));
    const cleanArticle = (patch.readArticleTitle || '').trim();

    const optimistic: DailyTasksState = {
      date: todayKey,
      qsSolved: localBefore.qsSolved + qsDelta,
      completedTopic: localBefore.completedTopic || Boolean(patch.completedTopic),
      mockTestDone: localBefore.mockTestDone || Boolean(patch.mockTestDone),
      revisedTopic: localBefore.revisedTopic || Boolean(patch.revisedTopic),
      readArticles: cleanArticle
        ? Array.from(new Set([...localBefore.readArticles, cleanArticle]))
        : localBefore.readArticles,
      bonusClaimed: localBefore.bonusClaimed || Boolean(patch.bonusClaimed)
    };

    persistDailyTasksToLocal(optimistic);
    setReadArticlesState({ date: todayKey, titles: optimistic.readArticles });
    setDailyTasksState(prev => {
      const base = prev.date === todayKey ? prev : getLocalDailyTasks(todayKey);
      const next: DailyTasksState = {
        date: todayKey,
        qsSolved: Math.max(base.qsSolved + qsDelta, optimistic.qsSolved),
        completedTopic: base.completedTopic || optimistic.completedTopic,
        mockTestDone: base.mockTestDone || optimistic.mockTestDone,
        revisedTopic: base.revisedTopic || optimistic.revisedTopic,
        readArticles: Array.from(new Set([...base.readArticles, ...optimistic.readArticles])),
        bonusClaimed: base.bonusClaimed || optimistic.bonusClaimed
      };
      persistDailyTasksToLocal(next);
      return next;
    });

    if (!currentUser || isGuest) return;

    let committed: DailyTasksState | null = null;
    const firebase = (window as any).firebase;
    if (firebase && firebase.apps && firebase.apps.length > 0) {
      try {
        const db = firebase.firestore();
        const userRef = db.collection('users').doc(currentUser.uid);
        committed = await db.runTransaction(async (tx: any) => {
          const snap = await tx.get(userRef);
          const existing = snap.exists ? (snap.data() || {}) : {};
          const serverDaily = extractServerDailyTasks(existing, todayKey);
          const prevDailyObj = (existing.dailyTasks && typeof existing.dailyTasks === 'object') ? existing.dailyTasks : {};

          const nextQsSolved = Math.max(
            serverDaily.qsSolved + qsDelta,
            optimistic.qsSolved
          );
          const nextCompletedTopic = serverDaily.completedTopic || Boolean(patch.completedTopic);
          const nextMockTestDone = serverDaily.mockTestDone || Boolean(patch.mockTestDone);
          const nextRevisedTopic = serverDaily.revisedTopic || Boolean(patch.revisedTopic);
          const nextBonusClaimed = serverDaily.bonusClaimed || Boolean(patch.bonusClaimed);
          const nextReadArticles = cleanArticle
            ? Array.from(new Set([...serverDaily.readArticles, cleanArticle]))
            : Array.from(new Set([...serverDaily.readArticles, ...optimistic.readArticles]));

          const nextDailyField: Record<string, any> = { ...prevDailyObj };
          if (nextQsSolved > 0) {
            nextDailyField.qsSolvedDate = todayKey;
            nextDailyField.qsSolvedCount = nextQsSolved;
          }
          if (nextCompletedTopic) nextDailyField.completedTopicDate = todayKey;
          if (nextMockTestDone) nextDailyField.mockTestDate = todayKey;
          if (nextRevisedTopic) nextDailyField.revisedTopicDate = todayKey;
          if (nextBonusClaimed) nextDailyField.bonusClaimedDate = todayKey;

          const updatePayload: Record<string, any> = {
            dailyTasks: nextDailyField,
            completedTasksDate: todayKey,
            completedTasksToday: {
              qsSolved: nextQsSolved,
              completedTopic: nextCompletedTopic,
              mockTestDone: nextMockTestDone,
              revisedTopic: nextRevisedTopic,
              bonusClaimed: nextBonusClaimed
            },
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          };
          if (nextReadArticles.length > 0) {
            updatePayload.readArticlesDate = todayKey;
            updatePayload.readArticlesToday = nextReadArticles;
          }

          tx.set(userRef, updatePayload, { merge: true });

          return {
            date: todayKey,
            qsSolved: nextQsSolved,
            completedTopic: nextCompletedTopic,
            mockTestDone: nextMockTestDone,
            revisedTopic: nextRevisedTopic,
            readArticles: nextReadArticles,
            bonusClaimed: nextBonusClaimed
          } as DailyTasksState;
        });

        if (committed) {
          applyDailyTasksMerged(committed, todayKey);
        }
      } catch (err) {
        console.warn('[recordDailyTaskUpdate Transaction Error]:', err);
      }
    }

    if (!committed) {
      try {
        const token = await currentUser.getIdToken();
        const bodyPayload = buildDailyTasksApiPayload(optimistic, qsDelta);
        if (Object.keys(bodyPayload).length > 0) {
          await fetch(getApiUrl('/api/user/sync'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(bodyPayload)
          });
        }
      } catch (err) {
        console.warn('[recordDailyTaskUpdate API Sync Error]:', err);
      }
    }
  };

  const clearSessionStates = () => {
    setXp(0);
    setStreak(0);
    setStreakLastDate('');
    setSolvedMcqsCount(0);
    setTestHistory([]);
    setTypingResults([]);
    setTopicProgress({});
    setServerAnalytics(null);
    setRankingData(null);
    setShowFirstTimeExamSelector(false);
    setHasSelectedExamThisSession(false);
    setActiveExamId('cgv_master');
    setActiveTab('home');
    const todayKey = getTodayKey();
    setReadArticlesState({ date: todayKey, titles: [] });
    setDailyTasksState({
      date: todayKey,
      qsSolved: 0,
      completedTopic: false,
      mockTestDone: false,
      revisedTopic: false,
      readArticles: [],
      bonusClaimed: false
    });
    setDailyTasksReady(false);
    dailyTasksSyncedUidRef.current = null;
    realtimeUserDocAppliedRef.current = null;
    dailyBonusAwardedRef.current = null;

    const keysToRemove = [
      'examprep_points',
      'examprep_streak',
      'examprep_streak_last_date',
      'examprep_mcqsSolved',
      'examprep_testResults',
      'examprep_typingResults',
      'examprep_selectedExam',
      'userName',
      'cg_is_guest',
      'cg_active_tab',
      'cg_active_device_id',
      'cg_synced_device_id'
    ];
    keysToRemove.forEach(key => localStorage.removeItem(key));

    Object.keys(localStorage).forEach(key => {
      if (
        key.startsWith('cg_syllabus_progress_') ||
        key.startsWith('examprep_progress_') ||
        key.startsWith('cg_chat_history_') ||
        key.startsWith('cg_read_articles_') ||
        key.startsWith('cg_topic_completed_') ||
        key.startsWith('cg_topic_revised_') ||
        key.startsWith('cg_mock_done_') ||
        key.startsWith('cg_qs_solved_') ||
        key.startsWith('cg_daily_bonus_claimed_')
      ) {
        localStorage.removeItem(key);
      }
    });
  };

  // Auth Listener
  useEffect(() => {
    const firebase = (window as any).firebase;
    if (!firebase) {
      setIsGuest(true);
      return;
    }

    if (firebase.apps.length === 0) {
      try {
        firebase.initializeApp({
          apiKey: "AIzaSyC1zPetkyHD_07pr_ZIqLBE942NxIOJMxw",
          authDomain: "cg-guru.firebaseapp.com",
          projectId: "cg-guru",
          storageBucket: "cg-guru.firebasestorage.app",
          appId: "1:166390114183:web:397f8c629cebf14ec71522"
        });
      } catch (err) {
        console.error('Firebase initialization fallback error:', err);
      }
    }

    const unsubscribe = firebase.auth().onAuthStateChanged((user: any) => {
      if (user) {
        setCurrentUser(user);
        setIsGuest(false);
      } else {
        profileExamAppliedForUidRef.current = null;
        setCurrentUser(null);
        // Allow new users to freely explore the app without blocking auth modal
        setIsGuest(true);
        setAuthModalOpen(false);
      }
    });

    return () => unsubscribe();
  }, []);

  // Website & App Visitor Counter (Initial Visit + Live Heartbeat)
  const activeTabRef = useRef(activeTab);
  const currentUserRef = useRef(currentUser);
  const lastVisitorPingAtRef = useRef<number>(0);
  const hasTrackedVisitRef = useRef<boolean>(false);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const ping = (event: 'visit' | 'heartbeat') => {
      lastVisitorPingAtRef.current = Date.now();
      sendVisitorTrack({
        event,
        path: activeTabRef.current,
        currentUser: currentUserRef.current
      });
    };

    if (!hasTrackedVisitRef.current) {
      hasTrackedVisitRef.current = true;
      ping('visit');
    }

    const heartbeatTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        ping('heartbeat');
      }
    }, 600 * 1000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastVisitorPingAtRef.current >= 300 * 1000) {
        ping('heartbeat');
      }
    };

    const handlePageHide = () => {
      sendVisitorLeave(activeTabRef.current);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(heartbeatTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, []);

  const lastTrackedUidRef = useRef<string | null>(null);
  useEffect(() => {
    if (!hasTrackedVisitRef.current) return;
    const uid = currentUser?.uid || null;
    const uidChanged = uid !== lastTrackedUidRef.current;
    if (!uidChanged && Date.now() - lastVisitorPingAtRef.current < 120 * 1000) return;
    lastTrackedUidRef.current = uid;
    lastVisitorPingAtRef.current = Date.now();
    sendVisitorTrack({
      event: 'heartbeat',
      path: activeTab,
      currentUser
    });
  }, [activeTab, currentUser]);

  // Capacitor Native Integrations (StatusBar, SplashScreen, App BackButton)
  useEffect(() => {
    let isDisposed = false;
    let backButtonHandle: { remove: () => Promise<void> } | null = null;

    import('@capacitor/core').then(({ Capacitor }) => {
      if (isDisposed || !Capacitor.isNativePlatform()) return;
      Promise.all([
        import('@capacitor/status-bar'),
        import('@capacitor/splash-screen'),
        import('@capacitor/app')
      ]).then(async ([{ StatusBar, Style }, { SplashScreen }, { App: CapApp }]) => {
        if (isDisposed) return;

        // 1. Hide splash screen
        SplashScreen.hide().catch((err) => console.warn('SplashScreen hide err:', err));

        // 2. Set initial status bar styling
        const updateStatusBar = async () => {
          try {
            try {
              await StatusBar.setOverlaysWebView({ overlay: false });
            } catch (_) {}

            try {
              const info = await StatusBar.getInfo();
              const h = info && info.height > 0 ? info.height : 28;
              document.documentElement.style.setProperty('--app-status-bar-height', `${h}px`);
            } catch (_) {
              document.documentElement.style.setProperty('--app-status-bar-height', '28px');
            }

            const currentTheme = localStorage.getItem('cg_theme') || 'dark';
            const isDark = currentTheme === 'dark' || (currentTheme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
            await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
            await StatusBar.setBackgroundColor({ color: isDark ? '#121620' : '#ffffff' });
          } catch (err) {
            console.warn('StatusBar style err:', err);
          }
        };
        updateStatusBar();

        // 3. Setup hardware back button listener
        const handle = await CapApp.addListener('backButton', (data) => {
          if (typeof (window as any).onCapacitorBackButton === 'function') {
            (window as any).onCapacitorBackButton(data);
          }
        });
        if (isDisposed) {
          handle.remove().catch(() => {});
        } else {
          backButtonHandle = handle;
        }
      }).catch((err) => console.error('Capacitor plugins import error:', err));
    });

    return () => {
      isDisposed = true;
      if (backButtonHandle) {
        backButtonHandle.remove().catch(() => {});
      }
    };
  }, []);

  // Sync state values with back button handler to avoid React stale closures
  useEffect(() => {
    (window as any).onCapacitorBackButton = (data: any) => {
      if (aiModalOpen) {
        setAiModalOpen(false);
      } else if (notificationsModalOpen) {
        setNotificationsModalOpen(false);
      } else if (reportModalOpen) {
        setReportModalOpen(false);
      } else if (settingsModalOpen) {
        setSettingsModalOpen(false);
      } else if (paletteOpen) {
        setPaletteOpen(false);
      } else if (showFirstTimeExamSelector) {
        setShowFirstTimeExamSelector(false);
      } else if (authModalOpen) {
        setAuthModalOpen(false);
      } else {
        if (data.canGoBack) {
          window.history.back();
        } else {
          // If on home/main screen, exit gracefully or prompt, do not crash
          import('@capacitor/app').then(({ App: CapApp }) => CapApp.exitApp()).catch(() => {});
        }
      }
    };
  }, [
    aiModalOpen,
    notificationsModalOpen,
    reportModalOpen,
    settingsModalOpen,
    paletteOpen,
    showFirstTimeExamSelector,
    authModalOpen,
    isGuest,
    currentUser
  ]);

  // Listen to currentUser custom claims to check admin/staff state
  useEffect(() => {
    if (currentUser) {
      currentUser.getIdTokenResult(true).then((idTokenResult: any) => {
        setIsAdmin(!!idTokenResult.claims.admin);
        setIsStaff(!!idTokenResult.claims.staff);
        setStaffRoles(idTokenResult.claims.roles || []);
      }).catch((e: any) => {
        console.error('Error verifying token custom claims:', e);
        setIsAdmin(false);
        setIsStaff(false);
        setStaffRoles([]);
      });
    } else {
      setIsAdmin(false);
      setIsStaff(false);
      setStaffRoles([]);
    }
  }, [currentUser]);

  // Direct Firestore Sync helper for multi-device instant broadcast
  const syncUserDataDirectly = async (updateObj: Record<string, any>): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const firebase = (window as any).firebase;
      if (firebase && firebase.apps && firebase.apps.length > 0) {
        const db = firebase.firestore();
        await db.collection('users').doc(currentUser.uid).set({
          ...updateObj,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
        return true;
      }
    } catch (e) {
      console.warn('[syncUserDataDirectly Error]:', e);
    }
    return false;
  };

  // Real-time multi-device Firestore Synchronization Listener
  useEffect(() => {
    if (isGuest || !currentUser) return;

    let unsubscribeUserDoc: (() => void) | null = null;
    let unsubscribeTopicMastery: (() => void) | null = null;

    const setupRealtimeSync = () => {
      const firebase = (window as any).firebase;
      if (!firebase || !firebase.apps || firebase.apps.length === 0) return false;

      try {
        const db = firebase.firestore();

        // 1. Real-time User Profile & Progress Listener across all logged-in devices
        unsubscribeUserDoc = db.collection('users').doc(currentUser.uid).onSnapshot(
          (docSnap: any) => {
            if (docSnap && docSnap.exists) {
              const data = docSnap.data();
              if (data) {
                if (typeof data.points === 'number') {
                  setXp(data.points);
                  localStorage.setItem('examprep_points', String(data.points));
                }
                if (data.streak) {
                  if (typeof data.streak.count === 'number') {
                    setStreak(data.streak.count);
                    localStorage.setItem('examprep_streak', String(data.streak.count));
                  }
                  if (data.streak.lastDate) {
                    setStreakLastDate(data.streak.lastDate);
                    localStorage.setItem('examprep_streak_last_date', data.streak.lastDate);
                  }
                }
                if (typeof data.mcqsSolved === 'number') {
                  setSolvedMcqsCount(data.mcqsSolved);
                  localStorage.setItem('examprep_mcqsSolved', String(data.mcqsSolved));
                }
                if (Array.isArray(data.testResults)) {
                  setTestHistory(data.testResults);
                  localStorage.setItem('examprep_testResults', JSON.stringify(data.testResults));
                }
                if (Array.isArray(data.typingResults)) {
                  setTypingResults(data.typingResults);
                  localStorage.setItem('examprep_typingResults', JSON.stringify(data.typingResults));
                }
                if (Array.isArray(data.bookmarks)) {
                  setBookmarks(data.bookmarks);
                  localStorage.setItem('examprep_bookmarks', JSON.stringify(data.bookmarks));
                }
                if (data.selectedExam) {
                  setActiveExamId(data.selectedExam);
                  localStorage.setItem('examprep_selectedExam', data.selectedExam);
                  setShowFirstTimeExamSelector(false);
                }
                if (data.mobile) {
                  setUserMobile(data.mobile);
                  localStorage.setItem('examprep_userMobile', data.mobile);
                }
                let expiryStr: string | null = null;
                if (data.planExpiresAt) {
                  if (typeof data.planExpiresAt.toDate === 'function') {
                    expiryStr = data.planExpiresAt.toDate().toISOString();
                  } else if (data.planExpiresAt._seconds) {
                    expiryStr = new Date(data.planExpiresAt._seconds * 1000).toISOString();
                  } else if (typeof data.planExpiresAt === 'string') {
                    expiryStr = data.planExpiresAt;
                  }
                }
                if (data.plan === 'paid' || data.isPaid === true) {
                  setUserPlan(isPlanExpired(expiryStr) ? 'free' : 'paid', expiryStr);
                } else {
                  setUserPlan('free', null);
                }
                if (data.topicProgress && typeof data.topicProgress === 'object') {
                  setTopicProgress(prev => ({ ...prev, ...data.topicProgress }));
                }
                const todayKey = getTodayKey();
                realtimeUserDocAppliedRef.current = currentUser.uid;
                const serverDaily = extractServerDailyTasks(data, todayKey);
                applyDailyTasksMerged(serverDaily, todayKey);
                dailyTasksSyncedUidRef.current = currentUser.uid;
                setDailyTasksReady(true);
                if (Array.isArray(data.savedNews)) {
                  localStorage.setItem('cg_saved_articles', JSON.stringify(data.savedNews));
                }
                if (Array.isArray(data.savedJobs)) {
                  localStorage.setItem('cg_saved_jobs', JSON.stringify(data.savedJobs));
                }
                if (data.testProgress && typeof data.testProgress === 'object') {
                  localStorage.setItem('examprep_test_progress', JSON.stringify(data.testProgress));
                }
                if (data.appLanguage) {
                  setAppLanguage(data.appLanguage);
                  localStorage.setItem('cg_lang', data.appLanguage);
                }
                if (data.theme) {
                  setTheme(data.theme);
                  localStorage.setItem('cg_theme', data.theme);
                }

                if (data.activeDevices && typeof data.activeDevices === 'object') {
                  const currentDev = getCurrentDeviceInfo();
                  localStorage.setItem('cg_active_device_id', currentDev.deviceId);
                  localStorage.setItem('cg_synced_device_id', currentDev.deviceId);
                }
              }
            }
          },
          (err: any) => console.warn('[Realtime User Sync Listener Error]:', err)
        );

        // 2. Real-time Topic Mastery Listener across devices
        unsubscribeTopicMastery = db.collection('topic_mastery')
          .where('userId', '==', currentUser.uid)
          .onSnapshot(
            (snap: any) => {
              if (snap && !snap.empty) {
                setTopicProgress(prev => {
                  const updatedMap = { ...prev };
                  snap.docs.forEach((d: any) => {
                    const m = d.data();
                    if (m && m.topicId) {
                      const existing = updatedMap[m.topicId] || {};
                      const isDone = existing.status === 'Completed' || existing.status === 'Revised';
                      updatedMap[m.topicId] = {
                        ...existing,
                        topicId: m.topicId,
                        status: isDone ? existing.status : (m.status || existing.status || 'Not Started'),
                        notesRead: (m.notesReadCount || 0) > 0 || existing.notesRead,
                        mcqCompleted: (m.totalMcqsAttempted || 0) > 0 || existing.mcqCompleted,
                        videoWatched: (m.videosWatchedCount || 0) > 0 || existing.videoWatched,
                        accuracy: m.accuracy || existing.accuracy || 0,
                        revisionCount: Math.max(m.revisionCount || 0, existing.revisionCount || 0),
                        lastStudied: existing.lastStudied || (m.lastUpdated ? (typeof m.lastUpdated === 'string' ? m.lastUpdated : (m.lastUpdated.seconds ? new Date(m.lastUpdated.seconds * 1000).toISOString() : '')) : '')
                      };
                    }
                  });
                  return updatedMap;
                });
              }
            },
            (err: any) => console.warn('[Realtime Topic Mastery Listener Error]:', err)
          );

        return true;
      } catch (e) {
        console.warn('[Setup Realtime Sync Error]:', e);
        return false;
      }
    };

    if (!setupRealtimeSync()) {
      const timer = setTimeout(() => setupRealtimeSync(), 1500);
      return () => clearTimeout(timer);
    }

    return () => {
      if (unsubscribeUserDoc) unsubscribeUserDoc();
      if (unsubscribeTopicMastery) unsubscribeTopicMastery();
    };
  }, [currentUser, isGuest]);

  // Fetch / Sync stats on Auth or activeExam change
  useEffect(() => {
    if (isGuest || !currentUser) {
      if (isGuest) {
        // Guests always start with clean uncompleted syllabus progress
        Object.keys(localStorage).forEach(key => {
          if (key.startsWith('cg_syllabus_progress_') || key.startsWith('examprep_progress_')) {
            localStorage.removeItem(key);
          }
        });
        setTopicProgress({});
      } else {
        const localProgress = getProgressFromLocalStorage(activeExamId);
        setTopicProgress(localProgress.topicProgress);
      }
      // Reset server analytics
      setServerAnalytics(null);
      setUserPlan('free');
      return;
    }

    const loadUserProfileAndProgress = async () => {
      try {
        const token = await currentUser.getIdToken();
        const headers = { 'Authorization': `Bearer ${token}` };

        // 1. Fetch user data (scores, history, streaks)
        const profileRes = await fetch(getApiUrl('/api/user/data'), { headers });
        let profileData: any = {};
        if (profileRes.ok) {
          profileData = await profileRes.json();
          const hasLiveSnapshot = realtimeUserDocAppliedRef.current === currentUser.uid;
          if (!hasLiveSnapshot) {
            setXp(profileData.points || 0);
            setStreak(profileData.streak?.count || 0);
            setStreakLastDate(profileData.streak?.lastDate || '');
            setSolvedMcqsCount(profileData.mcqsSolved || 0);
            setTestHistory(profileData.testResults || []);
            setTypingResults(profileData.typingResults || []);
          }
          setUserMobile(profileData.mobile || '');
          const todayKey = getTodayKey();
          const serverDaily = extractServerDailyTasks(profileData, todayKey);
          const mergedDaily = applyDailyTasksMerged(serverDaily, todayKey);
          dailyTasksSyncedUidRef.current = currentUser.uid;
          setDailyTasksReady(true);

          const hasUnsyncedLocalDaily =
            mergedDaily.qsSolved > serverDaily.qsSolved ||
            (mergedDaily.completedTopic && !serverDaily.completedTopic) ||
            (mergedDaily.mockTestDone && !serverDaily.mockTestDone) ||
            (mergedDaily.revisedTopic && !serverDaily.revisedTopic) ||
            (mergedDaily.bonusClaimed && !serverDaily.bonusClaimed) ||
            mergedDaily.readArticles.length > serverDaily.readArticles.length;

          if (hasUnsyncedLocalDaily) {
            const syncPayload = buildDailyTasksApiPayload(mergedDaily);
            if (Object.keys(syncPayload).length > 0) {
              fetch(getApiUrl('/api/user/sync'), {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify(syncPayload)
              }).catch(err => console.warn('[Daily Tasks Sync] Failed:', err));
            }
          }
          if (profileData.topicProgress && typeof profileData.topicProgress === 'object') {
            setTopicProgress(prev => ({ ...profileData.topicProgress, ...prev }));
          }
          if (Array.isArray(profileData.bookmarks)) {
            setBookmarks(profileData.bookmarks);
          }
          if (Array.isArray(profileData.savedNews)) {
            localStorage.setItem('cg_saved_articles', JSON.stringify(profileData.savedNews));
          }
          if (Array.isArray(profileData.savedJobs)) {
            localStorage.setItem('cg_saved_jobs', JSON.stringify(profileData.savedJobs));
          }
          if (profileData.testProgress && typeof profileData.testProgress === 'object') {
            localStorage.setItem('examprep_test_progress', JSON.stringify(profileData.testProgress));
          }
          if (profileData.appLanguage) {
            setAppLanguage(profileData.appLanguage);
            localStorage.setItem('cg_lang', profileData.appLanguage);
          }
          if (profileData.theme) {
            setTheme(profileData.theme);
            localStorage.setItem('cg_theme', profileData.theme);
          }
          if (profileData.selectedExam) {
            if (profileExamAppliedForUidRef.current !== currentUser.uid) {
              profileExamAppliedForUidRef.current = currentUser.uid;
              setActiveExamId(profileData.selectedExam);
              localStorage.setItem('examprep_selectedExam', profileData.selectedExam);
              setShowFirstTimeExamSelector(false);
            }
          } else {
            if (profileExamAppliedForUidRef.current !== currentUser.uid && !hasSelectedExamThisSession) {
              profileExamAppliedForUidRef.current = currentUser.uid;
              setActiveExamId('cgv_master');
              localStorage.setItem('examprep_selectedExam', 'cgv_master');
              setShowFirstTimeExamSelector(false);
            }
          }
          let apiExpiryStr: string | null = null;
          if (profileData.planExpiresAt) {
            if (typeof profileData.planExpiresAt.toDate === 'function') {
              apiExpiryStr = profileData.planExpiresAt.toDate().toISOString();
            } else if (profileData.planExpiresAt._seconds) {
              apiExpiryStr = new Date(profileData.planExpiresAt._seconds * 1000).toISOString();
            } else if (typeof profileData.planExpiresAt === 'string') {
              apiExpiryStr = profileData.planExpiresAt;
            }
          }
          if (profileData.plan === 'paid' || profileData.isPaid === true) {
            setUserPlan(isPlanExpired(apiExpiryStr) ? 'free' : 'paid', apiExpiryStr);
          } else {
            setUserPlan('free', null);
          }
        }

        // Auto-sync display name, email, or default exam if missing from the server
        if (!profileData.displayName || !profileData.email || !profileData.selectedExam) {
          const syncBody: any = {
            displayName: currentUser.displayName || currentUser.email?.split('@')[0] || 'Aspirant',
            email: currentUser.email || '',
            selectedExam: profileData.selectedExam || 'cgv_master'
          };
          // If this is a new profile (empty database record), sync current local state as fallback
          if (profileData.points === undefined) {
            syncBody.points = xp;
            syncBody.mcqsSolved = solvedMcqsCount;
            syncBody.streak = { count: streak, lastDate: streakLastDate };
          }
          
          await fetch(getApiUrl('/api/user/sync'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(syncBody)
          }).catch(err => console.warn('[Auto Sync] Failed:', err));
        }

        // 2. Fetch study intelligence dashboard metrics
        const dashboardRes = await fetch(getApiUrl(`/api/study-intelligence/dashboard?examId=${activeExamId}`), { headers });
        if (dashboardRes.ok) {
          const data = await dashboardRes.json();
          setServerAnalytics(data);

          // Build topicProgress record from server masteries and spaced repetition schedules
          const topicProgressMap: Record<string, any> = {};

          // Seed all topics first
          activeExam.subjects.forEach(subject => {
            subject.chapters.forEach(chapter => {
              chapter.topics.forEach(topic => {
                topicProgressMap[topic.id] = {
                  topicId: topic.id,
                  status: 'Not Started',
                  notesRead: false,
                  mcqCompleted: false,
                  videoWatched: false,
                  accuracy: 0,
                  revisionCount: 0,
                  lastStudied: '',
                  nextRevisionDate: ''
                };
              });
            });
          });

          // Merge server masteries safely
          if (data.masteries && Array.isArray(data.masteries)) {
            data.masteries.forEach((m: any) => {
              if (topicProgressMap[m.topicId]) {
                const existing = topicProgress[m.topicId] || {};
                const isDone = existing.status === 'Completed' || existing.status === 'Revised';
                topicProgressMap[m.topicId] = {
                  ...topicProgressMap[m.topicId],
                  ...existing,
                  status: isDone ? existing.status : (m.status || existing.status || 'Not Started'),
                  notesRead: (m.notesReadCount || 0) > 0 || existing.notesRead,
                  mcqCompleted: (m.totalMcqsAttempted || 0) > 0 || existing.mcqCompleted,
                  videoWatched: (m.videosWatchedCount || 0) > 0 || existing.videoWatched,
                  accuracy: m.accuracy || existing.accuracy || 0,
                  revisionCount: Math.max(m.revisionCount || 0, existing.revisionCount || 0),
                  lastStudied: existing.lastStudied || (m.lastUpdated ? (typeof m.lastUpdated === 'string' ? m.lastUpdated : (m.lastUpdated.seconds ? new Date(m.lastUpdated.seconds * 1000).toISOString() : '')) : '')
                };
              }
            });
          }

          // Merge spaced repetition schedules
          if (data.spacedRepetitions && Array.isArray(data.spacedRepetitions)) {
            data.spacedRepetitions.forEach((sr: any) => {
              if (topicProgressMap[sr.topicId]) {
                topicProgressMap[sr.topicId] = {
                  ...topicProgressMap[sr.topicId],
                  nextRevisionDate: sr.nextRevisionDate ? (typeof sr.nextRevisionDate === 'string' ? sr.nextRevisionDate : (sr.nextRevisionDate.seconds ? new Date(sr.nextRevisionDate.seconds * 1000).toISOString() : '')) : ''
                };
              }
            });
          }

          setTopicProgress(prev => {
            const merged = { ...topicProgressMap, ...prev };
            saveProgressToLocalStorage({
              examId: activeExamId,
              streak: Math.round((data.metrics?.consistencyIndex || 50) / 10),
              lastActive: new Date().toISOString(),
              topicProgress: merged
            });
            return merged;
          });
        }
      } catch (err) {
        console.error('[Load Profile Error]:', err);
      }
    };

    loadUserProfileAndProgress();
  }, [currentUser, isGuest, activeExamId]);

  // Synchronize states to legacy localStorage keys whenever they change
  useEffect(() => {
    localStorage.setItem('examprep_selectedExam', activeExamId);
  }, [activeExamId]);

  useEffect(() => {
    localStorage.setItem('examprep_points', String(xp));
  }, [xp]);

  useEffect(() => {
    localStorage.setItem('examprep_streak', String(streak));
  }, [streak]);

  useEffect(() => {
    localStorage.setItem('examprep_streak_last_date', streakLastDate);
  }, [streakLastDate]);

  useEffect(() => {
    localStorage.setItem('examprep_mcqsSolved', String(solvedMcqsCount));
  }, [solvedMcqsCount]);

  useEffect(() => {
    localStorage.setItem('examprep_testResults', JSON.stringify(testHistory));
  }, [testHistory]);

  useEffect(() => {
    localStorage.setItem('examprep_typingResults', JSON.stringify(typingResults));
  }, [typingResults]);

  const shuffleArray = <T,>(array: T[]): T[] => {
    const arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  const shuffleQuestionOptions = (question: any): Question => {
    if (!question || !question.options || !Array.isArray(question.options) || question.options.length === 0) {
      return question;
    }
    const originalCorrectOption = question.options[question.correctIndex];
    const shuffledOptions = [...question.options];
    for (let i = shuffledOptions.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffledOptions[i], shuffledOptions[j]] = [shuffledOptions[j], shuffledOptions[i]];
    }
    const newCorrectIndex = shuffledOptions.indexOf(originalCorrectOption);
    return {
      ...question,
      options: shuffledOptions,
      correctIndex: newCorrectIndex >= 0 ? newCorrectIndex : question.correctIndex
    };
  };

  const handleStartLatestDailyQuiz = async () => {
    if (!currentUser && !isGuest) {
      setAuthModalOpen(true);
      return;
    }

    try {
      // Server sorts Daily Quizes by quizDate desc, then createdAt desc (index 0 = latest)
      const res = await fetch(getApiUrl('/api/tests?subject=Daily%20Quizes'));
      if (res.ok) {
        const dailyQuizzes: any[] = await res.json();
        if (Array.isArray(dailyQuizzes) && dailyQuizzes.length > 0) {
          const latestQuiz = dailyQuizzes[0];
          const detailRes = await fetch(getApiUrl(`/api/tests/${latestQuiz.id}`));
          if (detailRes.ok) {
            const detail = await detailRes.json();
            if (detail && Array.isArray(detail.questions) && detail.questions.length > 0) {
              const duration = detail.pattern?.durationMinutes || detail.durationMinutes || 15;
              startTestPractice(
                detail.questions,
                'quiz',
                detail.title || detail.subject || 'Daily Quiz',
                duration,
                detail.id || latestQuiz.id
              );
              return;
            }
          }
        }
      }
    } catch (err) {
      console.warn('[Latest Daily Quiz] Could not fetch latest daily quiz:', err);
    }

    // Fallback if no daily quiz is uploaded yet or request failed
    await handleStartRandomPractice('quiz');
  };

  const handleStartRandomPractice = async (modeType: 'quiz' | 'mock') => {
    if (!currentUser && !isGuest) {
      setAuthModalOpen(true);
      return;
    }

    try {
      // 1. Try to fetch available tests from server
      const res = await fetch(getApiUrl(`/api/tests?examId=${activeExamId}`));
      if (res.ok) {
        const allTests: any[] = await res.json();
        if (Array.isArray(allTests) && allTests.length > 0) {
          const matching = allTests.filter(t => 
            t.mode === modeType || (modeType === 'quiz' && t.mode !== 'mock')
          );
          if (matching.length > 0) {
            // Pick a random test from matching list
            const randomTest = matching[Math.floor(Math.random() * matching.length)];
            const detailRes = await fetch(getApiUrl(`/api/tests/${randomTest.id}`));
            if (detailRes.ok) {
              const detail = await detailRes.json();
              if (detail && Array.isArray(detail.questions) && detail.questions.length > 0) {
                const preparedQuestions = shuffleArray(detail.questions).map(q => shuffleQuestionOptions(q));
                const duration = detail.pattern?.durationMinutes || detail.durationMinutes || (modeType === 'mock' ? 120 : 15);
                startTestPractice(
                  preparedQuestions,
                  modeType,
                  detail.subject || (modeType === 'mock' ? `${activeExam?.name || 'Exam'} Full Mock Test` : 'Mixed Practice Quiz'),
                  duration,
                  `${modeType}_${randomTest.id}_${Date.now()}`
                );
                return;
              }
            }
          }
        }
      }
    } catch (err) {
      console.warn('[Random Practice] Could not fetch server test list:', err);
    }

    // 2. Check offline downloaded tests for random question pools
    try {
      const storedOffline = localStorage.getItem('examprep_offline_tests_v1');
      if (storedOffline) {
        const offlineMap = JSON.parse(storedOffline);
        const offlineList = Object.values(offlineMap).filter((t: any) => t && Array.isArray(t.questions) && t.questions.length > 0);
        if (offlineList.length > 0) {
          const matchingOffline = offlineList.filter((t: any) => t.mode === modeType);
          const pool = matchingOffline.length > 0 ? matchingOffline : offlineList;
          const randomOffline: any = pool[Math.floor(Math.random() * pool.length)];
          const preparedQuestions = shuffleArray(randomOffline.questions).map(q => shuffleQuestionOptions(q));
          startTestPractice(
            preparedQuestions,
            modeType,
            randomOffline.subject || 'Offline Practice Test',
            randomOffline.pattern?.durationMinutes || randomOffline.durationMinutes || (modeType === 'mock' ? 120 : 15),
            `${modeType}_offline_${Date.now()}`
          );
          return;
        }
      }
    } catch (e) {
      console.warn('[Random Practice] Error reading offline storage:', e);
    }

    // 3. Fallback: Generate a randomized, option-shuffled test from MOCK_QUESTIONS
    const preparedPool = shuffleArray(MOCK_QUESTIONS).map(q => shuffleQuestionOptions(q));
    const count = modeType === 'quiz' ? Math.min(10, preparedPool.length) : preparedPool.length;
    const finalQuestions = preparedPool.slice(0, count);

    startTestPractice(
      finalQuestions,
      modeType,
      modeType === 'mock' 
        ? `${activeExam?.name || 'CGPSC'} Full Mock Test` 
        : `Mixed Subject Quiz (${new Date().toLocaleDateString('hi-IN')})`,
      modeType === 'mock' ? 120 : 15,
      `${modeType}_random_${Date.now()}`
    );
  };

  // Handle study trigger navigation parameter and testId check on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const testId = params.get('testId');
    const pageParam = params.get('page');
    if (window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/')) {
      setActiveTab('admin');
      isMountTestChecked.current = true;
    } else if (testId) {
      setActiveTab('practice');
      const fetchAndStartTest = async () => {
        try {
          // 1. Built-in preset test IDs
          if (testId === 'cgpsc-daily-quiz' || testId === 'daily-quiz') {
            handleStartRandomPractice('quiz');
            return;
          }
          if (testId === 'cgpsc-mock-test' || testId === 'full-mock' || testId === 'mock') {
            handleStartRandomPractice('mock');
            return;
          }

          // 2. Check internal app offline storage first
          try {
            const rawOffline = localStorage.getItem('examprep_offline_tests_v1');
            if (rawOffline) {
              const offlineMap = JSON.parse(rawOffline);
              if (offlineMap[testId] && Array.isArray(offlineMap[testId].questions) && offlineMap[testId].questions.length > 0) {
                const offItem = offlineMap[testId];
                startTestPractice(
                  offItem.questions,
                  offItem.mode || 'quiz',
                  offItem.subject || 'Practice Test',
                  offItem.pattern?.durationMinutes || offItem.durationMinutes,
                  testId
                );
                return;
              }
            }
          } catch (_) {}

          // 3. Check shared tests cache
          try {
            const rawShared = localStorage.getItem('examprep_shared_tests_v1');
            if (rawShared) {
              const sharedMap = JSON.parse(rawShared);
              if (sharedMap[testId] && Array.isArray(sharedMap[testId].questions) && sharedMap[testId].questions.length > 0) {
                const sharedItem = sharedMap[testId];
                startTestPractice(
                  sharedItem.questions,
                  sharedItem.mode || 'quiz',
                  sharedItem.subject || 'Practice Test',
                  sharedItem.durationMinutes,
                  testId
                );
                return;
              }
            }
          } catch (_) {}

          // 4. Fetch from Server API
          const res = await fetch(getApiUrl(`/api/tests/${testId}`));
          if (res.ok) {
            const data = await res.json();
            if (data && Array.isArray(data.questions) && data.questions.length > 0) {
              startTestPractice(
                data.questions, 
                data.mode || 'quiz', 
                data.subject || 'Practice Test',
                data.pattern?.durationMinutes || data.durationMinutes,
                testId
              );
              return;
            }
          }

          // 5. Fallback: launch test with MOCK_QUESTIONS so test ALWAYS opens
          startTestPractice(MOCK_QUESTIONS, 'quiz', 'CGPSC Practice Test', 30, testId);
        } catch (e) {
          console.error('[URL Param Test Loader Error]:', e);
          startTestPractice(MOCK_QUESTIONS, 'quiz', 'CGPSC Practice Test', 30, testId);
        } finally {
          isMountTestChecked.current = true;
        }
      };
      fetchAndStartTest();
    } else {
      if (pageParam === 'syllabus' || params.get('notes') || params.get('topicId')) {
        setActiveTab('syllabus');
      }
      isMountTestChecked.current = true;
    }
  }, []);

  // Helper to record a study activity and update the daily study streak
  const recordStudyActivity = () => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const todayStr = `${yyyy}-${mm}-${dd}`;

    if (streakLastDate === todayStr) {
      return { streak, streakLastDate };
    }

    let newStreak = streak;
    if (!streakLastDate) {
      newStreak = 1;
    } else {
      const [ly, lm, ld] = streakLastDate.split('-').map(Number);
      const lastDate = new Date(ly, lm - 1, ld);
      const currentDate = new Date(yyyy, today.getMonth(), today.getDate());
      
      const diffTime = currentDate.getTime() - lastDate.getTime();
      const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

      if (diffDays === 1) {
        newStreak = streak + 1;
      } else if (diffDays > 1) {
        newStreak = 1;
      }
    }

    setStreak(newStreak);
    setStreakLastDate(todayStr);
    return { streak: newStreak, streakLastDate: todayStr };
  };

  // Check for daily streak decay on load
  useEffect(() => {
    if (streakLastDate) {
      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const dd = String(today.getDate()).padStart(2, '0');
      const todayStr = `${yyyy}-${mm}-${dd}`;

      if (streakLastDate !== todayStr) {
        const [ly, lm, ld] = streakLastDate.split('-').map(Number);
        const lastDate = new Date(ly, lm - 1, ld);
        const currentDate = new Date(yyyy, today.getMonth(), today.getDate());
        
        const diffTime = currentDate.getTime() - lastDate.getTime();
        const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

        if (diffDays > 1) {
          setStreak(0);
        }
      }
    }
  }, [streakLastDate]);

  const onToggleActivity = async (topicId: string, activityType: 'notesRead' | 'mcqCompleted' | 'videoWatched' | 'all') => {
    if (!currentUser || isGuest) {
      setAuthModalOpen(true);
      return;
    }

    const { streak: currentStreakVal } = recordStudyActivity();
    const prevTopic = topicProgress[topicId] || { status: 'Not Started', notesRead: false, mcqCompleted: false, videoWatched: false };
    const prevAllCompleted = Boolean(prevTopic.notesRead && prevTopic.mcqCompleted && prevTopic.videoWatched);
    const nextNotesRead = activityType === 'all' ? !prevAllCompleted : activityType === 'notesRead' ? !prevTopic.notesRead : Boolean(prevTopic.notesRead);
    const nextMcqCompleted = activityType === 'all' ? !prevAllCompleted : activityType === 'mcqCompleted' ? !prevTopic.mcqCompleted : Boolean(prevTopic.mcqCompleted);
    const nextVideoWatched = activityType === 'all' ? !prevAllCompleted : activityType === 'videoWatched' ? !prevTopic.videoWatched : Boolean(prevTopic.videoWatched);
    const shouldMarkDailyTopicCompleted =
      (nextNotesRead && nextMcqCompleted && nextVideoWatched) ||
      (!prevTopic.notesRead && nextNotesRead) ||
      (!prevTopic.mcqCompleted && nextMcqCompleted);
    if (shouldMarkDailyTopicCompleted) {
      recordDailyTaskUpdate({ completedTopic: true });
    }
    setTopicProgress(prev => {
      const current = prev[topicId] || {
        topicId,
        status: 'Not Started',
        notesRead: false,
        mcqCompleted: false,
        videoWatched: false,
        accuracy: 0,
        revisionCount: 0,
        lastStudied: '',
        nextRevisionDate: ''
      };

      const currentlyCompleted = Boolean(current.notesRead && current.mcqCompleted && current.videoWatched);
      const targetAll = !currentlyCompleted;

      const updated = activityType === 'all'
        ? {
            ...current,
            notesRead: targetAll,
            mcqCompleted: targetAll,
            videoWatched: targetAll,
            lastStudied: new Date().toISOString()
          }
        : {
            ...current,
            [activityType]: !current[activityType],
            lastStudied: new Date().toISOString()
          };

      // Determine new status
      const { notesRead, mcqCompleted, videoWatched } = updated;
      if (notesRead && mcqCompleted && videoWatched) {
        updated.status = 'Completed';
      } else if (notesRead || mcqCompleted || videoWatched) {
        if (current.status !== 'Revised') {
          updated.status = 'In Progress';
        }
      } else {
        updated.status = 'Not Started';
      }

      const nextState = { ...prev, [topicId]: updated };

      // Save to localStorage
      saveProgressToLocalStorage({
        examId: activeExamId,
        streak: currentStreakVal,
        lastActive: new Date().toISOString(),
        topicProgress: nextState
      });

      // Async sync to server if logged in
      if (currentUser) {
        syncUserDataDirectly({ topicProgress: nextState });
        currentUser.getIdToken().then(async (token: string) => {
          try {
            let subjectId = '';
            activeExam.subjects.forEach((sub: any) => {
              sub.chapters.forEach((chap: any) => {
                if (chap.topics.some((t: any) => t.id === topicId)) {
                  subjectId = sub.id;
                }
              });
            });

            const eventTypes: ('read_notes' | 'watch_video')[] = [];
            if (activityType === 'all') {
              if (!current.notesRead && updated.notesRead) eventTypes.push('read_notes');
              if (!current.videoWatched && updated.videoWatched) eventTypes.push('watch_video');
            } else if (activityType === 'notesRead') {
              eventTypes.push('read_notes');
            } else if (activityType === 'videoWatched') {
              eventTypes.push('watch_video');
            }

            await Promise.all(eventTypes.map((serverActivityType) =>
              fetch(getApiUrl('/api/study-intelligence/log-event'), {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({
                  examId: activeExamId,
                  activityType: serverActivityType,
                  subjectId: subjectId || 'general-gk',
                  topicId,
                  timeSpentSeconds: 60
                })
              })
            ));
          } catch (err) {
            console.warn('Failed to sync study event to server:', err);
          }
        });
      }

      return nextState;
    });
  };

  const onMarkRevised = async (topicId: string) => {
    if (!currentUser || isGuest) {
      setAuthModalOpen(true);
      return;
    }

    const { streak: currentStreakVal } = recordStudyActivity();
    recordDailyTaskUpdate({ completedTopic: true, revisedTopic: true });

    setTopicProgress(prev => {
      const current = prev[topicId] || {
        topicId,
        status: 'Not Started',
        notesRead: false,
        mcqCompleted: false,
        videoWatched: false,
        accuracy: 0,
        revisionCount: 0,
        lastStudied: '',
        nextRevisionDate: ''
      };

      const updated = {
        ...current,
        status: 'Revised' as const,
        revisionCount: (current.revisionCount || 0) + 1,
        lastStudied: new Date().toISOString(),
        nextRevisionDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString()
      };

      const nextState = { ...prev, [topicId]: updated };

      // Save to localStorage
      saveProgressToLocalStorage({
        examId: activeExamId,
        streak: currentStreakVal,
        lastActive: new Date().toISOString(),
        topicProgress: nextState
      });

      // Async sync to server if logged in
      if (currentUser) {
        syncUserDataDirectly({ topicProgress: nextState });
        currentUser.getIdToken().then(async (token: string) => {
          try {
            let subjectId = '';
            activeExam.subjects.forEach((sub: any) => {
              sub.chapters.forEach((chap: any) => {
                if (chap.topics.some((t: any) => t.id === topicId)) {
                  subjectId = sub.id;
                }
              });
            });

            await fetch(getApiUrl('/api/study-intelligence/log-revision'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
              },
              body: JSON.stringify({
                topicId,
                subjectId: subjectId || 'general-gk',
                recentAccuracy: current.accuracy || 80
              })
            });
          } catch (err) {
            console.warn('Failed to sync revision to server:', err);
          }
        });
      }

      return nextState;
    });
  };

  // Timer loop for active quiz
  useEffect(() => {
    if (sessionCompleted || !isTestActive) return;
    const interval = setInterval(() => {
      setElapsedTime(prev => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [sessionCompleted, isTestActive]);

  // Auto-submit when test duration expires (only for mock mode)
  useEffect(() => {
    if (isTestActive && (mode === 'mock' || mode === 'pyq') && !sessionCompleted && elapsedTime >= testDuration) {
      handleFinishSession();
    }
  }, [elapsedTime, isTestActive, mode, sessionCompleted, testDuration]);

  // Visited palette tracker
  useEffect(() => {
    if (visited.length > currentIndex) {
      const newVisited = [...visited];
      newVisited[currentIndex] = true;
      setVisited(newVisited);
    }
  }, [currentIndex, visited.length]);

  // Lock body scroll when workspace is active (testing)
  useEffect(() => {
    const isWActive = isTestActive && rulesAccepted;
    if (isWActive) {
      document.body.style.overflow = 'hidden';
      document.body.style.height = '100dvh';
      document.documentElement.style.overflow = 'hidden';
      document.documentElement.style.height = '100dvh';
    } else {
      document.body.style.overflow = '';
      document.body.style.height = '';
      document.documentElement.style.overflow = '';
      document.documentElement.style.height = '';
    }
    return () => {
      document.body.style.overflow = '';
      document.body.style.height = '';
      document.documentElement.style.overflow = '';
      document.documentElement.style.height = '';
    };
  }, [isTestActive, rulesAccepted]);

  // Select option handler
  const handleSelectOption = (optIdx: number) => {
    if (sessionCompleted) return;
    if (feedbackEnabled && answers[currentIndex] !== null) return;

    // Check Free user daily MCQ limit (30 MCQs/day)
    if (userPlan !== 'paid' && answers[currentIndex] === null && optIdx !== null) {
      if (!canSolveMcq(userPlan)) {
        setUpgradeModalReason('mcq_limit');
        setUpgradeModalOpen(true);
        return;
      }
      incrementDailyMcqs(1);
    }

    const newAnswers = [...answers];
    if (newAnswers[currentIndex] === optIdx) {
      newAnswers[currentIndex] = null; // Toggle selection off
    } else {
      newAnswers[currentIndex] = optIdx;
    }
    setAnswers(newAnswers);

    if (activeTestId) {
      saveTestProgress(activeTestId, newAnswers, false);
    }
  };

  const handleReportQuestion = (question: Question) => {
    if (!currentUser || isGuest) {
      setAuthModalOpen(true);
      return;
    }

    setReportingQuestion(question);
    setReportReason('');
    setReportModalOpen(true);
  };

  const handleReportQuestionSubmit = async () => {
    if (!reportingQuestion || !reportReason.trim()) return;
    setSubmittingReport(true);
    try {
      const token = currentUser ? await currentUser.getIdToken() : '';
      const headers: HeadersInit = { 'Content-Type': 'application/json' };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetch(getApiUrl('/api/user/report'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          question: reportingQuestion,
          reason: reportReason
        })
      });

      if (!res.ok) {
        throw new Error('Failed to submit question report.');
      }

      alert(appLanguage === 'hi' ? 'रिपोर्ट सफलतापूर्वक दर्ज कर ली गई है।' : 'Question reported successfully.');
      setReportModalOpen(false);
      setReportReason('');
      setReportingQuestion(null);
    } catch (err: any) {
      alert(err.message || 'Error submitting report.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleToggleBookmark = (question: Question) => {
    setBookmarks(prev => {
      const exists = prev.some(q => q.question === question.question || (question.id && q.id === question.id));
      const updated = exists 
        ? prev.filter(q => q.question !== question.question && (!question.id || q.id !== question.id))
        : [...prev, question];
      localStorage.setItem('examprep_bookmarks', JSON.stringify(updated));
      if (currentUser) {
        syncUserDataDirectly({ bookmarks: updated });
      }
      return updated;
    });
  };

  const handleToggleReview = () => {
    if (sessionCompleted) return;
    const newMarked = [...markedForReview];
    newMarked[currentIndex] = !newMarked[currentIndex];
    setMarkedForReview(newMarked);
  };


  // Launch test session helper
  const startTestPractice = (
    testQuestions: Question[],
    testMode: 'quiz' | 'mock' | 'pyq',
    subject: string,
    durationMinutes?: number,
    testId?: string
  ) => {
    if (!currentUser && !isGuest) {
      setAuthModalOpen(true);
      return;
    }

    // Check Free user daily limits
    if (userPlan !== 'paid') {
      if (testMode === 'mock' && !canTakeMockTest(userPlan)) {
        setUpgradeModalReason('mock_limit');
        setUpgradeModalOpen(true);
        return;
      }
      if (!canSolveMcq(userPlan)) {
        setUpgradeModalReason('mcq_limit');
        setUpgradeModalOpen(true);
        return;
      }
    }

    if (userPlan !== 'paid' && testMode === 'mock') {
      incrementDailyMockTests();
    }

    const effectiveTestId = testId || `test_${testMode}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    setActiveTestId(effectiveTestId);
    setQuestions(testQuestions);
    setMode(testMode);
    setSubjectName(subject);
    setCurrentIndex(0);

    // Cache test data so anyone opening a shared link can start it
    try {
      const rawShared = localStorage.getItem('examprep_shared_tests_v1');
      const sharedMap = rawShared ? JSON.parse(rawShared) : {};
      sharedMap[effectiveTestId] = {
        id: effectiveTestId,
        questions: testQuestions,
        mode: testMode,
        subject: subject,
        durationMinutes: durationMinutes
      };
      localStorage.setItem('examprep_shared_tests_v1', JSON.stringify(sharedMap));
    } catch (_) {}

    // Load saved progress if resuming
    let initialAnswers = Array(testQuestions.length).fill(null);
    if (testId) {
      try {
        const stored = localStorage.getItem('examprep_test_progress');
        if (stored) {
          const progressMap = JSON.parse(stored);
          const saved = progressMap[testId];
          if (saved && !saved.completed && Array.isArray(saved.answers)) {
            if (saved.answers.length === testQuestions.length) {
              initialAnswers = saved.answers;
            }
          }
        }
      } catch (e) {
        console.error('[startTestPractice] Error loading saved progress:', e);
      }
    }
    setAnswers(initialAnswers);
    setMarkedForReview(Array(testQuestions.length).fill(false));
    setVisited(Array(testQuestions.length).fill(false));
    setElapsedTime(0);

    // Calculate dynamic test duration in seconds
    let durationSeconds = 30 * 60; // default 30 mins
    if (durationMinutes && durationMinutes > 0) {
      if (testQuestions.length <= 25 && durationMinutes >= 60) {
        durationSeconds = (testQuestions.length <= 10 ? 15 : Math.round(testQuestions.length * 1.5)) * 60;
      } else {
        durationSeconds = durationMinutes * 60;
      }
    } else if (testMode === 'quiz') {
      durationSeconds = (testQuestions.length <= 10 ? 15 : Math.round(testQuestions.length * 1.5)) * 60;
    } else if (testMode === 'mock' || testMode === 'pyq') {
      durationSeconds = testQuestions.length <= 25 
        ? (testQuestions.length <= 10 ? 15 : Math.round(testQuestions.length * 1.5)) * 60 
        : 120 * 60;
    }
    setTestDuration(durationSeconds);

    setSessionCompleted(false);
    setIsTestActive(true);
    setFeedbackEnabled(false);
    setRulesAccepted(true);
    setIsReviewMode(false);
  };

  const reviewSessionRef = useRef<number>(0);

  // Review completed test helper
  const startTestReview = (
    savedQuestions: Question[],
    savedAnswers: (number | null)[],
    subject: string,
    testMode: 'quiz' | 'mock' | 'pyq',
    testId?: string,
    historyIndex?: number
  ) => {
    const sessionToken = ++reviewSessionRef.current;
    setQuestions(savedQuestions);
    setMode(testMode);
    setSubjectName(subject);
    setCurrentIndex(0);
    setAnswers(savedAnswers);
    setMarkedForReview(Array(savedQuestions.length).fill(false));
    setVisited(Array(savedQuestions.length).fill(true));
    setElapsedTime(0);
    setSessionCompleted(false);
    setFeedbackEnabled(true);
    setIsTestActive(true);
    setRulesAccepted(true);
    setIsReviewMode(true);

    // Recover stripped structured fields (qType, assertion, reason, columnI/II, statements, untruncated text) for saved tests
    const needsHydration = savedQuestions.some(
      (q) =>
        (!q.qType || q.qType === 'standard') &&
        !q.assertion &&
        !q.reason &&
        !(q.columnI && q.columnI.length > 0) &&
        !(q.statements && q.statements.length > 0)
    ) || savedQuestions.some((q) => (q.question || '').length >= 995);

    if (needsHydration && savedQuestions.length > 0) {
      fetch(getApiUrl('/api/tests/hydrate-questions'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ testId: testId || '', questions: savedQuestions })
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && data.hydrated && Array.isArray(data.questions) && data.questions.length === savedQuestions.length) {
            if (reviewSessionRef.current === sessionToken) {
              setQuestions(data.questions);
            }
            if (typeof historyIndex === 'number') {
              setTestHistory((prev) =>
                prev.map((item, idx) => (idx === historyIndex ? { ...item, questions: data.questions } : item))
              );
            }
          }
        })
        .catch((err) => {
          console.warn('[startTestReview Hydrate Error]:', err);
        });
    }
  };

  // Finish practice session and sync detailed analytics
  const handleFinishSession = async () => {
    setSessionCompleted(true);

    if (feedbackEnabled || isReviewMode) {
      return;
    }

    const { streak: currentStreakVal, streakLastDate: currentStreakDate } = recordStudyActivity();

    const correctCount = answers.filter((ans, idx) => ans !== null && ans === questions[idx].correctIndex).length;
    const wrongCount = answers.filter((ans, idx) => ans !== null && ans !== questions[idx].correctIndex).length;
    const skippedCount = questions.length - answers.filter(ans => ans !== null).length;

    const gainedXp = correctCount * 1 - wrongCount * 0.25;
    const newXp = Math.max(0, Math.round((xp + gainedXp) * 100) / 100);
    setXp(newXp);

    const newMcqsSolved = solvedMcqsCount + questions.length;
    setSolvedMcqsCount(newMcqsSolved);

    const attempted = correctCount + wrongCount;
    recordDailyTaskUpdate({
      qsSolvedDelta: attempted,
      mockTestDone: mode === 'mock'
    });

    const newRecord = {
      testId: activeTestId,
      subject: subjectName,
      exam: activeExamId,
      mode: mode,
      correct: correctCount,
      wrong: wrongCount,
      skipped: skippedCount,
      percent: Math.round((correctCount / questions.length) * 100),
      timestamp: new Date().toISOString(),
      questions: questions,
      userAnswers: answers
    };

    const newHistory = [newRecord, ...testHistory];
    setTestHistory(newHistory);

    if (activeTestId) {
      saveTestProgress(activeTestId, answers, true);
    }

    // Sync to Express REST database if authenticated user is logged in (single validated write; triggers onSnapshot across devices)
    if (currentUser) {
      try {
        const token = await currentUser.getIdToken();
        const headers = {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        };

        // 1. Sync statistics (also invalidates ranking/leaderboard caches on server)
        const syncRes = await fetch(getApiUrl('/api/user/sync'), {
          method: 'POST',
          headers,
          body: JSON.stringify({
            points: newXp,
            mcqsSolved: newMcqsSolved,
            testResults: newHistory,
            streak: {
              count: currentStreakVal,
              lastDate: currentStreakDate
            },
            displayName: currentUser?.displayName || 'Aspirant',
            email: currentUser?.email || ''
          })
        });
        if (!syncRes.ok) {
          syncUserDataDirectly({
            points: newXp,
            mcqsSolved: newMcqsSolved,
            testResults: newHistory,
            streak: { count: currentStreakVal, lastDate: currentStreakDate }
          });
        }

        // 2. Log MCQ attempts to server database to train AI coach (concurrent + syllabus matched)
        const findQuestionSyllabusMeta = (q: any) => {
          const qSub = String(q.subject || '').toLowerCase();
          const matchedSubject = activeExam?.subjects?.find((s: any) =>
            s.id?.toLowerCase() === qSub || s.name?.toLowerCase() === qSub || qSub.includes(String(s.name || '').toLowerCase())
          ) || activeExam?.subjects?.[0];

          const topicKey = q.topicId || q.topic;
          let resolvedTopicId = topicKey || 'general-gk';
          if (topicKey && activeExam?.subjects) {
            const lowerTopic = String(topicKey).toLowerCase();
            for (const sub of activeExam.subjects) {
              for (const chap of sub.chapters || []) {
                const found = (chap.topics || []).find((t: any) =>
                  t.id === topicKey || t.name?.toLowerCase() === lowerTopic || t.nameHi?.toLowerCase() === lowerTopic
                );
                if (found) {
                  resolvedTopicId = found.id;
                  break;
                }
              }
            }
          }
          return {
            subjectId: matchedSubject?.id || 'cgpsc_cg_gk',
            topicId: resolvedTopicId
          };
        };

        const avgResponseMs = Math.max(1000, Math.round((elapsedTime * 1000) / Math.max(questions.length, 1)));
        const batchAttempts = questions.map((q, i) => {
          const meta = findQuestionSyllabusMeta(q);
          return {
            examId: activeExamId,
            subjectId: meta.subjectId,
            topicId: meta.topicId,
            questionId: q.id || `q_${i}`,
            difficulty: q.difficulty || 'medium',
            answerSelected: answers[i],
            correctIndex: q.correctIndex,
            isCorrect: answers[i] === q.correctIndex,
            responseTimeMs: avgResponseMs,
            attemptCount: 1
          };
        });

        await fetch(getApiUrl('/api/study-intelligence/log-mcq-attempts-batch'), {
          method: 'POST',
          headers,
          body: JSON.stringify({ attempts: batchAttempts })
        });

        // 3. Reload dashboard recommendations
        const res = await fetch(getApiUrl(`/api/study-intelligence/dashboard?examId=${activeExamId}`), { headers });
        if (res.ok) {
          const data = await res.json();
          setServerAnalytics(data);
        }
      } catch (err) {
        console.warn('Sync failed:', err);
      }
    }
  };

  const saveTypingResults = async (
    netWpm: number,
    grossWpm: number,
    accuracy: number,
    correctChars: number,
    incorrectChars: number,
    language: string,
    duration: number,
    topicId: string,
    topicTitle: string
  ) => {
    const newResult = {
      date: new Date().toISOString(),
      topicId,
      topicTitle,
      language,
      duration,
      netWpm,
      grossWpm,
      accuracy,
      correctChars,
      incorrectChars
    };

    const newHistory = [...typingResults, newResult].slice(-100);
    setTypingResults(newHistory);

    if (currentUser) {
      try {
        const token = await currentUser.getIdToken();
        const headers = {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        };

        // 1. Client-side Firestore direct update (avoid duplicate server write if this succeeds)
        let savedDirectly = false;
        const firebase = (window as any).firebase;
        if (firebase && firebase.apps && firebase.apps.length > 0) {
          try {
            await firebase.firestore().collection('users').doc(currentUser.uid).set({
              typingResults: newHistory,
              updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
            savedDirectly = true;
          } catch (fsErr) {
            console.warn('[Firestore Direct Save typingResults Failed]:', fsErr);
          }
        }

        // 2. Fallback to express server API only if direct write failed/unavailable
        if (!savedDirectly) {
          await fetch(getApiUrl('/api/user/sync'), {
            method: 'POST',
            headers,
            body: JSON.stringify({
              typingResults: newHistory
            })
          });
        }
      } catch (err) {
        console.error('[Save Typing Results Error]:', err);
      }
    }
  };

  const handleSelectExam = (examId: string) => {
    setActiveExamId(examId);
    localStorage.setItem('examprep_selectedExam', examId);
    // Direct multi-device broadcast; fall back to server API only if direct write fails
    syncUserDataDirectly({ selectedExam: examId }).then((savedDirectly) => {
      if (!savedDirectly && currentUser) {
        currentUser.getIdToken().then((token: string) => {
          fetch(getApiUrl('/api/user/sync'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify({ selectedExam: examId })
          }).catch(err => console.warn('Exam sync failed', err));
        });
      }
    });
  };

  const handleFirstTimeSelectExam = (examId: string) => {
    setHasSelectedExamThisSession(true);
    handleSelectExam(examId);
    setShowFirstTimeExamSelector(false);
  };

  const handleLogout = async () => {
    const firebase = (window as any).firebase;
    if (firebase) {
      try {
        const user = firebase.auth().currentUser;
        if (user) {
          try {
            const token = await user.getIdToken();
            const devInfo = getCurrentDeviceInfo();
            await fetch(getApiUrl('/api/user/session/logout'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
              },
              body: JSON.stringify({
                deviceId: devInfo.deviceId,
                deviceType: devInfo.deviceType
              })
            }).catch(() => {});
          } catch (_) {}
        }
        await firebase.auth().signOut();
        clearSessionStates();
        setIsGuest(true);
        setAuthModalOpen(false);
      } catch (e) {
        console.error('Sign out error', e);
      }
    }
  };

  const handleUploadAvatar = async (file: File): Promise<string> => {
    if (!currentUser) {
      throw new Error('Please sign in to upload your profile photo.');
    }
    const token = await currentUser.getIdToken();
    const formData = new FormData();
    formData.append('avatar', file);

    const res = await fetch(getApiUrl('/api/user/upload-avatar'), {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`
      },
      body: formData
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.photoURL) {
      throw new Error(data.error || 'Failed to upload profile photo.');
    }

    try {
      if (typeof currentUser.updateProfile === 'function') {
        await currentUser.updateProfile({ photoURL: data.photoURL });
      }
      setCurrentUser({ ...currentUser, photoURL: data.photoURL });
    } catch (_) {}

    return data.photoURL;
  };

  const handleClearProgress = () => {
    localStorage.clear();
    setXp(0);
    setStreak(0);
    setSolvedMcqsCount(0);
    setTestHistory([]);
    alert('Progress rates purged successfully!');
    window.location.reload();
  };

  // Aggregated completed topics count
  const completedCount = Object.values(topicProgress).filter(
    (tp: any) => tp.status === 'Completed' || tp.status === 'Revised'
  ).length;

  const totalTopics = activeExam?.subjects?.reduce(
    (sum: number, sub: any) => sum + sub.chapters.reduce((s: number, chap: any) => s + chap.topics.length, 0), 0
  ) || 50;

  const handleClaimDailyBonus = async (bonusAmount: number = 20) => {
    if (!currentUser || isGuest) {
      setAuthModalOpen(true);
      return;
    }

    const todayKey = getTodayKey();
    const bonusClaimedKey = `cg_daily_bonus_claimed_${todayKey}`;
    if (
      dailyBonusAwardedRef.current === todayKey ||
      localStorage.getItem(bonusClaimedKey) === 'true' ||
      (dailyTasksState.date === todayKey && dailyTasksState.bonusClaimed)
    ) {
      return;
    }
    dailyBonusAwardedRef.current = todayKey;

    let awarded = false;
    let finalPoints = Math.max(0, Math.round((xp + bonusAmount) * 100) / 100);
    let committedDaily: DailyTasksState | null = null;
    const firebase = (window as any).firebase;

    if (firebase && firebase.apps && firebase.apps.length > 0) {
      try {
        const db = firebase.firestore();
        const userRef = db.collection('users').doc(currentUser.uid);
        const txResult = await db.runTransaction(async (tx: any) => {
          const snap = await tx.get(userRef);
          const existing = snap.exists ? (snap.data() || {}) : {};
          const serverDaily = extractServerDailyTasks(existing, todayKey);
          if (serverDaily.bonusClaimed) {
            return {
              awarded: false,
              points: typeof existing.points === 'number' ? existing.points : xp,
              daily: serverDaily
            };
          }
          const prevDailyObj = (existing.dailyTasks && typeof existing.dailyTasks === 'object') ? existing.dailyTasks : {};
          const basePoints = typeof existing.points === 'number' ? existing.points : xp;
          const nextPoints = Math.max(0, Math.round((basePoints + bonusAmount) * 100) / 100);
          const nextDailyField: Record<string, any> = {
            ...prevDailyObj,
            bonusClaimedDate: todayKey
          };
          tx.set(userRef, {
            points: nextPoints,
            dailyTasks: nextDailyField,
            completedTasksDate: todayKey,
            completedTasksToday: {
              qsSolved: serverDaily.qsSolved,
              completedTopic: serverDaily.completedTopic,
              mockTestDone: serverDaily.mockTestDone,
              revisedTopic: serverDaily.revisedTopic,
              bonusClaimed: true
            },
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          }, { merge: true });
          return {
            awarded: true,
            points: nextPoints,
            daily: { ...serverDaily, bonusClaimed: true }
          };
        });
        awarded = txResult.awarded;
        finalPoints = txResult.points;
        committedDaily = txResult.daily;
      } catch (err) {
        console.warn('[Daily Bonus Transaction Error]:', err);
        dailyBonusAwardedRef.current = null;
        return;
      }
    } else {
      awarded = true;
    }

    localStorage.setItem(bonusClaimedKey, 'true');
    setXp(finalPoints);
    localStorage.setItem('examprep_points', String(finalPoints));
    if (committedDaily) {
      applyDailyTasksMerged(committedDaily, todayKey);
    } else {
      const localNow = getLocalDailyTasks(todayKey);
      applyDailyTasksMerged({ ...localNow, bonusClaimed: true }, todayKey);
    }

    // Sync to Express backend to invalidate server cache & update leaderboard
    try {
      const token = await currentUser.getIdToken();
      const baseDaily = committedDaily || { ...getLocalDailyTasks(todayKey), bonusClaimed: true };
      const bodyPayload: Record<string, any> = {
        ...buildDailyTasksApiPayload(baseDaily),
        displayName: currentUser?.displayName || 'Aspirant',
        email: currentUser?.email || ''
      };
      if (awarded) {
        bodyPayload.points = finalPoints;
      }
      await fetch(getApiUrl('/api/user/sync'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(bodyPayload)
      });
    } catch (e) {
      console.warn('[Daily Bonus Sync Error]:', e);
    }
  };

  const handleArticleRead = async (articleTitle: string) => {
    const cleanTitle = (articleTitle || '').trim();
    if (!cleanTitle) return;

    const todayKey = getTodayKey();
    const existingLocal = getLocalReadArticles(todayKey);
    const existingSynced = dailyTasksState.date === todayKey ? dailyTasksState.readArticles : [];
    if (existingLocal.includes(cleanTitle) || existingSynced.includes(cleanTitle)) {
      return;
    }

    await recordDailyTaskUpdate({ readArticleTitle: cleanTitle });
  };

  // Automatically award daily bonus XP when all 5 daily tasks are completed
  useEffect(() => {
    if (!currentUser || isGuest) return;
    if (!dailyTasksReady || dailyTasksSyncedUidRef.current !== currentUser.uid) return;

    const todayKey = getTodayKey();
    const bonusClaimedKey = `cg_daily_bonus_claimed_${todayKey}`;
    const syncedDaily = dailyTasksState.date === todayKey ? dailyTasksState : null;
    if (
      dailyBonusAwardedRef.current === todayKey ||
      Boolean(syncedDaily?.bonusClaimed) ||
      localStorage.getItem(bonusClaimedKey) === 'true'
    ) {
      return;
    }

    const syncedQsSolved = syncedDaily ? Number(syncedDaily.qsSolved || 0) : 0;
    const todayQsSolved = Number(localStorage.getItem(`cg_qs_solved_${todayKey}`) || 0);
    const todayQuizQsFromHistory = (testHistory || [])
      .filter((h: any) => {
        const ts = h.timestamp || h.date;
        return typeof ts === 'string' && ts.split('T')[0] === todayKey;
      })
      .reduce((sum: number, h: any) => sum + ((h.correct || 0) + (h.wrong || 0) + (h.skipped || 0)), 0);
    const isTask1Done = Math.min(10, Math.max(syncedQsSolved, todayQsSolved, todayQuizQsFromHistory)) >= 10;

    const isTask2Done = Boolean(syncedDaily?.completedTopic) || Object.values(topicProgress || {}).some((tp: any) => 
      (tp?.status === 'Completed' || tp?.notesRead || tp?.mcqCompleted) && 
      (tp?.lastStudied?.startsWith(todayKey) || tp?.lastUpdated?.startsWith(todayKey))
    ) || Boolean(localStorage.getItem(`cg_topic_completed_${todayKey}`));

    const isTask3Done = Boolean(syncedDaily?.mockTestDone) || (testHistory || []).some((h: any) => {
      const ts = h.timestamp || h.date;
      return h.mode === 'mock' && typeof ts === 'string' && ts.split('T')[0] === todayKey;
    });

    const syncedRead = syncedDaily ? syncedDaily.readArticles : [];
    const stateRead = readArticlesState.date === todayKey ? readArticlesState.titles : getLocalReadArticles(todayKey);
    const mergedRead = Array.from(new Set([...syncedRead, ...stateRead]));
    const isTask4Done = mergedRead.length >= 3;

    const isTask5Done = Boolean(syncedDaily?.revisedTopic) || Object.values(topicProgress || {}).some((tp: any) => 
      tp?.status === 'Revised' && 
      (tp?.lastStudied?.startsWith(todayKey) || tp?.lastUpdated?.startsWith(todayKey) || tp?.revisedDate?.startsWith(todayKey))
    ) || Boolean(localStorage.getItem(`cg_topic_revised_${todayKey}`));

    if (isTask1Done && isTask2Done && isTask3Done && isTask4Done && isTask5Done) {
      handleClaimDailyBonus(20);
    }
  }, [testHistory, topicProgress, xp, readArticlesState, dailyTasksState, dailyTasksReady, currentUser, isGuest]);

  // Render tab modules
  const renderTabContent = () => {
    const todayKey = getTodayKey();
    const readArticlesTodayList = readArticlesState.date === todayKey ? readArticlesState.titles : getLocalReadArticles(todayKey);
    switch (activeTab) {
      case 'home':
        return (
          <DashboardTab
            userName={currentUser?.displayName || 'Guest Explorer'}
            streak={streak}
            xp={xp}
            completedTopicsCount={completedCount}
            totalTopicsCount={totalTopics}
            testsGivenCount={testHistory.length}
            testHistory={testHistory}
            activeExam={activeExam}
            exams={visibleExams}
            onSelectExam={handleSelectExam}
            onNavigateToTab={(tabId) => setActiveTab(tabId as any)}
            onStartPracticeMode={async (modeType) => {
              if (modeType === 'quiz') {
                await handleStartLatestDailyQuiz();
              } else if (modeType === 'mock') {
                await handleStartRandomPractice('mock');
              } else {
                setActiveTab('practice');
              }
            }}
            onOpenPracticeMode={(modeType) => {
              setPracticeInitialMode(modeType);
              setPracticeInitialModeNonce((n) => n + 1);
              setActiveTab('practice');
            }}
            topicProgress={topicProgress}
            tabVisibility={tabVisibility}
            currentUser={currentUser}
            onOpenAuth={() => setAuthModalOpen(true)}
            getApiUrl={getApiUrl}
            onSelectArticle={(art) => {
              setInitialSelectedArticle(art);
              setActiveTab('news');
            }}
            onClaimDailyBonus={handleClaimDailyBonus}
            readArticlesToday={readArticlesTodayList}
            dailyTasksState={dailyTasksState}
            dailyTasksReady={dailyTasksReady}
          />
        );
      case 'practice':
        return (
          <PracticeTab
            activeExam={activeExam}
            onStartPracticeSession={startTestPractice}
            bookmarkedQuestions={bookmarks}
            onToggleBookmark={handleToggleBookmark}
            testHistory={testHistory}
            tabVisibility={tabVisibility}
            userPlan={userPlan}
            currentUser={currentUser}
            isGuest={isGuest}
            onOpenAuth={() => setAuthModalOpen(true)}
            onOpenUpgrade={(reason) => {
              setUpgradeModalReason(reason as any || 'general');
              setUpgradeModalOpen(true);
            }}
            initialMode={practiceInitialMode}
            initialModeNonce={practiceInitialModeNonce}
          />
        );
      case 'sunday_test':
        return (
          <SundayMahaTestTab
            currentUser={currentUser}
            onOpenAuth={() => setAuthModalOpen(true)}
            onLiveTestModeChange={setIsSundayTestRunning}
            onGoBack={() => setActiveTab('home')}
            bookmarkedQuestions={bookmarks}
            onToggleBookmark={handleToggleBookmark}
            onReportQuestion={handleReportQuestion}
          />
        );
      case 'typing':
        return (
          <TypingTest
            currentUser={currentUser}
            onSaveResults={saveTypingResults}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        );
      case 'chat':
        return (
          <AiTutorTab 
            activeExam={activeExam} 
            userPlan={userPlan}
            currentUser={currentUser}
            onOpenAuth={() => setAuthModalOpen(true)}
            initialPrompt={pendingAiPrompt}
            onConsumeInitialPrompt={() => setPendingAiPrompt(null)}
            onOpenUpgrade={() => {
              setUpgradeModalReason('ai_limit');
              setUpgradeModalOpen(true);
            }}
          />
        );
      case 'news':
        return (
          <NewsTab
            currentUser={currentUser}
            initialArticle={initialSelectedArticle}
            onClearInitialArticle={() => setInitialSelectedArticle(null)}
            onOpenAuth={() => setAuthModalOpen(true)}
            onArticleRead={handleArticleRead}
            onAskAi={(promptText) => {
              if (!currentUser || isGuest) {
                setAuthModalOpen(true);
                return;
              }
              setPendingAiPrompt(promptText);
              setActiveTab('chat');
            }}
          />
        );
      case 'jobs':
        return <JobsTab currentUser={currentUser} onNavigateToTab={(tabId) => setActiveTab(tabId as any)} />;
      case 'profile':
        return (
          <ProfileTab
            currentUser={currentUser}
            onOpenAuth={() => setAuthModalOpen(true)}
            userName={currentUser?.displayName || 'Guest User'}
            userEmail={currentUser?.email || 'guest@studyworld.app'}
            userPlan={userPlan}
            planExpiresAt={planExpiresAt}
            onUploadAvatar={handleUploadAvatar}
            streak={streak}
            xp={xp}
            testsGivenCount={testHistory.length}
            solvedMcqsCount={solvedMcqsCount}
            activeExam={activeExam}
            topicProgress={topicProgress}
            testHistory={testHistory}
            typingResults={typingResults}
            serverAnalytics={serverAnalytics}
            isAdmin={isAdmin}
            onOpenAdmin={() => setActiveTab('admin')}
            isStaff={isStaff}
            onOpenStaff={() => setActiveTab('staff')}
            onNavigateToTab={(tabId) => setActiveTab(tabId as any)}
            onReviewTest={startTestReview}
            rankingData={rankingData}
            tabVisibility={tabVisibility}
            onVisitProfile={(uid) => {
              setSelectedProfileUid(uid);
              setPublicProfileOpen(true);
            }}
          />
        );
      case 'admin':
        if (!isAdmin) {
          return (
            <div className="flex flex-col items-center justify-center min-h-screen text-text bg-bg-s1 p-6">
              <ShieldAlert className="w-12 h-12 text-redL mb-4" />
              <h2 className="text-lg font-black text-text uppercase tracking-wider">Access Denied</h2>
              <p className="text-xs text-text-muted mt-2 max-w-sm text-center">
                This console is reserved for system administrators only.
              </p>
              <button
                onClick={() => setActiveTab('home')}
                className="mt-6 px-4 py-2 bg-saffron text-bg-s1 text-xs font-black uppercase rounded-lg cursor-pointer"
              >
                Return to Dashboard
              </button>
            </div>
          );
        }
        return (
          <AdminDashboard
            currentUser={currentUser}
            onGoBack={() => setActiveTab('profile')}
            exams={exams}
            onRefreshExams={() => fetchCustomSyllabi(true)}
          />
        );
      case 'staff':
        if (!isStaff) {
          return (
            <div className="flex flex-col items-center justify-center min-h-screen text-text bg-bg-s1 p-6">
              <ShieldAlert className="w-12 h-12 text-redL mb-4" />
              <h2 className="text-lg font-black text-text uppercase tracking-wider">Access Denied</h2>
              <p className="text-xs text-text-muted mt-2 max-w-sm text-center">
                This console is reserved for staff members only.
              </p>
              <button
                onClick={() => setActiveTab('home')}
                className="mt-6 px-4 py-2 bg-saffron text-bg-s1 text-xs font-black uppercase rounded-lg cursor-pointer"
              >
                Return to Dashboard
              </button>
            </div>
          );
        }
        return (
          <StaffDashboard
            currentUser={currentUser}
            roles={staffRoles}
            onGoBack={() => setActiveTab('profile')}
            exams={exams}
            onRefreshExams={() => fetchCustomSyllabi(true)}
          />
        );
      case 'syllabus':
        return (
          <SyllabusPage
            exams={visibleExams}
            activeExamId={activeExamId}
            onSelectExam={handleSelectExam}
            tabVisibility={tabVisibility}
            targetExamDate={activeExamTargetDate}
            onTargetDateChange={(dateStr) => {
              localStorage.setItem('examprep_target_date_' + activeExamId, dateStr);
              setActiveExamTargetDate(dateStr);
            }}
            topicProgress={topicProgress}
            serverAnalytics={serverAnalytics}
            onToggleActivity={onToggleActivity}
            onMarkRevised={onMarkRevised}
            streak={streak}
            onStartPractice={async (subject, testId, mode, preferredDuration) => {
              const testMode = mode || 'quiz';
              if (testId) {
                // 1. Check internal app offline storage first
                try {
                  const rawOffline = localStorage.getItem('examprep_offline_tests_v1');
                  if (rawOffline) {
                    const offlineMap = JSON.parse(rawOffline);
                    if (offlineMap[testId] && Array.isArray(offlineMap[testId].questions) && offlineMap[testId].questions.length > 0) {
                      const offItem = offlineMap[testId];
                      startTestPractice(
                        offItem.questions,
                        offItem.mode || testMode,
                        offItem.title || offItem.subject || `${subject} Practice`,
                        offItem.pattern?.durationMinutes || offItem.durationMinutes || (testMode === 'mock' ? 120 : 15),
                        testId
                      );
                      return;
                    }
                  }
                } catch (_) {}

                // 2. Check shared tests cache
                try {
                  const rawShared = localStorage.getItem('examprep_shared_tests_v1');
                  if (rawShared) {
                    const sharedMap = JSON.parse(rawShared);
                    if (sharedMap[testId] && Array.isArray(sharedMap[testId].questions) && sharedMap[testId].questions.length > 0) {
                      const sharedItem = sharedMap[testId];
                      startTestPractice(
                        sharedItem.questions,
                        sharedItem.mode || testMode,
                        sharedItem.title || sharedItem.subject || `${subject} Practice`,
                        sharedItem.pattern?.durationMinutes || sharedItem.durationMinutes || (testMode === 'mock' ? 120 : 15),
                        testId
                      );
                      return;
                    }
                  }
                } catch (_) {}

                // 3. Fetch from Server API
                try {
                  const res = await fetch(getApiUrl(`/api/tests/${encodeURIComponent(testId)}`));
                  if (res.ok) {
                    const data = await res.json();
                    if (data && Array.isArray(data.questions) && data.questions.length > 0) {
                      startTestPractice(
                        data.questions,
                        data.mode || testMode,
                        data.title || data.subject || `${subject} Practice Test`,
                        data.pattern?.durationMinutes || preferredDuration || data.durationMinutes || (data.questions.length <= 25 ? 15 : (testMode === 'mock' ? 120 : 15)),
                        testId
                      );
                      return;
                    }
                  }
                } catch (fetchErr) {
                  console.error('[Syllabus onStartPractice fetch error]:', fetchErr);
                }
              }

              // Fallback if testId was not a server test or had no questions
              const filtered = MOCK_QUESTIONS.filter(q => q.subject?.includes(subject) || q.explanation?.includes(subject));
              const testSubjectId = testId || `syllabus-${encodeURIComponent(subject)}`;
              startTestPractice(
                filtered.length > 0 ? filtered : MOCK_QUESTIONS.slice(0, 3),
                testMode,
                `${subject} MCQ Practice`,
                15,
                testSubjectId
              );
            }}
            onGoBack={() => setActiveTab('home')}
            currentUser={currentUser}
            onOpenAuth={() => setAuthModalOpen(true)}
            userPlan={userPlan}
            onOpenUpgrade={(reason, topicName) => {
              setUpgradeModalReason(reason as any || 'syllabus_locked');
              setUpgradeModalTopic(topicName || '');
              setUpgradeModalOpen(true);
            }}
          />
        );
      case 'landing':
        return (
          <LandingTab
            onStartPractice={() => {
              localStorage.setItem('cg_has_visited', 'true');
              setActiveTab('practice');
            }}
            onOpenAuth={() => setAuthModalOpen(true)}
            onNavigateToTab={(tabId) => {
              localStorage.setItem('cg_has_visited', 'true');
              setActiveTab(tabId as any);
            }}
            currentUser={currentUser}
            userPlan={userPlan}
            onOpenUpgrade={(reason?: string, plan?: '6_months' | '1_year') => {
              setUpgradeModalReason((reason as any) || 'general');
              if (plan) setUpgradeModalInitialPlan(plan);
              setUpgradeModalOpen(true);
            }}
            appUpdateUrl={appUpdateUrl}
            appUpdateVersion={appUpdateVersion}
          />
        );
      default:
        return null;
    }
  };

  const isWorkspaceActive = isTestActive && rulesAccepted;

  return (
    <div className={`${activeTab === 'chat' ? 'h-[100dvh] max-h-[100dvh] overflow-hidden' : 'min-h-screen'} bg-bg-s0 text-text flex flex-col md:flex-row items-stretch select-none font-sans overflow-x-hidden relative`}>
      
      {/* Desktop Left Sidebar Navigation */}
      {!isTestActive && !isSundayTestRunning && activeTab !== 'admin' && activeTab !== 'staff' && activeTab !== 'landing' && (
        <aside className="hidden md:flex flex-col w-72 bg-bg-s2 border-r border-border/60 shrink-0 fixed top-0 left-0 h-screen z-30">
          {/* Logo & Brand */}
          <div className="px-5 py-4 border-b border-border/60 flex items-center gap-3">
            <img src="/CG_GURU.png" alt="CG Guru" loading="eager" decoding="async" className="w-12 h-12 object-contain drop-shadow-md shrink-0" />
            <div className="flex flex-col">
              <span className="text-xl font-black bg-gradient-to-r from-saffron to-orange-500 bg-clip-text text-transparent uppercase tracking-wider leading-tight">
                CG Guru
              </span>
              <span className="text-[9px] font-black text-saffron tracking-widest uppercase">
                AI Prep Platform
              </span>
            </div>
          </div>

          {/* Navigation Links */}
          <div className="flex-1 px-4 py-6 flex flex-col gap-2 overflow-y-auto">
            {[
              { id: 'home', label: 'Home', icon: Home },
              { id: 'practice', label: 'Tests', icon: Trophy },
              { id: 'typing', label: 'Typing Test', icon: Keyboard },
              { id: 'chat', label: 'AI Guru', icon: MessageSquare },
              { id: 'news', label: 'News', icon: Newspaper },
              { id: 'jobs', label: 'Jobs', icon: Briefcase },
              { id: 'syllabus', label: 'Syllabus', icon: BookOpen },
              { id: 'profile', label: 'Profile', icon: User },
              { id: 'landing', label: 'Features & Offers', icon: Gift, isOffer: true }
            ].filter(item => tabVisibility[item.id] !== false).map(item => {
              const Icon = item.icon;
              const isSelected = activeTab === item.id;
              const isOffer = (item as any).isOffer;
              const badge = (item as any).badge;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id as any)}
                  className={`flex items-center justify-between px-4 py-3 rounded-xl transition-all font-bold text-xs uppercase tracking-wider cursor-pointer ${
                    isSelected 
                      ? 'bg-saffron text-bg-s1 font-black shadow-md' 
                      : isOffer
                        ? 'text-saffron bg-saffron/10 border border-saffron/30 hover:bg-saffron/20'
                        : 'text-text-muted hover:text-text hover:bg-bg-s3/55'
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <Icon className="w-4.5 h-4.5" />
                    <span>{item.label}</span>
                  </div>
                  {isOffer && !isSelected && (
                    <span className="text-[9px] bg-redL text-white font-black px-1.5 py-0.5 rounded-full animate-pulse">
                      60% OFF
                    </span>
                  )}
                  {badge && !isSelected && (
                    <span className="text-[9px] bg-emerald-500/20 text-emerald-400 font-bold px-1.5 py-0.5 rounded-md border border-emerald-500/30">
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Admin Panel Option */}
            {isAdmin && (
              <button
                onClick={() => setActiveTab('admin')}
                className="flex items-center gap-3.5 px-4 py-3 rounded-xl transition-all font-bold text-xs uppercase tracking-wider cursor-pointer mt-4 border border-redL/30 text-redL hover:bg-redL/5"
              >
                <Settings className="w-4.5 h-4.5" />
                <span>Admin Panel</span>
              </button>
            )}

            {/* Staff Panel Option */}
            {isStaff && (
              <button
                onClick={() => setActiveTab('staff')}
                className="flex items-center gap-3.5 px-4 py-3 rounded-xl transition-all font-bold text-xs uppercase tracking-wider cursor-pointer mt-4 border border-saffron-border/30 text-saffron hover:bg-saffron/5"
              >
                <Shield className="w-4.5 h-4.5" />
                <span>Staff Panel</span>
              </button>
            )}
          </div>

          {/* Sidebar Bottom Profile/Settings */}
          <div className="p-4 border-t border-border/60 bg-bg-s3/40 flex flex-col gap-3">
            {currentUser && !isGuest ? (
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 bg-saffron hover:bg-orange-500 rounded-full flex items-center justify-center font-black text-bg-s1 select-none shadow">
                  {((currentUser?.displayName || 'User')[0]).toUpperCase()}
                </div>
                <div className="flex-1 flex flex-col min-w-0">
                  <span className="text-xs font-bold text-text truncate">
                    {currentUser?.displayName || 'User'}
                  </span>
                  <span className="text-[10px] text-text-muted font-bold uppercase tracking-wider flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5 text-orange-500 fill-orange-500/10" />
                    <span>{streak} Streak • {xp} XP</span>
                  </span>
                </div>
                <button
                  onClick={() => setNotificationsModalOpen(true)}
                  className={`p-1.5 rounded-lg border transition-all cursor-pointer relative ${
                    unreadNotificationsCount > 0
                      ? 'bg-saffron/15 border-saffron text-saffron shadow-sm'
                      : 'bg-bg-s2 border-border text-text-muted hover:text-text hover:border-saffron-border/50'
                  }`}
                  title="Notifications & Announcements"
                >
                  <Bell className={`w-4 h-4 text-saffron ${unreadNotificationsCount > 0 ? 'animate-bounce' : ''}`} />
                  {unreadNotificationsCount > 0 && (
                    <>
                      <span className="absolute -top-1 -right-1 w-4.5 h-4.5 bg-red-500 rounded-full animate-ping opacity-75 pointer-events-none" />
                      <span className="absolute -top-1 -right-1 w-4.5 h-4.5 bg-red-500 text-white text-[8.5px] font-black rounded-full flex items-center justify-center shadow z-10">
                        {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                      </span>
                    </>
                  )}
                </button>
                <button
                  onClick={() => setSettingsModalOpen(true)}
                  className="p-1.5 rounded-lg bg-bg-s2 border border-border text-text-muted hover:text-text cursor-pointer hover:border-saffron-border/50 transition-colors"
                  title="Settings"
                >
                  <Settings className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setAuthModalOpen(true)}
                className="w-full py-2.5 bg-saffron hover:bg-orange-500 text-bg-s1 text-xs font-black uppercase rounded-lg cursor-pointer transition-all text-center flex items-center justify-center gap-2 shadow-sm"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Log In / Sign Up</span>
              </button>
            )}

            {/* Native APK App: Show Update button in sidebar when an update is available */}
            {isCapacitorNative() && appUpdateAvailable && (
              <a
                href={appUpdateUrl || SUPABASE_APK_URL}
                target="_blank"
                rel="noopener noreferrer"
                download={getApkFilename(appUpdateVersion)}
                className="w-full py-2 px-3 rounded-lg bg-gradient-to-r from-saffron to-orange-500 hover:from-orange-500 hover:to-orange-600 text-bg-s1 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-all active:scale-[0.98] animate-pulse"
                title={`Update Available ${appUpdateVersion ? `(${appUpdateVersion})` : ''} — Download New Version`}
              >
                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                <span>Update App{appUpdateVersion ? ` ${appUpdateVersion.startsWith('v') ? appUpdateVersion : `v${appUpdateVersion}`}` : ''}</span>
                <Download className="w-3.5 h-3.5 shrink-0" />
              </a>
            )}

            {/* Desktop Browser Download APK button (Only visible in browser, hidden inside native APK app) */}
            {!isCapacitorNative() && (
              <a
                href={appUpdateUrl || SUPABASE_APK_URL}
                target="_blank"
                rel="noopener noreferrer"
                download={getApkFilename(appUpdateVersion)}
                className="w-full py-2 px-3 rounded-lg bg-saffron/15 hover:bg-saffron/25 border border-saffron/40 text-saffron font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xs"
                title={`Download CG Guru Android App${appUpdateVersion ? ` (${appUpdateVersion})` : ''}`}
              >
                <Smartphone className="w-3.5 h-3.5 shrink-0 text-saffron" />
                <span>Download App{appUpdateVersion ? ` ${appUpdateVersion.startsWith('v') ? appUpdateVersion : `v${appUpdateVersion}`}` : ''}</span>
                <Download className="w-3.5 h-3.5 shrink-0 text-saffron" />
              </a>
            )}
          </div>
        </aside>
      )}

      {/* Main Content Area Container */}
      <div className={`flex-1 flex flex-col bg-bg-s1 relative transition-all duration-300 ${
        activeTab === 'chat' 
          ? 'h-[100dvh] max-h-[100dvh] md:h-screen overflow-hidden' 
          : 'min-h-screen'
      } ${!isTestActive && !isSundayTestRunning && activeTab !== 'admin' && activeTab !== 'staff' && activeTab !== 'landing' ? (activeTab === 'chat' ? 'pb-20 md:pb-0 md:pl-72' : 'pb-24 md:pb-0 md:pl-72') : 'pb-0'}`}>
        
        {/* Mobile Sticky Top Header (Shown if test workspace is NOT active, hidden on desktop) */}
        {!isTestActive && !isSundayTestRunning && activeTab !== 'admin' && activeTab !== 'staff' && activeTab !== 'landing' && (
          <header 
            style={{ paddingTop: 'calc(max(env(safe-area-inset-top, 0px), var(--app-status-bar-height, 0px)) + 0.75rem)' }}
            className="md:hidden sticky top-0 left-0 right-0 bg-bg-s1/95 backdrop-blur-md border-b border-border/60 px-4 pb-3 flex items-center justify-between z-30 shadow-sm shrink-0"
          >
            <div className="flex items-center gap-2.5">
              <img src="/CG_GURU.png" alt="CG Guru" loading="eager" decoding="async" className="w-10 h-10 object-contain drop-shadow-sm shrink-0" />
              <div className="flex flex-col">
                <span className="text-base font-black bg-gradient-to-r from-saffron to-orange-500 bg-clip-text text-transparent uppercase tracking-wider leading-tight">
                  CG Guru
                </span>
                <span className="text-[8px] font-black text-saffron tracking-wider uppercase leading-none">
                  AI Prep
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {/* If running inside Native APK app: Show only when an update is available */}
              {isCapacitorNative() ? (
                appUpdateAvailable && (
                  <a 
                    href={appUpdateUrl || SUPABASE_APK_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    download={getApkFilename(appUpdateVersion)}
                    className="px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-saffron to-orange-500 hover:from-orange-500 hover:to-orange-600 text-bg-s1 font-black text-[10px] uppercase tracking-wider flex items-center gap-1 shadow-sm cursor-pointer transition-all active:scale-[0.96] animate-pulse"
                    title={`Update Available ${appUpdateVersion ? `(${appUpdateVersion})` : ''} — Download New Version`}
                  >
                    <Smartphone className="w-3.5 h-3.5 shrink-0" />
                    <span className="font-extrabold text-[10px]">Update{appUpdateVersion ? ` ${appUpdateVersion.startsWith('v') ? appUpdateVersion : `v${appUpdateVersion}`}` : ''}</span>
                    <Download className="w-3 h-3 shrink-0" />
                  </a>
                )
              ) : (
                /* If running in Web Browser (Mobile Browser): Always show App Download button */
                <a 
                  href={appUpdateUrl || SUPABASE_APK_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={getApkFilename(appUpdateVersion)}
                  className="px-2.5 py-1.5 rounded-lg bg-saffron/15 border border-saffron/40 hover:bg-saffron/25 text-saffron font-black text-[10px] uppercase tracking-wider flex items-center gap-1 shadow-xs cursor-pointer transition-all active:scale-[0.96]"
                  title={`Download Official Android App${appUpdateVersion ? ` (${appUpdateVersion})` : ''}`}
                >
                  <Smartphone className="w-3.5 h-3.5 shrink-0 text-saffron" />
                  <span className="font-extrabold text-[10px]">App{appUpdateVersion ? ` ${appUpdateVersion.startsWith('v') ? appUpdateVersion : `v${appUpdateVersion}`}` : ''}</span>
                  <Download className="w-3 h-3 shrink-0 text-saffron" />
                </a>
              )}

              {/* Notifications Button */}
              <button
                onClick={() => setNotificationsModalOpen(true)}
                className={`p-1.5 rounded-lg border transition-all cursor-pointer relative ${
                  unreadNotificationsCount > 0
                    ? 'bg-saffron/15 border-saffron text-saffron shadow-sm'
                    : 'bg-bg-s2 border-border text-text-muted hover:text-text hover:border-saffron-border/50'
                }`}
                title="Notifications & Announcements"
              >
                <Bell className={`w-4 h-4 text-saffron ${unreadNotificationsCount > 0 ? 'animate-bounce' : ''}`} />
                {unreadNotificationsCount > 0 && (
                  <>
                    <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 rounded-full animate-ping opacity-75 pointer-events-none" />
                    <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white text-[8px] font-black rounded-full flex items-center justify-center shadow z-10">
                      {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                    </span>
                  </>
                )}
              </button>

              <button 
                onClick={() => setSettingsModalOpen(true)}
                className="p-1.5 rounded-lg bg-bg-s2 border border-border text-text-muted hover:text-text cursor-pointer hover:border-saffron-border/50 transition-colors"
                title="Settings"
              >
                <Settings className="w-4 h-4" />
              </button>

              {/* Profile Tab Button (Right side of Settings modal button) */}
              <button
                onClick={() => setActiveTab('profile')}
                className={`p-1.5 rounded-lg border transition-all cursor-pointer hover:border-saffron-border/50 ${
                  activeTab === 'profile'
                    ? 'bg-saffron/15 border-saffron text-saffron shadow-sm'
                    : 'bg-bg-s2 border-border text-text-muted hover:text-text'
                }`}
                title="Profile"
              >
                <User className="w-4 h-4" />
              </button>

              {/* Mobile Header Quick Log In button for Guests */}
              {(!currentUser || isGuest) && (
                <button
                  onClick={() => setAuthModalOpen(true)}
                  className="px-2.5 py-1 rounded-lg bg-saffron hover:bg-orange-500 text-bg-s1 text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer shadow-sm active:scale-95 ml-1"
                >
                  Log In
                </button>
              )}
            </div>
          </header>
        )}

        {/* Dynamic Body Router */}
        <main 
          ref={mainScrollRef as any}
          className={`flex-1 flex flex-col min-h-0 ${
            isWorkspaceActive
              ? 'h-[100dvh] max-h-[100dvh] overflow-hidden w-full p-0 gap-0'
              : (activeTab === 'chat' 
                  ? 'flex-1 min-h-0 overflow-hidden w-full max-w-lg md:max-w-4xl mx-auto px-3 py-2 md:px-6 md:py-3 gap-0' 
                  : (activeTab === 'landing'
                      ? 'overflow-y-auto w-full p-0 gap-0'
                      : (activeTab === 'admin' || activeTab === 'staff' 
                          ? 'overflow-y-auto px-4 py-4 md:px-8 gap-4 w-full' 
                          : 'overflow-y-auto w-full max-w-lg md:max-w-7xl md:px-8 mx-auto border-x border-border/40 px-4 py-4 gap-4')))
          }`}
        >
          {/* 1-Tap Notification Permission Banner if permission not granted yet */}
          {notificationPermissionNeeded && !isTestActive && (
            <div className="w-full bg-gradient-to-r from-amber-500/15 via-saffron/15 to-orange-500/15 border border-saffron-border/60 rounded-xl p-3 mb-2 flex items-center justify-between gap-3 text-xs shadow-sm animate-fade-in">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-full bg-saffron/20 flex items-center justify-center shrink-0 text-saffron">
                  <BellRing className="w-4 h-4 animate-bounce" />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-text text-xs leading-tight">
                    {appLanguage === 'hi' ? 'परीक्षा और जॉब अलर्ट्स चालू करें' : 'Enable Exam & Job Alerts'}
                  </p>
                  <p className="text-[11px] text-text-muted truncate">
                    {appLanguage === 'hi' ? 'ऐप बंद रहने पर भी नए नोटिफिकेशन और लास्ट डेट अलर्ट प्राप्त करें' : 'Get instant alerts even when the app is closed'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={async () => {
                    const granted = await requestPushNotificationPermission();
                    if (granted) {
                      setNotificationPermissionNeeded(false);
                      ensureNotificationChannel();
                      scheduleRecurringReminders();
                    } else {
                      setNotificationPermissionNeeded(false);
                    }
                  }}
                  className="px-3 py-1.5 bg-saffron hover:bg-orange-500 text-bg-s1 font-black text-xs rounded-lg uppercase tracking-wider transition-all shadow cursor-pointer active:scale-95"
                >
                  {appLanguage === 'hi' ? 'चालू करें' : 'Enable'}
                </button>
                <button
                  onClick={() => setNotificationPermissionNeeded(false)}
                  className="p-1 rounded text-text-muted hover:text-text cursor-pointer"
                  title="Dismiss"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}


          <AnimatePresence mode="wait">
            {!isTestActive ? (
              /* Tab layout panels wrapper */
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -5 }}
                transition={{ duration: 0.15 }}
                className={`flex-1 flex flex-col min-h-0 ${activeTab === 'chat' ? 'h-full overflow-hidden' : ''}`}
              >
                <Suspense fallback={<TabFallback />}>
                  {renderTabContent()}
                </Suspense>
              </motion.div>
            ) : (
              /* CBT Practice Workspace (Full screen overlay style) */
              !rulesAccepted ? (
                /* Rules Acceptance Screen */
                <motion.div
                  key="rules-screen"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="max-w-md w-full mx-auto my-8 p-6 bg-gradient-to-br from-bg-s2 to-bg-s1 border border-saffron-border/30 rounded-2xl shadow-2xl flex flex-col gap-6 text-center relative overflow-hidden"
                >
                  <div className="absolute top-0 right-0 w-32 h-32 bg-saffron-dim/10 rounded-full blur-2xl pointer-events-none" />
                  <div className="w-12 h-12 bg-saffron-dim/20 rounded-full flex items-center justify-center mx-auto text-saffron shrink-0">
                    <FileText className="w-6 h-6" />
                  </div>
                  <h2 className="text-base font-black text-text uppercase tracking-wider">
                    {appLanguage === 'hi' ? 'परीक्षा निर्देश' : 'Test Instructions'}
                  </h2>
                  
                  <div className="flex flex-col gap-4 text-left bg-bg-s3/55 border border-border p-4 rounded-xl text-xs text-text-muted leading-relaxed">
                    <div className="flex items-start gap-2">
                      <span className="text-saffron">•</span>
                      <p>
                        {appLanguage === 'hi' ? (
                          <>
                            <strong className="text-text">XP रिवॉर्ड सिस्टम:</strong> प्रत्येक सही उत्तर के लिए <strong className="text-saffron">+1 XP</strong> दिया जाएगा, और प्रत्येक गलत उत्तर के लिए <strong className="text-redL">-0.25 XP</strong> काट लिया जाएगा। छोड़े गए प्रश्नों के लिए 0 XP मिलेगा।
                          </>
                        ) : (
                          <>
                            <strong className="text-text">XP Reward System:</strong> Each correct answer awards <strong className="text-saffron">+1 XP</strong>, and each incorrect answer deducts <strong className="text-redL">-0.25 XP</strong>. Skipped questions award 0 XP.
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="text-saffron">•</span>
                      <p>
                        {appLanguage === 'hi' ? (
                          <>
                            <strong className="text-text">लचीला उत्तर चयन:</strong> आप सबमिट करने से पहले किसी भी समय अपने चुने हुए विकल्पों को चुन सकते हैं, हटा सकते हैं या बदल सकते हैं।
                          </>
                        ) : (
                          <>
                            <strong className="text-text">Flexible Answering:</strong> You can select, clear, or change your selected options at any point before submitting.
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="text-saffron">•</span>
                      <p>
                        {appLanguage === 'hi' ? (
                          <>
                            <strong className="text-text">सबमिट के बाद समीक्षा:</strong> जब आप टेस्ट सबमिट करेंगे और "Retake Session" पर क्लिक करेंगे, या अपने प्रोफाइल इतिहास से, पूर्ण समाधान और स्पष्टीकरण अनलॉक हो जाएंगे।
                          </>
                        ) : (
                          <>
                            <strong className="text-text">Post-Submit Review:</strong> Complete solutions and explanations will be unlocked once you submit the test and click "Retake Session", or from your profile history.
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col gap-3">
                    <button
                      onClick={() => setRulesAccepted(true)}
                      className="w-full py-3.5 bg-saffron hover:bg-orange-500 text-bg-s1 text-xs font-black uppercase rounded-lg cursor-pointer transition-all active:scale-[0.98] shadow-md"
                    >
                      {appLanguage === 'hi' ? 'सहमत हूँ और शुरू करें' : 'Agree & Start'}
                    </button>
                    <button
                      onClick={() => setIsTestActive(false)}
                      className="w-full py-3.5 bg-bg-s3 hover:bg-bg-s2 border border-border text-xs font-black uppercase text-text rounded-lg cursor-pointer transition-all"
                    >
                      {appLanguage === 'hi' ? 'रद्द करें' : 'Cancel'}
                    </button>
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="quiz-workspace"
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  className="flex flex-col gap-0 flex-1 min-h-0 overflow-hidden relative"
                >
                {/* CBT Header */}
                <PracticeHeader
                  subjectName={subjectName}
                  currentIndex={currentIndex}
                  totalQuestions={questions.length}
                  elapsedTime={elapsedTime}
                  testDuration={testDuration}
                  mode={mode}
                  onBack={() => setIsTestActive(false)}
                  onTogglePalette={() => setPaletteOpen(!paletteOpen)}
                />

                {/* Question Palette */}
                <QuestionPalette
                  isOpen={paletteOpen}
                  totalQuestions={questions.length}
                  currentIndex={currentIndex}
                  answers={answers}
                  markedForReview={markedForReview}
                  visited={visited}
                  onSelectIndex={(idx) => setCurrentIndex(idx)}
                  onClose={() => setPaletteOpen(false)}
                />

                {/* Progress bar and XP levels */}
                <ProgressBarSection
                  totalQuestions={questions.length}
                  answers={answers}
                  xp={xp}
                  streak={streak}
                  floatingXp={null}
                />

                {/* Workspace Cards */}
                <div className="flex-1 px-4 py-3 flex flex-col gap-4 overflow-y-auto">
                  {!sessionCompleted ? (
                    <div className="flex flex-col gap-4">
                      {userPlan !== 'paid' && (
                        <div className="p-2.5 bg-saffron/10 border border-saffron/30 rounded-xl flex items-center justify-between text-xs">
                          <span className="flex items-center gap-1.5 font-bold text-text">
                            <Zap className="w-3.5 h-3.5 fill-saffron text-saffron" />
                            <span>दैनिक MCQs कोटा: <strong className="text-saffron">{getRemainingMcqs(userPlan)} / 30 शेष</strong></span>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setUpgradeModalReason('mcq_limit');
                              setUpgradeModalOpen(true);
                            }}
                            className="text-[10px] font-black uppercase text-saffron underline hover:text-orange-500 cursor-pointer"
                          >
                            👑 Pro Pass लें
                          </button>
                        </div>
                      )}

                      {/* MCQ Card */}
                      <MCQCard
                        question={questions[currentIndex]}
                        index={currentIndex}
                        isBookmarked={bookmarks.some(q => q.question === questions[currentIndex].question || (questions[currentIndex].id && q.id === questions[currentIndex].id))}
                        onToggleBookmark={() => handleToggleBookmark(questions[currentIndex])}
                        onReport={() => handleReportQuestion(questions[currentIndex])}
                      />

                      {/* Options selection */}
                      <OptionList
                        options={questions[currentIndex].options}
                        correctIndex={questions[currentIndex].correctIndex}
                        selectedIndex={answers[currentIndex] ?? null}
                        answered={(answers[currentIndex] !== undefined && answers[currentIndex] !== null) || isReviewMode}
                        onSelectOption={handleSelectOption}
                        showFeedback={feedbackEnabled}
                      />



                      {/* AI explanation and tutor prompt cards */}
                      <AnimatePresence>
                        {((answers[currentIndex] !== undefined && answers[currentIndex] !== null) || isReviewMode) && feedbackEnabled && (
                          <ExplanationCard
                            question={questions[currentIndex]}
                          />
                        )}
                      </AnimatePresence>
                    </div>
                  ) : (
                    /* Final session scorecard summary panel */
                    <div className="flex flex-col gap-5 py-2">
                      <div className="text-center flex flex-col items-center justify-center p-5 bg-bg-s1 border border-saffron-border/30 rounded-lg relative overflow-hidden">
                        <div className="absolute top-0 right-0 w-32 h-32 bg-saffron-dim/20 rounded-full blur-2xl pointer-events-none" />
                        <Award className="w-16 h-16 text-saffron fill-saffron/10 mb-2 animate-bounce" />
                        <h2 className="text-lg font-black text-text uppercase tracking-wider">Practice Finished!</h2>
                        <p className="text-xs text-text-muted mt-1 leading-relaxed max-w-[260px]">
                          Congratulations! You have completed all questions in this practice session.
                        </p>
                      </div>

                      <PerformancePanel
                        answers={answers}
                        correctAnswersCount={answers.filter((ans, idx) => ans !== null && ans === questions[idx].correctIndex).length}
                        wrongAnswersCount={answers.filter((ans, idx) => ans !== null && ans !== questions[idx].correctIndex).length}
                        skippedQuestionsCount={questions.length - answers.filter(ans => ans !== null).length}
                        streak={streak}
                      />

                      {/* Actions row */}
                      <div className="flex gap-3 mt-1.5 shrink-0 flex-wrap sm:flex-nowrap">
                        <button
                          onClick={() => {
                            const clearedAnswers = Array(questions.length).fill(null);
                            setAnswers(clearedAnswers);
                            if (activeTestId) {
                              saveTestProgress(activeTestId, clearedAnswers, false);
                            }
                            setMarkedForReview(Array(questions.length).fill(false));
                            setVisited(Array(questions.length).fill(false));
                            setElapsedTime(0);
                            setCurrentIndex(0);
                            setSessionCompleted(false);
                            setFeedbackEnabled(true);
                          }}
                          className="flex-1 min-w-[130px] py-3.5 bg-bg-s3 hover:bg-bg-s2 border border-border text-xs font-black uppercase text-text rounded-md flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-[0.98]"
                        >
                          <RotateCcw className="w-4 h-4 text-saffron" />
                          <span>Retake Session</span>
                        </button>
                        <button
                          onClick={async () => {
                            const correctCount = answers.filter((ans, idx) => ans !== null && ans === questions[idx].correctIndex).length;
                            const totalCount = questions.length;
                            const pct = Math.round((correctCount / totalCount) * 100);
                            const hSpent = Math.floor(elapsedTime / 3600);
                            const mSpent = Math.floor((elapsedTime % 3600) / 60);
                            const sSpent = elapsedTime % 60;
                            const timeTakenStr = hSpent > 0 ? `${hSpent}h ${mSpent}m ${sSpent}s` : `${mSpent}m ${sSpent}s`;
                            const shareText = `🎯 CG Guru Practice Test Score:\nSubject: ${subjectName}\nScore: ${correctCount}/${totalCount} (${pct}% Accuracy)\nTime Taken: ${timeTakenStr}\n\nPractice mock tests on CG Guru!`;
                            
                            const shareUrl = activeTestId
                              ? `${window.location.origin}${window.location.pathname}?tab=practice&testId=${encodeURIComponent(activeTestId)}`
                              : window.location.href;
                            
                            try {
                              if (navigator.share) {
                                await navigator.share({
                                  title: 'CG Guru Practice Test Score',
                                  text: shareText,
                                  url: shareUrl
                                });
                              } else {
                                await navigator.clipboard.writeText(shareText + '\n' + shareUrl);
                                alert('Scorecard copied to clipboard! 📋');
                              }
                            } catch (e) {
                              console.warn('Share error:', e);
                            }
                          }}
                          className="flex-1 min-w-[130px] py-3.5 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-xs font-black uppercase text-emerald-400 rounded-md flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-[0.98]"
                          title="Share Scorecard"
                        >
                          <Share2 className="w-4 h-4" />
                          <span>Share Score</span>
                        </button>
                        <button
                          onClick={() => setIsTestActive(false)}
                          className="flex-1 min-w-[130px] py-3.5 bg-saffron hover:bg-orange-500 text-xs font-black uppercase text-bg-s1 rounded-md flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-[0.98]"
                        >
                          <BookOpen className="w-4 h-4" />
                          <span>Back to Hub</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Sticky test workspace navigation footer */}
                {!sessionCompleted && (
                  <div className="sticky bottom-0 left-0 right-0 bg-bg-s2/90 backdrop-blur-md border-t border-border px-4 py-3.5 flex items-center justify-between z-20 shadow-xl shrink-0">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={handleToggleReview}
                        className={`px-3 py-2 text-xs font-bold rounded border transition-colors flex items-center gap-1.5 cursor-pointer ${
                          markedForReview[currentIndex]
                            ? 'bg-purple-600/10 border-purple-500/30 text-purple-400'
                            : 'bg-bg-s3 border-border hover:bg-bg-s3/80 text-text-muted hover:text-text'
                        }`}
                      >
                        <BookmarkCheck className="w-3.5 h-3.5" />
                        <span>{markedForReview[currentIndex] ? 'Reviewed' : 'Review'}</span>
                      </button>

                      {answers[currentIndex] !== null && (!feedbackEnabled || !sessionCompleted) && (
                        <button
                          onClick={() => handleSelectOption(answers[currentIndex]!)}
                          className="px-3 py-2 text-xs font-bold rounded border bg-bg-s3 border-border hover:bg-bg-s3/80 text-text-muted hover:text-text transition-colors flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 shadow-sm"
                        >
                          <span>Clear</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5">
                      <button
                        onClick={() => currentIndex > 0 && setCurrentIndex(prev => prev - 1)}
                        disabled={currentIndex === 0}
                        className="p-2.5 rounded bg-bg-s3 border border-border text-text disabled:opacity-40 disabled:cursor-not-allowed hover:bg-bg-s3/80 transition-colors cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>

                      {currentIndex < questions.length - 1 ? (
                        <button
                          onClick={() => currentIndex < questions.length - 1 && setCurrentIndex(prev => prev + 1)}
                          className="px-4 py-2.5 bg-saffron hover:bg-orange-500 text-xs font-black text-bg-s1 uppercase rounded flex items-center gap-1 cursor-pointer transition-all"
                        >
                          <span>Next</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          onClick={isReviewMode ? () => setIsTestActive(false) : handleFinishSession}
                          className="px-4 py-2.5 bg-greenL hover:bg-green-600 text-xs font-black text-bg-s1 uppercase rounded flex items-center gap-1.5 cursor-pointer transition-all animate-pulse"
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          <span>{isReviewMode ? 'Exit Review' : 'Submit Quiz'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </motion.div>
             )
            )}
          </AnimatePresence>
        </main>

        {/* Mobile Fixed Bottom Navigation Bar (Hidden on desktop) */}
        {!isTestActive && !isSundayTestRunning && activeTab !== 'admin' && activeTab !== 'staff' && activeTab !== 'landing' && (
          <nav 
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.5rem)' }}
            className="md:hidden fixed bottom-0 left-0 right-0 max-w-lg mx-auto bg-bg-s2/95 backdrop-blur-md border-t border-border px-3 pt-2 flex items-center justify-around z-30 shadow-2xl shrink-0"
          >
            {[
              { id: 'home', label: 'Home', icon: Home },
              { id: 'practice', label: 'Tests', icon: Trophy },
              { id: 'syllabus', label: 'Syllabus', icon: BookOpen },
              { id: 'chat', label: 'AI Guru', icon: MessageSquare },
              { id: 'news', label: 'News', icon: Newspaper },
              { id: 'jobs', label: 'Jobs', icon: Briefcase }
            ].filter(tab => tabVisibility[tab.id] !== false).map(tab => {
              const Icon = tab.icon;
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`flex flex-col items-center gap-1.5 py-1.5 px-3 rounded-lg transition-colors cursor-pointer ${
                    isSelected ? 'text-saffron font-black' : 'text-text-muted hover:text-text'
                  }`}
                >
                  <Icon className="w-5.5 h-5.5" />
                  <span className="text-[9px] font-black uppercase tracking-wider">{tab.label}</span>
                </button>
              );
            })}
          </nav>
        )}

        {/* Authentication Modal Dialog */}
        <AuthModal
          isOpen={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          onSuccess={(user) => {
            setCurrentUser(user);
            setIsGuest(false);
            if (activeTab === 'landing') {
              setActiveTab('home');
            }
          }}
          onGuest={() => {
            setIsGuest(true);
            setAuthModalOpen(false);
            localStorage.setItem('cg_is_guest', 'true');
            if (activeTab === 'landing') {
              setActiveTab('home');
            }
          }}
        />

        {/* Global Fixed Floating In-App Broadcast Toast Alert (Top Viewport) */}
        <AnimatePresence>
          {latestNotificationAlert && !isTestActive && (
            <motion.div
              initial={{ opacity: 0, y: -60, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -30, scale: 0.95 }}
              transition={{ type: "spring", damping: 20, stiffness: 300 }}
              className="fixed top-4 left-1/2 -translate-x-1/2 z-[99999] w-[94%] max-w-lg bg-bg-s1/95 backdrop-blur-xl border-2 border-saffron/80 shadow-2xl shadow-saffron/20 rounded-2xl p-3.5 flex items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative shrink-0">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-saffron to-amber-500 flex items-center justify-center text-slate-950 font-black shadow-md">
                    <Bell className="w-5 h-5 animate-bounce" />
                  </div>
                  <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-red-500 rounded-full animate-ping pointer-events-none" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[9px] font-black uppercase tracking-wider text-saffron bg-saffron/15 px-2 py-0.5 rounded border border-saffron/30">
                      {appLanguage === 'hi' ? '📢 नया ब्रॉडकास्ट अलर्ट' : '📢 Broadcast Alert'}
                    </span>
                  </div>
                  <p className="font-black text-text text-xs sm:text-sm leading-tight truncate mt-1">
                    {latestNotificationAlert.title || '📢 New Notification'}
                  </p>
                  <p className="text-[11px] text-text-muted line-clamp-1 mt-0.5">
                    {latestNotificationAlert.message}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => {
                    const dismissed = (() => {
                      try {
                        const d = sessionStorage.getItem('cgguru_dismissed_toasts');
                        return d ? JSON.parse(d) : [];
                      } catch { return []; }
                    })();
                    if (!dismissed.includes(latestNotificationAlert.id)) {
                      dismissed.push(latestNotificationAlert.id);
                      sessionStorage.setItem('cgguru_dismissed_toasts', JSON.stringify(dismissed));
                    }
                    setLatestNotificationAlert(null);
                    setNotificationsModalOpen(true);
                  }}
                  className="px-3.5 py-2 bg-gradient-to-r from-saffron to-amber-500 hover:brightness-110 text-slate-950 font-black text-xs rounded-xl transition-all shadow-md cursor-pointer whitespace-nowrap active:scale-95"
                >
                  {appLanguage === 'hi' ? 'अभी देखें ↗' : 'View ↗'}
                </button>
                <button
                  onClick={() => {
                    const dismissed = (() => {
                      try {
                        const d = sessionStorage.getItem('cgguru_dismissed_toasts');
                        return d ? JSON.parse(d) : [];
                      } catch { return []; }
                    })();
                    if (!dismissed.includes(latestNotificationAlert.id)) {
                      dismissed.push(latestNotificationAlert.id);
                      sessionStorage.setItem('cgguru_dismissed_toasts', JSON.stringify(dismissed));
                    }
                    setLatestNotificationAlert(null);
                  }}
                  className="p-1.5 rounded-lg bg-bg-s3 hover:bg-bg-s2 text-text-muted hover:text-text cursor-pointer transition-colors"
                  title="Dismiss"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Notifications & Announcements Drawer Overlay */}
        <NotificationsModal
          isOpen={notificationsModalOpen}
          onClose={() => setNotificationsModalOpen(false)}
          onNavigateTab={(tab) => setActiveTab(tab as any)}
          onReadCountChange={(cnt) => setUnreadNotificationsCount(cnt)}
        />

        {/* Global Settings Modal Overlay */}
        <SettingsModal
          isOpen={settingsModalOpen}
          onClose={() => setSettingsModalOpen(false)}
          activeExamName={activeExam?.name}
          onChangeExam={() => setActiveTab('home')}
          language={appLanguage}
          onLanguageChange={setAppLanguage}
          theme={theme}
          onThemeChange={setTheme}
          onLogout={handleLogout}
          onClearProgress={handleClearProgress}
          userMobile={userMobile}
          onMobileChange={(mobile) => {
            setUserMobile(mobile);
            localStorage.setItem('examprep_userMobile', mobile);
          }}
          getApiUrl={getApiUrl}
          targetExamDate={activeExamTargetDate}
          onTargetDateChange={(dateStr) => {
            localStorage.setItem('examprep_target_date_' + activeExamId, dateStr);
            setActiveExamTargetDate(dateStr);
          }}
        />

        {/* AI Chat Tutor Modal for Workspace Questions */}
        <AiTutorModal
          isOpen={aiModalOpen}
          onClose={() => setAiModalOpen(false)}
          question={questions[currentIndex]}
          initialPromptType={null}
          userPlan={userPlan}
          currentUser={currentUser}
          onOpenAuth={() => setAuthModalOpen(true)}
          onOpenUpgrade={() => {
            setUpgradeModalReason('ai_limit');
            setUpgradeModalOpen(true);
          }}
        />

        {/* Pro Pass Upgrade Modal */}
        <UpgradeModal
          isOpen={upgradeModalOpen}
          onClose={() => setUpgradeModalOpen(false)}
          reason={upgradeModalReason}
          topicName={upgradeModalTopic}
          userPlan={userPlan}
          currentUser={currentUser}
          initialPlan={upgradeModalInitialPlan}
          onOpenAuth={() => setAuthModalOpen(true)}
          onUpgradeSuccess={() => {
            setUserPlan('paid');
          }}
        />

        {/* Question Error Reporting Modal Overlay */}
        <AnimatePresence>
          {reportModalOpen && reportingQuestion && (
            <div className="fixed inset-0 bg-bg-s0/90 backdrop-blur-md z-[99999] flex items-center justify-center p-4 overflow-y-auto">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="w-full max-w-md bg-bg-s2 border border-border rounded-xl shadow-2xl overflow-hidden p-6 flex flex-col gap-4"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-red-500/10 border border-red-500/25 rounded-lg flex items-center justify-center text-redL shrink-0">
                    <HelpCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-wider text-text">
                      {appLanguage === 'hi' ? 'प्रश्न समीक्षा / रिपोर्ट त्रुटि' : 'Report Error / Request Review'}
                    </h3>
                    <p className="text-[10px] text-text-muted font-bold tracking-wide mt-0.5">
                      {appLanguage === 'hi' ? 'प्रशासक को प्रश्न में पाई गई त्रुटि बताएं' : 'Submit feedback to the admin regarding this question'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 mt-2 bg-bg-s3/40 border border-border/80 p-3.5 rounded-lg text-xs leading-relaxed text-text">
                  <span className="text-[9px] font-black uppercase text-saffron tracking-wider select-none">
                    {appLanguage === 'hi' ? 'प्रश्न:' : 'Question:'}
                  </span>
                  <p className="line-clamp-3 font-semibold text-text-muted">
                    {reportingQuestion.question ? stripAssertionReason(reportingQuestion.question).trim().slice(0, 150) + '...' : ''}
                  </p>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[9px] font-black uppercase text-text-muted tracking-wider">
                    {appLanguage === 'hi' ? 'त्रुटि विवरण / समीक्षा का कारण' : 'Specify Error / Reason for review'}
                  </label>
                  <textarea
                    rows={4}
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    placeholder={appLanguage === 'hi' ? 'कृपया त्रुटि विवरण दर्ज करें (जैसे: उत्तर गलत है, गलत अनुवाद)...' : 'Write details of the error (e.g. incorrect key, bad translations)...'}
                    className="w-full bg-bg-s3/70 border border-border focus:border-saffron focus:ring-1 focus:ring-saffron/20 p-3 rounded-lg outline-none text-xs text-text placeholder:text-text-muted font-bold resize-none"
                  />
                </div>

                <div className="flex gap-3 mt-2">
                  <button
                    onClick={handleReportQuestionSubmit}
                    disabled={submittingReport || !reportReason.trim()}
                    className="flex-1 py-2.5 bg-saffron hover:bg-orange-500 disabled:opacity-50 text-bg-s1 text-xs font-black uppercase rounded-lg cursor-pointer transition-all text-center flex items-center justify-center gap-1.5 shadow"
                  >
                    {submittingReport ? (
                      <span className="w-3.5 h-3.5 border-2 border-bg-s1 border-t-transparent rounded-full animate-spin" />
                    ) : null}
                    <span>{appLanguage === 'hi' ? 'जमा करें' : 'Submit'}</span>
                  </button>
                  <button
                    onClick={() => {
                      setReportModalOpen(false);
                      setReportingQuestion(null);
                      setReportReason('');
                    }}
                    disabled={submittingReport}
                    className="flex-1 py-2.5 bg-bg-s3 hover:bg-bg-s2 border border-border text-xs font-black uppercase text-text rounded-lg cursor-pointer transition-all text-center"
                  >
                    {appLanguage === 'hi' ? 'रद्द करें' : 'Cancel'}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Public Profile Modal for Leaderboard users */}
        {selectedProfileUid && (
          <Suspense fallback={null}>
            <PublicProfileModal
              isOpen={publicProfileOpen}
              onClose={() => {
                setPublicProfileOpen(false);
                setSelectedProfileUid(null);
              }}
              uid={selectedProfileUid}
              currentUser={currentUser}
              getApiUrl={getApiUrl}
            />
          </Suspense>
        )}

        {/* First-Time Exam Selector Modal for New Users */}
        <AnimatePresence>
          {showFirstTimeExamSelector && (
            <div className="fixed inset-0 bg-bg-s0/90 backdrop-blur-md flex items-center justify-center p-4 z-[99999] overflow-y-auto">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="w-full max-w-xl bg-bg-s2 border border-border rounded-2xl shadow-2xl overflow-hidden"
              >
                {/* Header Banner */}
                <div className="bg-gradient-to-r from-saffron via-orange-500 to-orange-600 p-6 sm:p-7 text-center text-bg-s1 relative">
                  <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full blur-2xl pointer-events-none" />
                  <div className="w-16 h-16 bg-white/20 rounded-2xl flex items-center justify-center mx-auto mb-3 text-bg-s1 select-none shadow-inner">
                    <Landmark className="w-8 h-8" />
                  </div>
                  <h2 className="text-xl sm:text-2xl font-black uppercase tracking-wider">Choose Target Exam / लक्ष्य परीक्षा</h2>
                  <p className="text-xs font-bold opacity-95 mt-1.5">Select your goal to build your personalized study plan</p>
                </div>

                <div className="p-6 sm:p-7 flex flex-col gap-4">
                  <p className="text-xs sm:text-sm text-text-muted leading-relaxed text-center font-medium">
                    Welcome to <strong>CG Guru</strong>! Please select your primary target exam. This will configure your syllabus trackers, AI study schedules, and practice test papers.
                  </p>
                  
                  <div className="flex flex-col gap-2.5 max-h-[380px] overflow-y-auto pr-1.5 custom-scrollbar">
                    {visibleExams.map((ex: any) => (
                      <button
                        key={ex.id}
                        onClick={() => handleFirstTimeSelectExam(ex.id)}
                        className="w-full p-4 sm:p-4.5 rounded-xl border border-border bg-bg-s3 hover:border-saffron hover:bg-saffron-dim/15 text-left transition-all flex items-center justify-between cursor-pointer group active:scale-[0.98] shadow-sm"
                      >
                        <div className="flex items-center gap-3.5 sm:gap-4">
                          <span className="text-3xl select-none">{ex.icon}</span>
                          <div className="flex flex-col">
                            <span className="text-sm sm:text-base font-black leading-tight text-text group-hover:text-saffron transition-colors">
                              {ex.name}
                            </span>
                            <span className="text-[10px] sm:text-xs text-text-muted mt-0.5 uppercase font-bold tracking-wider">
                              {ex.fullName || ex.name}
                            </span>
                            {ex.stage && (
                              <span className="text-[9px] sm:text-[10px] text-saffron font-bold mt-1 uppercase tracking-wider">
                                {ex.stage}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="text-sm text-text-muted group-hover:text-saffron transition-colors font-black pr-1">➔</span>
                      </button>
                    ))}
                  </div>

                  <p className="text-[9px] text-text-muted leading-relaxed text-center border-t border-border/40 pt-3">
                    * You can change your target exam at any time from your settings panel.
                  </p>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

      </div>
    </div>
  );
}
