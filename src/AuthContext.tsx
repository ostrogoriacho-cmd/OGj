import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { User, AuthContextType } from './types';

const AuthContext = createContext<AuthContextType | null>(null);

const STORAGE_KEY = 'haccp_users';
const CURRENT_USER_KEY = 'haccp_current_user';

// Начальные пользователи
const defaultUsers: User[] = [
  {
    id: '1',
    username: 'admin',
    password: 'admin123',
    fullName: 'Администратор Системы',
    role: 'admin',
    assignedJournals: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    canEdit: true,
    responsiblePersons: ['Иванов И.И.', 'Петров П.П.', 'Сидоров С.С.', 'Бармен А.', 'Бармен Б.', 'Повар В.'],
    address: 'г. Донецк, ул. Горького, 72',
  },
  {
    id: '2',
    username: 'ivanov',
    password: 'ivanov123',
    fullName: 'Иванов И.И.',
    role: 'user',
    assignedJournals: [1, 2, 3, 4, 9],
    canEdit: true,
    responsiblePersons: ['Иванов И.И.', 'Петров П.П.'],
    address: 'г. Донецк, ул. Горького, 72',
  },
  {
    id: '3',
    username: 'petrov',
    password: 'petrov123',
    fullName: 'Петров П.П.',
    role: 'user',
    assignedJournals: [1, 5, 7],
    canEdit: true,
    responsiblePersons: ['Петров П.П.', 'Сидоров С.С.'],
    address: 'г. Донецк, ул. Горького, 72',
  },
  {
    id: '4',
    username: 'sidorov',
    password: 'sidorov123',
    fullName: 'Сидоров С.С.',
    role: 'user',
    assignedJournals: [6, 8, 10],
    canEdit: false,
    responsiblePersons: ['Сидоров С.С.', 'Бармен А.', 'Бармен Б.'],
    address: 'г. Донецк, ул. Горького, 72',
  },
];

export function AuthProvider({ children }: { children: ReactNode }) {
  const [users, setUsers] = useState<User[]>(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? JSON.parse(stored) : defaultUsers;
  });

  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    const stored = localStorage.getItem(CURRENT_USER_KEY);
    return stored ? JSON.parse(stored) : null;
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(users));
  }, [users]);

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(currentUser));
    } else {
      localStorage.removeItem(CURRENT_USER_KEY);
    }
  }, [currentUser]);

  const login = (username: string, password: string): boolean => {
    const user = users.find(u => u.username === username && u.password === password);
    if (user) {
      setCurrentUser(user);
      return true;
    }
    return false;
  };

  const logout = () => {
    setCurrentUser(null);
  };

  const isAdmin = currentUser?.role === 'admin';

  return (
    <AuthContext.Provider value={{ currentUser, login, logout, isAdmin }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}

export function useUsers() {
  const [users, setUsers] = useState<User[]>(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? JSON.parse(stored) : defaultUsers;
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(users));
  }, [users]);

  const addUser = (user: Omit<User, 'id'>) => {
    const newUser = { ...user, id: Date.now().toString() };
    setUsers(prev => [...prev, newUser]);
  };

  const updateUser = (id: string, updates: Partial<User>) => {
    setUsers(prev => prev.map(u => u.id === id ? { ...u, ...updates } : u));
  };

  const deleteUser = (id: string) => {
    setUsers(prev => prev.filter(u => u.id !== id));
  };

  return { users, addUser, updateUser, deleteUser };
}
