export interface User {
  id: string;
  username: string;
  password: string;
  fullName: string;
  role: 'admin' | 'user';
  assignedSites?: string[];
  assignedJournals: number[];
  canEdit: boolean;
  responsiblePersons: string[];
  address: string;
}

export interface AuthContextType {
  currentUser: User | null;
  login: (username: string, password: string) => boolean | Promise<boolean>;
  logout: () => void;
  isAdmin: boolean;
}
