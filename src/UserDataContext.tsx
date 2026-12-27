import { createContext, useContext, ReactNode } from 'react';
import { useAuth } from './AuthContext';

interface UserDataContextType {
  responsiblePersons: string[];
  address: string;
  canEdit: boolean;
}

const UserDataContext = createContext<UserDataContextType>({
  responsiblePersons: [],
  address: '',
  canEdit: false,
});

export function UserDataProvider({ children }: { children: ReactNode }) {
  const { currentUser } = useAuth();

  const value: UserDataContextType = {
    responsiblePersons: currentUser?.responsiblePersons || [],
    address: currentUser?.address || '',
    canEdit: currentUser?.canEdit || false,
  };

  return (
    <UserDataContext.Provider value={value}>
      {children}
    </UserDataContext.Provider>
  );
}

export function useUserData() {
  return useContext(UserDataContext);
}
