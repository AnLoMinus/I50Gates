export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  role: 'admin' | 'user';
  tokensUsed: number;
  lastLogin: string;
  currentGate?: number;
  isOnline?: boolean;
}

export interface ChatSession {
  id: string;
  userId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  chatId?: string;
  role: 'user' | 'model';
  content: string;
  tokens: number;
  createdAt: any; // Can be string or Firestore Timestamp
  uid?: string;
  displayName?: string;
  photoURL?: string;
}

export interface SystemLog {
  id: string;
  userId: string;
  userName?: string;
  action: string;
  details: string;
  timestamp: any; // Can be string or Firestore Timestamp
}

export interface TodoItem {
  id: string;
  task: string;
  completed: boolean;
  version: string;
  createdAt: string;
}
