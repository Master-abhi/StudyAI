import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  X, CheckCircle, Sparkles, Crown, Lock,
  AlertCircle, Loader2, Gift
} from 'lucide-react';
import { getApiUrl } from '../utils/api';
import type { UserPlan } from '../utils/userTierLimits';
import { PRO_PLAN_PRICE } from '../utils/userTierLimits';

export type UpgradeReason = 'mock_limit' | 'mcq_limit' | 'ai_limit' | 'syllabus_locked' | 'free_pass_expired' | 'general';

interface UpgradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  reason?: UpgradeReason;
  topicName?: string;
  userPlan?: UserPlan;
  currentUser?: any;
  onOpenAuth?: () => void;
  onUpgradeSuccess?: () => void;
  initialPlan?: string;
}

export const UpgradeModal: React.FC<UpgradeModalProps> = ({
  isOpen,
  onClose,
  reason = 'general',
  topicName,
  userPlan = 'free_pass',
  currentUser,
  onOpenAuth,
  onUpgradeSuccess,
}) => {
  const [upgrading, setUpgrading] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');

  if (!isOpen) return null;

  const isExpired = Boolean(currentUser) && userPlan === 'free';
  const isFreePassActive = userPlan === 'free_pass';

  const reasonInfo = {
    mock_limit: {
      badge: '3-MONTH FREE PASS समाप्त',
      title: 'असीमित Mock Tests जारी रखने के लिए Pro Plan लें',
      desc: 'आपका 3 महीने का Free Pass समाप्त हो चुका है। सभी फुल-लेंथ मॉक टेस्ट्स व लाइव रैंक का अनलिमिटेड एक्सेस जारी रखने के लिए ₹199 का Pro Plan लें।',
      icon: AlertCircle
    },
    mcq_limit: {
      badge: '3-MONTH FREE PASS समाप्त',
      title: 'असीमित MCQs अभ्यास जारी रखने के लिए Pro Plan लें',
      desc: 'आपका 3 महीने का Free Pass समाप्त हो चुका है। बिना किसी सीमा के सभी MCQs और PYQs सॉल्व करने के लिए ₹199 का Pro Plan अनलॉक करें।',
      icon: AlertCircle
    },
    ai_limit: {
      badge: '3-MONTH FREE PASS समाप्त',
      title: 'असीमित एक्सेस जारी रखने के लिए Pro Plan लें',
      desc: 'आपका 3 महीने का Free Pass समाप्त हो चुका है। सभी फीचर्स, नोट्स और टेस्ट्स का अनलिमिटेड एक्सेस जारी रखने के लिए ₹199 का Pro Plan लें।',
      icon: Sparkles
    },
    syllabus_locked: {
      badge: '🔒 FREE PASS समाप्त',
      title: topicName ? `"${topicName}" अनलॉक करने के लिए Pro Plan लें` : 'सभी टॉपिक्स व नोट्स के लिए Pro Plan लें',
      desc: 'आपका 3 महीने का Free Pass समाप्त हो चुका है। सभी विषयों के सम्पूर्ण नोट्स, PDFs और टेस्ट्स का अनलिमिटेड एक्सेस जारी रखने के लिए ₹199 का Pro Plan लें।',
      icon: Lock
    },
    free_pass_expired: {
      badge: '3-MONTH FREE PASS समाप्त',
      title: 'आपका 3 महीने का Free Pass पूरा हो गया है',
      desc: 'अब सभी फीचर्स का अनलिमिटेड उपयोग जारी रखने के लिए सिर्फ ₹199 में 1 साल का Pro Plan एक्टिवेट करें।',
      icon: Crown
    },
    general: {
      badge: isExpired ? 'FREE PASS समाप्त' : '3M FREE PASS + ₹199 PRO PLAN',
      title: isExpired
        ? 'असीमित तैयारी जारी रखने के लिए Pro Plan लें'
        : 'नए यूज़र्स के लिए 3 महीने 100% फ्री अनलिमिटेड!',
      desc: isExpired
        ? 'आपका 3 महीने का Free Pass समाप्त हो चुका है। सिर्फ ₹199/साल में सभी फीचर्स, नोट्स और टेस्ट्स अनलिमिटेड अनलॉक करें।'
        : 'सभी नए यूज़र्स को 3 महीने का Free Pass मिलता है — बिना किसी सीमा के। उसके बाद सिर्फ ₹199 में 1 साल का Pro Plan लें।',
      icon: isExpired ? Crown : Gift
    }
  }[reason] || {
    badge: 'CG GURU PRO PLAN',
    title: 'अनलॉक करें ₹199 Pro Plan',
    desc: 'सभी फीचर्स का 100% असीमित लाभ उठाएं।',
    icon: Crown
  };

  const loadRazorpayScript = () => {
    return new Promise((resolve) => {
      if ((window as any).Razorpay) {
        return resolve(true);
      }
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  const handleActivatePro = async () => {
    if (!currentUser) {
      if (onOpenAuth) {
        onClose();
        onOpenAuth();
      } else {
        alert('कृपया Pro Plan या 3-Month Free Pass एक्टिवेट करने के लिए पहले लॉगिन करें।');
      }
      return;
    }

    const planInfo = { title: 'CG Guru Pro Plan (1 Year)', price: PRO_PLAN_PRICE };

    try {
      setUpgrading(true);
      const token = await currentUser.getIdToken();

      // 1. Request Order creation from backend /api/payment/create-order
      const orderRes = await fetch(getApiUrl('/api/payment/create-order'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          planDuration: '1_year'
        })
      });

      if (!orderRes.ok) {
        const errorText = await orderRes.text();
        console.error('[Create Order Failed]:', orderRes.status, errorText);
        throw new Error(`Order creation failed (${orderRes.status})`);
      }

      const orderData = await orderRes.json();

      // Ensure Razorpay script is loaded
      await loadRazorpayScript();
      const RazorpaySDK = (window as any).Razorpay;

      if (!RazorpaySDK) {
        alert('Razorpay पेमेंट लाइब्रेरी लोड नहीं हो सकी। कृपया इंटरनेट कनेक्शन जांचें।');
        setUpgrading(false);
        return;
      }

      const activeKey = orderData.keyId;

      // 2. Open standard Razorpay Checkout modal
      const options = {
        key: activeKey,
        amount: orderData.order.amount,
        currency: orderData.order.currency || 'INR',
        name: 'CG Guru AI Platform',
        description: `${planInfo.title} (₹${planInfo.price})`,
        image: '/CG_GURU.png',
        order_id: orderData.order.id,
        prefill: {
          name: currentUser.displayName || '',
          email: currentUser.email || '',
          contact: currentUser.phoneNumber || ''
        },
        theme: {
          color: '#FF9933'
        },
        handler: async (response: any) => {
          try {
            const verifyRes = await fetch(getApiUrl('/api/payment/verify-payment'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
              },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                planDuration: '1_year'
              })
            });

            if (!verifyRes.ok) {
              const errData = await verifyRes.json().catch(() => ({}));
              throw new Error(errData.error || 'पेमेंट सत्यापन (Verification) विफल रहा। यदि पैसे कटे हैं तो कृपया सहायता टीम से संपर्क करें।');
            }

            setSuccessMsg(`बधाई हो! पेमेंट सफल रहा। आपका ₹${PRO_PLAN_PRICE} Pro Plan एक्टिवेट हो गया है 🎉`);
            if (onUpgradeSuccess) onUpgradeSuccess();
            setTimeout(() => {
              setSuccessMsg('');
              onClose();
            }, 1500);
          } catch (vErr: any) {
            console.error('[Verify Payment Exception]:', vErr);
            alert(vErr?.message || 'पेमेंट सत्यापित नहीं हो सका। कृपया पुनः प्रयास करें।');
          } finally {
            setUpgrading(false);
          }
        },
        modal: {
          ondismiss: () => {
            setUpgrading(false);
          }
        }
      };

      const rzpPayment = new RazorpaySDK(options);
      rzpPayment.on('payment.failed', (resp: any) => {
        console.error('[Razorpay Payment Failed]:', resp.error);
        alert(`पेमेंट विफल रहा: ${resp.error.description || 'कृपया पुनः प्रयास करें।'}`);
        setUpgrading(false);
      });
      rzpPayment.open();
      return;
    } catch (err: any) {
      console.error('[Activate Pro Error]:', err);
      alert(err.message || 'पेमेंट शुरू करने में त्रुटि हुई। कृपया पुनः प्रयास करें।');
    } finally {
      setUpgrading(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[99999] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-fade-in select-none">
        <motion.div 
          initial={{ scale: 0.92, opacity: 0, y: 15 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.92, opacity: 0, y: 15 }}
          className="relative w-full max-w-lg bg-bg-s2 border border-saffron-border/50 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        >
          {/* Header Banner */}
          <div className="relative bg-gradient-to-r from-saffron/20 via-amber-500/10 to-orange-500/20 p-5 sm:p-6 border-b border-border/80">
            <button 
              onClick={onClose}
              className="absolute top-3.5 right-3.5 p-1.5 rounded-full bg-bg-s1/60 hover:bg-bg-s1 text-text-muted hover:text-text transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider text-saffron bg-saffron/15 border border-saffron/30 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                <Sparkles className="w-3 h-3 fill-saffron" />
                <span>{reasonInfo.badge}</span>
              </span>
              {!isExpired && (
                <span className="text-[10px] font-black uppercase tracking-wider text-greenL bg-greenL/15 border border-greenL/30 px-2 py-0.5 rounded-full">
                  NO DAILY LIMITS
                </span>
              )}
            </div>

            <h2 className="text-lg sm:text-xl font-black text-text leading-tight">
              {reasonInfo.title}
            </h2>
            <p className="text-xs text-text-muted mt-1 leading-relaxed">
              {reasonInfo.desc}
            </p>
          </div>

          {/* Body Content */}
          <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
            {successMsg ? (
              <div className="p-6 bg-emerald-500/15 border border-emerald-500/30 rounded-xl text-center space-y-2">
                <CheckCircle className="w-12 h-12 text-emerald-400 mx-auto animate-bounce" />
                <p className="text-sm font-black text-emerald-400">{successMsg}</p>
                <p className="text-xs text-text-muted">असीमित अध्ययन का आनंद लें!</p>
              </div>
            ) : (
              <>
                {/* Feature Comparison Table */}
                <div className="border border-border/80 rounded-xl overflow-hidden bg-bg-s1">
                  <div className="grid grid-cols-3 bg-bg-s3/80 p-2.5 text-[11px] font-black uppercase text-text border-b border-border">
                    <span>फ़ीचर</span>
                    <span className="text-center text-greenL">3M Free Pass</span>
                    <span className="text-right text-saffron">👑 Pro (₹199)</span>
                  </div>

                  <div className="divide-y divide-border/40 text-xs">
                    <div className="grid grid-cols-3 p-2.5 items-center">
                      <span className="font-bold text-text">मॉक टेस्ट्स</span>
                      <span className="text-center text-greenL font-bold">असीमित</span>
                      <span className="text-right font-black text-greenL">असीमित</span>
                    </div>

                    <div className="grid grid-cols-3 p-2.5 items-center">
                      <span className="font-bold text-text">MCQs सॉल्विंग</span>
                      <span className="text-center text-greenL font-bold">असीमित</span>
                      <span className="text-right font-black text-greenL">असीमित</span>
                    </div>

                    <div className="grid grid-cols-3 p-2.5 items-center">
                      <span className="font-bold text-text">PYQs व टाइपिंग टेस्ट</span>
                      <span className="text-center text-greenL font-bold">फुल एक्सेस</span>
                      <span className="text-right font-black text-greenL">फुल एक्सेस</span>
                    </div>

                    <div className="grid grid-cols-3 p-2.5 items-center">
                      <span className="font-bold text-text">सिलेबस नोट्स व PDFs</span>
                      <span className="text-center text-greenL font-bold">100% अनलॉक</span>
                      <span className="text-right font-black text-greenL">100% अनलॉक</span>
                    </div>

                    <div className="grid grid-cols-3 p-2.5 items-center">
                      <span className="font-bold text-text">वैलिडिटी</span>
                      <span className="text-center text-text-muted font-bold">3 महीने (नए यूज़र्स)</span>
                      <span className="text-right font-black text-saffron">1 साल (₹199)</span>
                    </div>
                  </div>
                </div>

                {/* Single Pro Plan Card: ₹199 */}
                <div className="relative p-4 rounded-xl border-2 border-saffron bg-saffron/10 shadow-sm">
                  <span className="absolute -top-2.5 right-3 bg-gradient-to-r from-saffron to-orange-500 text-white text-[9px] font-black uppercase px-2.5 py-0.5 rounded-full shadow-sm">
                    {isFreePassActive ? '3 महीने बाद उपलब्ध' : 'UNLIMITED PRO PLAN'}
                  </span>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-black uppercase text-saffron tracking-wider">CG Guru Pro Plan</div>
                      <div className="text-[11px] text-text-muted mt-0.5">
                        3 Months Free Pass के बाद सभी फीचर्स 100% अनलिमिटेड
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-2xl font-black text-greenL">₹{PRO_PLAN_PRICE}</div>
                      <div className="text-[10px] font-bold text-text-muted">/ 1 Year</div>
                    </div>
                  </div>
                </div>

                {/* Action Button */}
                <div className="space-y-2 pt-1">
                  <button
                    onClick={handleActivatePro}
                    disabled={upgrading}
                    className="w-full py-3.5 bg-gradient-to-r from-saffron to-orange-500 hover:from-orange-500 hover:to-saffron text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-lg cursor-pointer transition-all flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50"
                  >
                    {upgrading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-white" />
                        <span>एक्टिवेट हो रहा है...</span>
                      </>
                    ) : (
                      <>
                        {currentUser ? (
                          <Crown className="w-4 h-4 fill-white text-white" />
                        ) : (
                          <Gift className="w-4 h-4 text-white" />
                        )}
                        <span>
                          {currentUser
                            ? `₹${PRO_PLAN_PRICE} में Pro Plan अनलॉक करें`
                            : 'लॉगिन करें & 3 महीने FREE Pass पाएं'}
                        </span>
                      </>
                    )}
                  </button>

                  <button
                    onClick={onClose}
                    className="w-full py-2 text-center text-xs text-text-muted hover:text-text font-semibold transition-colors cursor-pointer"
                  >
                    बंद करें
                  </button>
                </div>
              </>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
