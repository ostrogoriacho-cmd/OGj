import { connected, api, explain } from './api';
import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { User, AuthContextType } from './types';
import { ids } from './journals';
interface Accounts extends AuthContextType {
  setup?:boolean;
  users: User[];
  syncProfiles?:(data:{user:User;users:User[]})=>void;
  addUser: (u: Omit<User,'id'>)=>void|Promise<boolean>;
  updateUser: (id:string,data:Partial<User>)=>void|Promise<boolean>;
  deleteUser: (id:string)=>void|Promise<boolean>;
}

const AuthContext = createContext<Accounts | null>(null);

const STORAGE_KEY = 'haccp_users';
const CURRENT_USER_KEY = 'haccp_current_user';

// Начальные пользователи
export const demoAccounts: User[] = [
  {
    id: '1',
    username: 'admin',
    password: 'admin123',
    fullName: 'Администратор Системы',
    role: 'admin',
    assignedJournals: [...ids],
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


// Local demo accounts only. Production requires server-side access control.
function read<T>(key:string,fall:T):T{
  try { const raw=localStorage.getItem(key);return raw?JSON.parse(raw):fall; }catch{return fall;}
}
export function AuthProvider({children}:{children:ReactNode}){
  return connected?<ServerAccounts>{children}</ServerAccounts>:<DemoAccounts>{children}</DemoAccounts>
}
function ServerAccounts({children}:{children:ReactNode}){
  const [auth,set]=useState<{setup?:boolean;user?:User;users?:User[]}|null>(null);
  const [problem,warn]=useState('');
  useEffect(()=>{
    const reset=()=>set({});
    window.addEventListener('og-signout',reset);
    api('session').then(set).catch(e=>warn(explain(e)));
    return ()=>window.removeEventListener('og-signout',reset);
  },[]);
  if(!auth)return <main className="og loginPage"><article>{problem||'Открываем журналы…'}</article></main>;
  const login=async(username:string,password:string)=>{
    const data=await api('login',{username,password,setup:auth.setup});
    set(data);return true;
  };
  const logout=()=>{api('logout').then(()=>set({})).catch(e=>alert(explain(e)))};
  async function change(body:unknown){
    try{set(await api('users',body));return true;}catch(e){alert(explain(e));return false;}
  }
  function syncProfiles({user,users}:{user:User;users:User[]}){
    if(auth?.user?.id!==user.id){window.location.reload();return;}
    if(JSON.stringify(auth.users)!==JSON.stringify(users))set({user,users});
  }
  return <AuthContext.Provider value={{
    currentUser:auth.user||null,users:auth.users||[],setup:auth.setup,isAdmin:auth.user?.role==='admin',login,logout,syncProfiles,
    addUser:profile=>change({profile}),updateUser:(id,profile)=>change({profile,id}),deleteUser:id=>change({remove:true,id})
  }}>{children}</AuthContext.Provider>;
}
function DemoAccounts({children}:{children:ReactNode}){
  const [users,setUsers]=useState<User[]>(()=>read(STORAGE_KEY,demoAccounts));
  useEffect(()=>{
    const changed=(e:StorageEvent)=>{
      if(e.key===STORAGE_KEY||e.key===null)setUsers(read(STORAGE_KEY,demoAccounts));
    };
    window.addEventListener('storage',changed);
    return ()=>window.removeEventListener('storage',changed);
  },[]);
  const [uid,setUid]=useState<string|null>(()=>{
    const old=read<{id?:string}|null>(CURRENT_USER_KEY,null);
    if(old) return old.id||null;
    return location.protocol==='file:' && read<number>('og_logout',0)!==1?'1':null;
  });
  const currentUser=users.find(u=>u.id===uid)||null;
  const isAdmin=currentUser?.role==='admin';
  function login(username:string,password:string){
    const u=users.find(x=>x.username===username.trim() && x.password===password);
    if(!u) return false;
    setUid(u.id);
    try {localStorage.setItem(CURRENT_USER_KEY,JSON.stringify({id:u.id}));localStorage.removeItem('og_logout');} catch{}
    return true;
  }
  function logout(){
    setUid(null);
    try {localStorage.removeItem(CURRENT_USER_KEY);localStorage.setItem('og_logout','1');}catch{}
  }
  function update(next:User[]){
    if(!isAdmin)return;
    try{localStorage.setItem(STORAGE_KEY,JSON.stringify(next));setUsers(next);}
    catch{alert('Не удалось сохранить список пользователей в этом браузере.');}
  }
  const addUser=(u:Omit<User,'id'>)=>update([...users,{...u,id:crypto.randomUUID()}]);
  const updateUser=(id:string,data:Partial<User>)=>update(users.map(x=>x.id===id?{...x,...data}:x));
  const deleteUser=(id:string)=>{if(id!==uid)update(users.filter(x=>x.id!==id));};
  return <AuthContext.Provider value={{users,addUser,updateUser,deleteUser,currentUser,login,logout,isAdmin}}>{children}</AuthContext.Provider>;
}
export function useAuth(){
  const c=useContext(AuthContext);
  if(!c)throw new Error('AuthProvider missing');
  return c;
}
export const useUsers=useAuth;
