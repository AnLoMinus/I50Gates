import React, { useState, useEffect, useRef } from 'react';
import { 
  MessageSquare, 
  Plus, 
  LogOut, 
  User as UserIcon, 
  Settings, 
  History, 
  Info, 
  CheckSquare, 
  Shield, 
  Send,
  Menu,
  X,
  Phone,
  ExternalLink,
  Github,
  Linkedin,
  Facebook,
  Code,
  Map,
  Users,
  Star
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import { format } from 'date-fns';
import { he } from 'date-fns/locale';
import { 
  collection, 
  query, 
  where, 
  orderBy, 
  onSnapshot, 
  addDoc, 
  serverTimestamp, 
  doc, 
  updateDoc, 
  increment,
  getDocs,
  deleteDoc,
  limit
} from 'firebase/firestore';

import { auth, db, signInWithGoogle, logout } from './firebase';
import { useAuth, AuthProvider } from './hooks/useAuth';
import { generateChatResponse } from './services/geminiService';
import { ChatSession, ChatMessage, TodoItem, UserProfile, SystemLog } from './types';
import { cn, formatNumber } from './lib/utils';
import { GATES_DATA } from './constants/gatesData';
import { CROSS_REF_TABLES } from './constants/crossRefData';

// --- Utils & Types ---

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// --- Components ---

const Modal = ({ isOpen, onClose, title, children }: { isOpen: boolean, onClose: () => void, title: string, children: React.ReactNode }) => (
  <AnimatePresence>
    {isOpen && (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" dir="rtl">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          className="bg-white w-full max-w-2xl max-h-[80vh] overflow-hidden rounded-2xl shadow-2xl flex flex-col"
        >
          <div className="p-4 border-b flex justify-between items-center bg-gray-50">
            <h2 className="text-xl font-bold text-gray-800">{title}</h2>
            <button onClick={onClose} className="p-2 hover:bg-gray-200 rounded-full transition-colors">
              <X size={20} />
            </button>
          </div>
          <div className="p-6 overflow-y-auto">
            {children}
          </div>
        </motion.div>
      </div>
    )}
  </AnimatePresence>
);

const Button = ({ children, onClick, className, variant = 'primary', disabled = false }: { children: React.ReactNode, onClick?: () => void, className?: string, variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost', disabled?: boolean }) => {
  const variants = {
    primary: 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-md',
    secondary: 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-md',
    outline: 'border-2 border-gray-200 text-gray-700 hover:bg-gray-50',
    danger: 'bg-rose-600 text-white hover:bg-rose-700 shadow-md',
    ghost: 'text-gray-600 hover:bg-gray-100'
  };

  return (
    <button 
      onClick={onClick} 
      disabled={disabled}
      className={cn(
        "px-4 py-2 rounded-xl font-medium transition-all active:scale-95 disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2",
        variants[variant],
        className
      )}
    >
      {children}
    </button>
  );
};

// --- Main App Content ---

const AppContent = () => {
  const { user, profile, loading: authLoading } = useAuth();
  const [chats, setChats] = useState<ChatSession[]>([]);
  const [activeChat, setActiveChat] = useState<ChatSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  
  // Modals
  const [isChangelogOpen, setIsChangelogOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isTodoOpen, setIsTodoOpen] = useState(false);
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [isGatesMapOpen, setIsGatesMapOpen] = useState(false);
  const [isCrossRefOpen, setIsCrossRefOpen] = useState(false);
  const [isMeetingTableOpen, setIsMeetingTableOpen] = useState(false);

  // Admin Data
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [allLogs, setAllLogs] = useState<SystemLog[]>([]);
  const [todoItems, setTodoItems] = useState<TodoItem[]>([]);
  const [meetingMessages, setMeetingMessages] = useState<ChatMessage[]>([]);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (user) {
      const q = query(collection(db, 'chats'), where('userId', '==', user.uid), orderBy('updatedAt', 'desc'));
      const unsub = onSnapshot(q, (snap) => {
        setChats(snap.docs.map(d => ({ id: d.id, ...d.data() } as ChatSession)));
      });
      return () => unsub();
    }
  }, [user]);

  useEffect(() => {
    if (activeChat) {
      const q = query(collection(db, 'chats', activeChat.id, 'messages'), orderBy('createdAt', 'asc'));
      const unsub = onSnapshot(q, (snap) => {
        setMessages(snap.docs.map(d => ({ id: d.id, ...d.data() } as ChatMessage)));
      });
      return () => unsub();
    } else {
      setMessages([]);
    }
  }, [activeChat]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Fetch TODOs
  useEffect(() => {
    if (user) {
      const unsub = onSnapshot(collection(db, 'todo'), (snap) => {
        setTodoItems(snap.docs.map(d => ({ id: d.id, ...d.data() } as TodoItem)));
      });
      return () => unsub();
    }
  }, [user]);

  // Admin Fetch & Seeding
  useEffect(() => {
    if (profile?.role === 'admin') {
      const seedTodos = async () => {
        try {
          const snap = await getDocs(collection(db, 'todo'));
          const existingTasks = snap.docs.map(d => d.data().task);
          
          const initialTodos = [
            { task: 'הקמת תשתית Firebase (Auth & Firestore)', completed: true, version: '0.0.1', createdAt: new Date().toISOString() },
            { task: 'מימוש התחברות גוגל', completed: true, version: '0.0.1', createdAt: new Date().toISOString() },
            { task: 'יצירת ממשק צ\'אט RTL', completed: true, version: '0.0.1', createdAt: new Date().toISOString() },
            { task: 'הוספת תגית גרסה ויומן אירועים', completed: true, version: '0.0.1', createdAt: new Date().toISOString() },
            { task: 'הוספת חלון אודות', completed: true, version: '0.0.1', createdAt: new Date().toISOString() },
            { task: 'אלגוריתם יישום 50 שערי בינה (מנוע תוכן)', completed: true, version: '0.0.2', createdAt: new Date().toISOString() },
            { task: 'ניהול התקדמות משתמש (User Journey)', completed: true, version: '0.0.2', createdAt: new Date().toISOString() },
            { task: 'ממשק ויזואלי של 50 השערים (Gates Map)', completed: true, version: '0.0.3', createdAt: new Date().toISOString() },
            { task: 'איחוד משתמשים לשיחה קבוצתית (שולחן ישיבה)', completed: true, version: '0.0.3', createdAt: new Date().toISOString() },
            { task: 'שיפור דיוק חישוב הטוקנים', completed: false, version: '0.0.4', createdAt: new Date().toISOString() },
            { task: 'הוספת תמיכה בקבצים ותמונות בצ\'אט', completed: false, version: '0.0.5', createdAt: new Date().toISOString() }
          ];

          for (const todo of initialTodos) {
            if (!existingTasks.includes(todo.task)) {
              await addDoc(collection(db, 'todo'), todo);
            }
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, 'todo');
        }
      };
      seedTodos();

      if (isAdminOpen) {
        const unsubUsers = onSnapshot(collection(db, 'users'), (snap) => {
          setAllUsers(snap.docs.map(d => d.data() as UserProfile));
        });
        const unsubLogs = onSnapshot(query(collection(db, 'logs'), orderBy('timestamp', 'desc')), (snap) => {
          setAllLogs(snap.docs.map(d => ({ id: d.id, ...d.data() } as SystemLog)));
        });
        return () => {
          unsubUsers();
          unsubLogs();
        };
      }
    }
  }, [profile, isAdminOpen]);

  // Meeting Table Listener
  useEffect(() => {
    if (user && isMeetingTableOpen) {
      const q = query(collection(db, 'meeting_table'), orderBy('createdAt', 'desc'), limit(50));
      const unsub = onSnapshot(q, (snap) => {
        const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() } as ChatMessage)).reverse();
        setMeetingMessages(msgs);
      });
      return unsub;
    }
  }, [user, isMeetingTableOpen]);

  const handleNewChat = async () => {
    if (!user) return;
    try {
      const docRef = await addDoc(collection(db, 'chats'), {
        userId: user.uid,
        title: 'שיחה חדשה',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      setActiveChat({ id: docRef.id, userId: user.uid, title: 'שיחה חדשה', createdAt: '', updatedAt: '' });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'chats');
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!input.trim() || !user || isSending) return;

    if (isMeetingTableOpen) {
      try {
        await addDoc(collection(db, 'meeting_table'), {
          uid: user.uid,
          displayName: profile?.displayName,
          photoURL: profile?.photoURL,
          content: input,
          createdAt: serverTimestamp()
        });
        setInput('');
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, 'meeting_table');
      }
      return;
    }

    let currentChat = activeChat;
    if (!currentChat) {
      const docRef = await addDoc(collection(db, 'chats'), {
        userId: user.uid,
        title: input.slice(0, 30) + '...',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      currentChat = { id: docRef.id, userId: user.uid, title: input.slice(0, 30), createdAt: '', updatedAt: '' };
      setActiveChat(currentChat);
    }

    const userMsg = input;
    setInput('');
    setIsSending(true);

    try {
      // Add user message to Firestore
      await addDoc(collection(db, 'chats', currentChat.id, 'messages'), {
        chatId: currentChat.id,
        role: 'user',
        content: userMsg,
        tokens: 0,
        createdAt: new Date().toISOString()
      });

      // Update chat title if it's the first message
      if (messages.length === 0) {
        await updateDoc(doc(db, 'chats', currentChat.id), {
          title: userMsg.slice(0, 30) + (userMsg.length > 30 ? '...' : ''),
          updatedAt: new Date().toISOString()
        });
      } else {
        await updateDoc(doc(db, 'chats', currentChat.id), {
          updatedAt: new Date().toISOString()
        });
      }

      // Generate AI response
      const history = messages.map(m => ({ role: m.role, content: m.content }));
      history.push({ role: 'user', content: userMsg });
      
      const { text, usage } = await generateChatResponse(history, profile?.currentGate || 1);

      // Add AI message to Firestore
      await addDoc(collection(db, 'chats', currentChat.id, 'messages'), {
        chatId: currentChat.id,
        role: 'model',
        content: text,
        tokens: usage?.totalTokenCount || 0,
        createdAt: new Date().toISOString()
      });

      // Update user tokens
      if (usage?.totalTokenCount) {
        await updateDoc(doc(db, 'users', user.uid), {
          tokensUsed: increment(usage.totalTokenCount)
        });
      }

      // Log action
      await addDoc(collection(db, 'logs'), {
        userId: user.uid,
        action: 'CHAT_MESSAGE',
        details: `User sent message in chat ${currentChat.id}`,
        timestamp: new Date().toISOString()
      });

    } catch (error) {
      console.error(error);
    } finally {
      setIsSending(false);
    }
  };

  const handleAdvanceGate = async () => {
    if (!user || !profile) return;
    const nextGate = (profile.currentGate || 1) + 1;
    if (nextGate > 50) return;

    try {
      await updateDoc(doc(db, 'users', user.uid), {
        currentGate: nextGate
      });
      
      // Log the event
      await addDoc(collection(db, 'logs'), {
        userId: user.uid,
        action: 'GATE_ADVANCE',
        details: `המשתמש עלה לשער ${nextGate}`,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'users');
    }
  };

  const toggleTodo = async (id: string, completed: boolean) => {
    if (profile?.role !== 'admin') return;
    await updateDoc(doc(db, 'todo', id), { completed: !completed });
  };

  if (authLoading) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-gray-50">
        <motion.div 
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
          className="w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full"
        />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-gradient-to-br from-indigo-50 to-emerald-50 p-4" dir="rtl">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white p-8 rounded-3xl shadow-xl max-w-md w-full text-center space-y-6"
        >
          <div className="w-20 h-20 bg-indigo-600 rounded-2xl mx-auto flex items-center justify-center text-white shadow-lg">
            <MessageSquare size={40} />
          </div>
          <h1 className="text-3xl font-bold text-gray-800">I50Gates - 50 שערי בינה</h1>
          <p className="text-gray-600 leading-relaxed">
            ברוכים הבאים למערכת הבינה המלאכותית המתקדמת. 
            התחברו כדי להתחיל במסע הרוחני שלכם.
          </p>
          <Button onClick={signInWithGoogle} className="w-full py-4 text-lg">
            <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/action/google.svg" className="w-6 h-6 ml-2" alt="Google" />
            התחברות עם גוגל
          </Button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="h-screen flex bg-gray-50 text-gray-800 overflow-hidden" dir="rtl">
      
      {/* Sidebar */}
      <AnimatePresence>
        {isSidebarOpen && (
          <motion.aside 
            initial={{ x: 300 }}
            animate={{ x: 0 }}
            exit={{ x: 300 }}
            className="w-80 bg-white border-l flex flex-col shadow-lg z-40 relative"
          >
            <div className="p-4 border-b flex items-center justify-between bg-indigo-600 text-white">
              <div className="flex items-center gap-2">
                <MessageSquare size={24} />
                <span className="font-bold text-lg">היסטוריית שיחות</span>
              </div>
              <button onClick={() => setIsSidebarOpen(false)} className="lg:hidden p-1 hover:bg-white/20 rounded">
                <X size={20} />
              </button>
            </div>

            <div className="p-4">
              <Button onClick={handleNewChat} className="w-full justify-start gap-2 py-3">
                <Plus size={20} />
                שיחה חדשה
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {chats.map(chat => (
                <button
                  key={chat.id}
                  onClick={() => setActiveChat(chat)}
                  className={cn(
                    "w-full text-right p-3 rounded-xl transition-all flex items-center gap-3 group",
                    activeChat?.id === chat.id ? "bg-indigo-50 text-indigo-700 font-medium" : "hover:bg-gray-100"
                  )}
                >
                  <History size={18} className="text-gray-400 group-hover:text-indigo-500" />
                  <span className="truncate flex-1">{chat.title}</span>
                </button>
              ))}
            </div>

            <div className="p-4 border-t bg-gray-50 space-y-2">
              <button 
                onClick={() => { setIsMeetingTableOpen(!isMeetingTableOpen); setIsSidebarOpen(false); }}
                className={cn(
                  "w-full flex items-center gap-3 p-2 rounded-lg transition-all",
                  isMeetingTableOpen ? "bg-indigo-600 text-white shadow-lg" : "hover:bg-gray-200 text-gray-700"
                )}
              >
                <Users size={18} />
                <span className="font-medium">שולחן ישיבה</span>
                {isMeetingTableOpen && <div className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse mr-auto" />}
              </button>

              <button 
                onClick={() => { setIsGatesMapOpen(true); setIsSidebarOpen(false); }}
                className="w-full flex items-center gap-3 p-2 hover:bg-gray-200 rounded-lg transition-all text-gray-700"
              >
                <Map size={18} />
                <span className="font-medium">מפת 50 השערים</span>
              </button>

              <button 
                onClick={() => { setIsCrossRefOpen(true); setIsSidebarOpen(false); }}
                className="w-full flex items-center gap-3 p-2 hover:bg-gray-200 rounded-lg transition-all text-gray-700"
              >
                <Code size={18} />
                <span className="font-medium">לוח בקרה מוצלב</span>
              </button>

              {profile?.role === 'admin' && (
                <button onClick={() => setIsAdminOpen(true)} className="w-full flex items-center gap-3 p-2 hover:bg-indigo-100 rounded-lg text-indigo-700 transition-colors">
                  <Shield size={18} />
                  <span>ניהול מערכת</span>
                </button>
              )}
              <button onClick={() => setIsTodoOpen(true)} className="w-full flex items-center gap-3 p-2 hover:bg-gray-200 rounded-lg transition-colors">
                <CheckSquare size={18} />
                <span>רשימת TODO</span>
              </button>
              <button onClick={() => setIsAboutOpen(true)} className="w-full flex items-center gap-3 p-2 hover:bg-gray-200 rounded-lg transition-colors">
                <Info size={18} />
                <span>אודות</span>
              </button>
              <button onClick={logout} className="w-full flex items-center gap-3 p-2 hover:bg-rose-100 text-rose-600 rounded-lg transition-colors">
                <LogOut size={18} />
                <span>התנתקות</span>
              </button>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 relative">
        
        {/* Header */}
        <header className="h-16 bg-white border-b flex items-center justify-between px-4 shadow-sm z-30">
          <div className="flex items-center gap-4">
            {!isSidebarOpen && (
              <button onClick={() => setIsSidebarOpen(true)} className="p-2 hover:bg-gray-100 rounded-lg">
                <Menu size={24} />
              </button>
            )}
            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-xl text-indigo-600">I50Gates</h1>
                <button 
                  onClick={() => setIsChangelogOpen(true)}
                  className="relative group"
                >
                  <div className="absolute -inset-1 bg-emerald-400 rounded-full blur opacity-25 group-hover:opacity-50 transition duration-1000 group-hover:duration-200 animate-pulse"></div>
                  <div className="relative bg-emerald-100 text-emerald-700 text-[10px] px-2 py-0.5 rounded-full font-bold border border-emerald-200">
                    v0.0.4
                  </div>
                </button>
              </div>
              {isMeetingTableOpen && <span className="text-[10px] text-emerald-600 font-bold animate-pulse">● שולחן ישיבה פעיל</span>}
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden sm:flex items-center gap-2 bg-indigo-50 px-3 py-1.5 rounded-full text-indigo-700 font-medium text-sm">
              <span className="text-lg">💎</span>
              <span>{formatNumber(profile?.tokensUsed || 0)} טוקנים</span>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-left hidden md:block">
                <p className="text-sm font-bold leading-none">{profile?.displayName}</p>
                <p className="text-xs text-gray-500">{profile?.role === 'admin' ? 'מנהל' : 'משתמש'}</p>
              </div>
              <img src={profile?.photoURL} className="w-10 h-10 rounded-full border-2 border-indigo-100" alt="User" />
            </div>
          </div>
        </header>

        {/* Chat Area */}
        <div className="flex-1 overflow-y-auto p-4 md:p-8 space-y-6">
          {isMeetingTableOpen ? (
            <div className="max-w-4xl mx-auto space-y-6">
              <div className="bg-emerald-50 border border-emerald-100 p-4 rounded-2xl text-center mb-8">
                <h3 className="text-emerald-800 font-bold flex items-center justify-center gap-2">
                  <Users size={20} />
                  שולחן ישיבה - דיון קבוצתי
                </h3>
                <p className="text-emerald-600 text-sm mt-1">כל המשתמשים המחוברים רואים את ההודעות כאן בזמן אמת</p>
              </div>
              {meetingMessages.map((msg) => (
                <motion.div 
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  key={msg.id} 
                  className={cn(
                    "flex gap-4",
                    msg.uid === user.uid ? "flex-row-reverse" : ""
                  )}
                >
                  <img src={msg.photoURL} className="w-10 h-10 rounded-xl shadow-sm" alt="User" />
                  <div className={cn(
                    "p-4 rounded-2xl shadow-sm max-w-[85%]",
                    msg.uid === user.uid ? "bg-indigo-600 text-white rounded-tr-none" : "bg-white border rounded-tl-none"
                  )}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-bold opacity-80">{msg.displayName}</span>
                      <span className="text-[10px] opacity-50">
                        {msg.createdAt && typeof msg.createdAt.toDate === 'function' 
                          ? format(msg.createdAt.toDate(), 'HH:mm') 
                          : typeof msg.createdAt === 'string' 
                            ? format(new Date(msg.createdAt), 'HH:mm')
                            : ''}
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed">{msg.content}</p>
                  </div>
                </motion.div>
              ))}
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center space-y-6 max-w-2xl mx-auto opacity-60">
              <div className="w-24 h-24 bg-indigo-100 rounded-full flex items-center justify-center text-indigo-600">
                <MessageSquare size={48} />
              </div>
              <div>
                <h2 className="text-2xl font-bold">איך אוכל לעזור לך היום?</h2>
                <p className="text-gray-600 mt-2">
                  אני כאן כדי להדריך אותך דרך 50 שערי הבינה. 
                  שאל אותי כל דבר על רוחניות, חכמה או תיקון המידות.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
                {["מהם 50 שערי בינה?", "איך מתחילים מסע רוחני?", "ספר לי על שער הפשט", "איך משפרים את המידות?"].map(q => (
                  <button 
                    key={q} 
                    onClick={() => setInput(q)}
                    className="p-4 bg-white border rounded-2xl hover:border-indigo-400 hover:bg-indigo-50 transition-all text-right"
                  >
                    {q}
                  </button>
                ))}
              </div>

              {/* Daily Mission Card */}
              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="w-full bg-gradient-to-br from-indigo-600 to-violet-700 p-6 rounded-3xl text-white shadow-xl relative overflow-hidden group"
              >
                <div className="absolute top-0 right-0 p-8 opacity-10 group-hover:scale-110 transition-transform">
                  <Star size={120} />
                </div>
                <div className="relative z-10">
                  <div className="flex items-center gap-2 mb-4">
                    <div className="p-2 bg-white/20 rounded-lg">
                      <Star size={20} className="text-yellow-300" />
                    </div>
                    <span className="font-bold tracking-wide uppercase text-xs opacity-80">משימה יומית - שער {profile?.currentGate || 1}</span>
                  </div>
                  <h3 className="text-xl font-bold mb-2">
                    {GATES_DATA.find(g => g.id === (profile?.currentGate || 1))?.name || 'התבוננות במציאות'}
                  </h3>
                  <p className="text-indigo-100 text-sm leading-relaxed mb-6">
                    היום עליך להקדיש 10 דקות להתבוננות שקטה בעולם סביבך. נסה לזהות את החכמה הטמונה בפרטים הקטנים ביותר של הבריאה.
                  </p>
                  <Button 
                    onClick={() => setInput(`ספר לי עוד על המשימה היומית של שער ${profile?.currentGate || 1}`)}
                    className="bg-white text-indigo-600 hover:bg-indigo-50 font-bold px-6"
                  >
                    אני רוצה להתחיל
                  </Button>
                </div>
              </motion.div>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                key={msg.id} 
                className={cn(
                  "flex gap-4 max-w-4xl mx-auto",
                  msg.role === 'user' ? "flex-row-reverse" : ""
                )}
              >
                <div className={cn(
                  "w-10 h-10 rounded-xl flex-shrink-0 flex items-center justify-center shadow-sm",
                  msg.role === 'user' ? "bg-indigo-600 text-white" : "bg-emerald-600 text-white"
                )}>
                  {msg.role === 'user' ? <UserIcon size={20} /> : <Code size={20} />}
                </div>
                <div className={cn(
                  "p-4 rounded-2xl shadow-sm max-w-[85%] leading-relaxed",
                  msg.role === 'user' ? "bg-indigo-50 text-indigo-900 rounded-tr-none" : "bg-white border rounded-tl-none"
                )}>
                  <div className="markdown-body prose prose-indigo max-w-none">
                    <Markdown>{msg.content}</Markdown>
                  </div>
                  {msg.tokens > 0 && (
                    <div className="mt-2 pt-2 border-t border-gray-100 text-[10px] text-gray-400 flex justify-between">
                      <span>{format(new Date(msg.createdAt), 'HH:mm')}</span>
                      <span>{msg.tokens} טוקנים</span>
                    </div>
                  )}
                </div>
              </motion.div>
            ))
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Area */}
        <div className="p-4 bg-white border-t">
          <form onSubmit={handleSendMessage} className="max-w-4xl mx-auto relative">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
              placeholder="כתוב הודעה..."
              className="w-full p-4 pr-4 pl-14 bg-gray-50 border rounded-2xl focus:ring-2 focus:ring-indigo-500 focus:bg-white outline-none transition-all resize-none min-h-[60px] max-h-[200px]"
              rows={1}
            />
            <button 
              type="submit"
              disabled={!input.trim() || isSending}
              className="absolute left-3 bottom-3 p-3 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 disabled:opacity-50 disabled:pointer-events-none transition-all shadow-md"
            >
              {isSending ? (
                <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1 }}><History size={20} /></motion.div>
              ) : (
                <Send size={20} />
              )}
            </button>
          </form>
          <p className="text-center text-[10px] text-gray-400 mt-2">
            מערכת I50Gates עשויה להציג מידע לא מדויק. בדוק תמיד מקורות מוסמכים.
          </p>
        </div>
      </main>

      {/* --- Modals --- */}

      {/* Changelog */}
      <Modal isOpen={isChangelogOpen} onClose={() => setIsChangelogOpen(false)} title="יומן עדכונים - v0.0.4">
        <div className="prose prose-indigo max-w-none">
          <Markdown>{`
### גרסה 0.0.3 - מפה וקהילה
- **מפת 50 השערים**: ממשק ויזואלי חדש המציג את כל 50 השערים בחלוקה לקטגוריות.
- **שולחן ישיבה**: מצב שיחה קבוצתית בזמן אמת לכל המשתמשים.
- **שיפורי UI**: תגית גרסה משודרגת עם אפקט פעימה ועיצוב מודרני.
- **ניהול התקדמות**: הטמעת שדה \`currentGate\` למשתמשים.

### גרסה 0.0.2 - אלגוריתם 50 שערי בינה
- **אלגוריתם יישום**: הוספת תוכנית עבודה מפורטת למימוש כל התכנים מתיקיית docs.
- **מבנה נתונים**: הגדרת שלבי הפיתוח להטמעת "מנוע השערים" וניהול התקדמות משתמש.
- **שיפורי TODO**: עדכון רשימת המשימות עם יעדים ברורים לשדרוג ה-AI והממשק הוויזואלי.

### גרסה 0.0.1 - השקה ראשונית
- **ממשק משתמש חדש**: עיצוב מודרני, נקי ותומך RTL מלא.
- **חיבור גוגל**: כניסה מאובטחת ושמירת פרופיל.
- **ניהול שיחות**: היסטוריה מלאה מסונכרנת לענן.
- **מונה טוקנים**: מעקב בזמן אמת אחרי השימוש בבינה המלאכותית.
- **50 שערי בינה**: מנוע AI מותאם אישית עם הנחיות רוחניות.
- **מערכת אדמין**: כלי ניהול למנהלי המערכת.
- **TODO & Changelog**: שקיפות מלאה על פיתוח המערכת.
          `}</Markdown>
        </div>
      </Modal>

      {/* Gates Map */}
      <Modal isOpen={isGatesMapOpen} onClose={() => setIsGatesMapOpen(false)} title="מפת I50Gates - 50 שערי בינה">
        <div className="space-y-8">
          <div className="bg-indigo-50 p-4 rounded-2xl flex items-center justify-between">
            <div>
              <h3 className="font-bold text-indigo-900">התקדמות נוכחית: שער {profile?.currentGate || 1}</h3>
              <p className="text-indigo-600 text-xs">המשך ללמוד ולהתפתח כדי לפתוח שערים נוספים</p>
            </div>
            <Button 
              onClick={handleAdvanceGate} 
              disabled={(profile?.currentGate || 1) >= 50}
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              עלה לשער הבא
            </Button>
          </div>

          <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 p-2">
            {GATES_DATA.map((gate) => (
              <motion.button
                whileHover={{ scale: 1.1 }}
                whileTap={{ scale: 0.9 }}
                key={gate.id}
                className={cn(
                  "aspect-square rounded-lg flex items-center justify-center text-xs font-bold shadow-sm transition-all relative group",
                  gate.id <= (profile?.currentGate || 1) ? "bg-indigo-600 text-white" : "bg-gray-100 text-gray-400"
                )}
                title={gate.name}
              >
                {gate.id}
                <div className="absolute bottom-full mb-2 hidden group-hover:block w-32 bg-gray-900 text-white p-2 rounded text-[10px] z-50 pointer-events-none">
                  <p className="font-bold">{gate.name}</p>
                  <p className="opacity-70">{gate.category}</p>
                </div>
              </motion.button>
            ))}
          </div>

          <div className="border-t pt-6">
            <h4 className="font-bold mb-4 flex items-center gap-2">
              <Code size={18} className="text-indigo-600" />
              טבלאות מוצלבות (מדע, טכנולוגיה, פסיכולוגיה)
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b">
                    <th className="p-2 border-r">שער</th>
                    <th className="p-2 border-r">מדע</th>
                    <th className="p-2 border-r">טכנולוגיה</th>
                    <th className="p-2">פסיכולוגיה</th>
                  </tr>
                </thead>
                <tbody>
                  {[1, 2, 3, 4, 5].map(i => (
                    <tr key={i} className="border-b hover:bg-gray-50">
                      <td className="p-2 border-r font-bold">שער {i}</td>
                      <td className="p-2 border-r">פיזיקה בסיסית</td>
                      <td className="p-2 border-r">כלים פשוטים</td>
                      <td className="p-2">מודעות עצמית</td>
                    </tr>
                  ))}
                  <tr className="bg-gray-50 italic text-gray-400">
                    <td colSpan={4} className="p-2 text-center">... המשך הטבלה ייפתח בשערים מתקדמים ...</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 justify-center text-[10px] font-bold uppercase tracking-wider">
            <div className="flex items-center gap-1"><div className="w-3 h-3 bg-indigo-600 rounded"></div> הושלם</div>
            <div className="flex items-center gap-1"><div className="w-3 h-3 bg-gray-100 rounded"></div> טרם נפתח</div>
          </div>
        </div>
      </Modal>

      {/* About */}
      <Modal isOpen={isAboutOpen} onClose={() => setIsAboutOpen(false)} title="אודות המערכת">
        <div className="space-y-6 text-center">
          <div className="w-24 h-24 bg-indigo-600 rounded-3xl mx-auto flex items-center justify-center text-white shadow-xl rotate-3">
            <Code size={48} />
          </div>
          <div>
            <h3 className="text-2xl font-bold">לאון יעקובוב (AnLoMinus)</h3>
            <p className="text-gray-500">מפתח פול-סטאק ומומחה בינה מלאכותית</p>
          </div>
          
          <div className="grid grid-cols-2 gap-3">
            <a href="https://www.linkedin.com/in/anlominus/" target="_blank" className="flex items-center justify-center gap-2 p-2 bg-blue-50 text-blue-700 rounded-xl hover:bg-blue-100 transition-colors text-xs">
              <Linkedin size={16} /> LinkedIn
            </a>
            <a href="https://github.com/Anlominus" target="_blank" className="flex items-center justify-center gap-2 p-2 bg-gray-100 text-gray-800 rounded-xl hover:bg-gray-200 transition-colors text-xs">
              <Github size={16} /> GitHub
            </a>
            <a href="https://www.facebook.com/AnlominusX" target="_blank" className="flex items-center justify-center gap-2 p-2 bg-blue-50 text-blue-800 rounded-xl hover:bg-blue-100 transition-colors text-xs">
              <Facebook size={16} /> Facebook
            </a>
            <a href="https://codepen.io/Anlominus" target="_blank" className="flex items-center justify-center gap-2 p-2 bg-amber-50 text-amber-800 rounded-xl hover:bg-amber-100 transition-colors text-xs">
              <Code size={16} /> CodePen
            </a>
            <a href="https://github.com/AnLoMinus?tab=repositories" target="_blank" className="flex items-center justify-center gap-2 p-2 bg-slate-100 text-slate-800 rounded-xl hover:bg-slate-200 transition-colors text-xs">
              <Github size={16} /> Repos
            </a>
            <a href="mailto:GlobalElite8200@gmail.com" className="flex items-center justify-center gap-2 p-2 bg-rose-50 text-rose-700 rounded-xl hover:bg-rose-100 transition-colors text-xs">
              <Settings size={16} /> Email
            </a>
            <a href="https://ai.studio/apps/ce617426-0bda-49c2-ab88-c18edf4e8ac2?fullscreenApplet=true" target="_blank" className="col-span-2 flex items-center justify-center gap-2 p-2 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 transition-colors text-xs font-bold">
              <ExternalLink size={16} /> כניסה למערכת (Live App)
            </a>
          </div>

          <div className="pt-6 border-t">
            <p className="text-sm font-medium mb-4">ליצירת קשר בוואטסאפ:</p>
            <a 
              href="https://wa.me/972543285967" 
              target="_blank"
              className="inline-flex items-center gap-2 px-6 py-3 bg-emerald-500 text-white rounded-full font-bold shadow-lg hover:bg-emerald-600 transition-all hover:scale-105"
            >
              <Phone size={20} />
              054-328-5967
            </a>
          </div>
          <div className="text-[10px] text-gray-400 pt-4 border-t">
            כל הזכויות שמורות © 2026 | I50Gates
          </div>
        </div>
      </Modal>

      {/* Cross-Reference Dashboard */}
      <Modal isOpen={isCrossRefOpen} onClose={() => setIsCrossRefOpen(false)} title="לוח בקרה מוצלב - חכמה וטכנולוגיה">
        <div className="space-y-8">
          <div className="bg-indigo-50 p-4 rounded-2xl">
            <p className="text-indigo-900 text-sm leading-relaxed">
              כאן ניתן לראות את הקשרים הנסתרים בין חכמת התורה והקבלה לבין תחומי המדע, הטכנולוגיה והפסיכולוגיה המודרניים.
            </p>
          </div>

          {CROSS_REF_TABLES.map((table, idx) => (
            <div key={idx} className="border rounded-2xl overflow-hidden shadow-sm">
              <div className="bg-gray-50 p-3 border-b font-bold text-indigo-900 flex items-center gap-2 text-sm">
                <div className="w-2 h-2 bg-indigo-600 rounded-full"></div>
                {table.title}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right text-[10px] border-collapse">
                  <thead>
                    <tr className="bg-white border-b">
                      {table.headers.map((h, i) => (
                        <th key={i} className="p-2 border-r last:border-r-0 font-bold opacity-70">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.map((row, i) => (
                      <tr key={i} className="border-b last:border-b-0 hover:bg-indigo-50/30 transition-colors">
                        {row.map((cell, j) => (
                          <td key={j} className="p-2 border-r last:border-r-0">{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </Modal>

      {/* TODO List */}
      <Modal isOpen={isTodoOpen} onClose={() => setIsTodoOpen(false)} title="תכניות לעתיד (TODO)">
        <div className="space-y-4">
          {todoItems.length === 0 ? (
            <p className="text-gray-500 text-center py-8">אין פריטים ברשימה כרגע.</p>
          ) : (
            todoItems.sort((a, b) => Number(a.completed) - Number(b.completed)).map(item => (
              <div 
                key={item.id} 
                className={cn(
                  "flex items-center gap-4 p-4 rounded-xl border transition-all",
                  item.completed ? "bg-gray-50 opacity-60" : "bg-white shadow-sm border-indigo-100"
                )}
              >
                <button 
                  onClick={() => toggleTodo(item.id, item.completed)}
                  disabled={profile?.role !== 'admin'}
                  className={cn(
                    "w-6 h-6 rounded border-2 flex items-center justify-center transition-colors",
                    item.completed ? "bg-emerald-500 border-emerald-500 text-white" : "border-gray-300 hover:border-indigo-500"
                  )}
                >
                  {item.completed && <CheckSquare size={16} />}
                </button>
                <span className={cn("flex-1", item.completed && "line-through")}>{item.task}</span>
                <span className="text-[10px] bg-gray-100 px-2 py-1 rounded text-gray-500">{item.version}</span>
              </div>
            ))
          )}
          {profile?.role === 'admin' && (
            <div className="pt-4 border-t">
              <p className="text-xs text-gray-400 text-center">רק מנהלים יכולים לסמן משימות כבוצעו.</p>
            </div>
          )}
        </div>
      </Modal>

      {/* Admin Dashboard */}
      <Modal isOpen={isAdminOpen} onClose={() => setIsAdminOpen(false)} title="לוח בקרה למנהלים">
        <div className="space-y-8">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-bold flex items-center gap-2">
              <Shield className="text-indigo-600" />
              ממשק ניהול מערכת
            </h3>
            <div className="flex gap-2">
              <div className="bg-indigo-50 px-3 py-1 rounded-lg text-indigo-700 text-[10px] font-bold">
                סה"כ משתמשים: {allUsers.length}
              </div>
              <div className="bg-green-50 px-3 py-1 rounded-lg text-green-700 text-[10px] font-bold">
                פעילים כעת: {allUsers.filter(u => u.isOnline).length}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              <div className="bg-white border rounded-2xl overflow-hidden shadow-sm">
                <div className="p-3 border-b bg-gray-50 font-bold text-sm">ניהול משתמשים והתקדמות גלובלית</div>
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b bg-white">
                        <th className="p-3">משתמש</th>
                        <th className="p-3">שער נוכחי</th>
                        <th className="p-3">טוקנים</th>
                        <th className="p-3">סטטוס</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allUsers.map(u => (
                        <tr key={u.uid} className="border-b hover:bg-gray-50 transition-colors">
                          <td className="p-3 flex items-center gap-2">
                            <img src={u.photoURL} className="w-6 h-6 rounded-full" alt="" />
                            <div>
                              <div className="font-bold">{u.displayName}</div>
                              <div className="text-[8px] text-gray-400">{u.email}</div>
                            </div>
                          </td>
                          <td className="p-3">
                            <div className="flex items-center gap-2">
                              <div className="w-12 bg-gray-100 h-1.5 rounded-full overflow-hidden">
                                <div className="bg-indigo-600 h-full" style={{ width: `${(u.currentGate || 1) * 2}%` }}></div>
                              </div>
                              <span className="font-bold">{u.currentGate || 1}</span>
                            </div>
                          </td>
                          <td className="p-3 font-mono text-[10px]">{u.tokensUsed?.toLocaleString() || 0}</td>
                          <td className="p-3">
                            {u.isOnline ? (
                              <span className="flex items-center gap-1 text-green-600 text-[10px] font-bold">
                                <div className="w-1.5 h-1.5 bg-green-600 rounded-full animate-pulse"></div> מחובר
                              </span>
                            ) : (
                              <span className="text-gray-400 text-[10px]">לא מחובר</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="space-y-6">
              <div className="bg-white border rounded-2xl p-4 shadow-sm">
                <h3 className="font-bold mb-4 text-sm flex items-center gap-2">
                  <History size={16} className="text-indigo-600" />
                  יומן פעילות אחרון
                </h3>
                <div className="space-y-3 max-h-[300px] overflow-y-auto pr-2">
                  {allLogs.slice(0, 20).map(log => (
                    <div key={log.id} className="text-[9px] p-2 bg-gray-50 rounded-lg border-r-2 border-indigo-400">
                      <div className="flex justify-between opacity-50 mb-1">
                        <span>{log.userName || 'מערכת'}</span>
                        <span>{log.timestamp && typeof log.timestamp.toDate === 'function' ? format(log.timestamp.toDate(), 'HH:mm:ss') : (typeof log.timestamp === 'string' ? format(new Date(log.timestamp), 'HH:mm:ss') : '')}</span>
                      </div>
                      <div className="font-medium">{log.action}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </Modal>

    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
