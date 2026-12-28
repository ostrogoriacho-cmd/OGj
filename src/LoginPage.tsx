import { connected,explain } from './api';
import { useState } from 'react';
import { ArrowRight, Flame, Eye, EyeOff, UserCircle2, ShieldCheck } from 'lucide-react';
import { useAuth, demoAccounts } from './AuthContext';

export default function LoginPage() {
  const {login,setup} = useAuth();
  const [name,setName]=useState('');
  const [password,setPassword]=useState('');
  const [error,warn]=useState('');
  const [visible,show]=useState(false);
  async function tryLogin(u:string,p:string){
    try{
    if(!await login(u,p)) warn('Проверьте логин и пароль. Для изменённого аккаунта введите новые данные.');
    }catch(e){warn(explain(e))}
  }
  return <main className="og loginPage">
    <article>
      <div className="brand"><span><Flame size={25} fill="currentColor"/></span><strong>Остро<em>Горячо</em></strong></div>
      <h1>Журналы ХАССП</h1>
      <p className="footnote">{setup?'Первый запуск. Придумайте логин и пароль администратора для этого компьютера. Сохраните их у себя.':connected?'Рабочая база на этом компьютере. Войдите под своей учётной записью.':'Демо. Используйте только тестовые данные. Для работы запустите «Открыть журналы.cmd».'}</p>
      <form onSubmit={e=>{e.preventDefault();tryLogin(name,password)}}>
        <label className="field"><span>Логин</span><input value={name} onChange={e=>setName(e.target.value)}
          required placeholder="Введите логин" autoComplete="username"/></label>
        <div className="pwd"><label className="field"><span>Пароль</span>
          <input required type={visible?'text':'password'} placeholder={setup?'Минимум 10 символов':'Введите пароль'} value={password}
            autoComplete={setup?'new-password':'current-password'} onChange={e=>setPassword(e.target.value)}/></label>
          <button type="button" className="iconBtn" aria-label={visible?'Скрыть пароль':'Показать пароль'} onClick={()=>show(!visible)}>{visible?<EyeOff/>:<Eye/>}</button>
        </div>
        {error&&<p role="alert" className="danger">{error}</p>}
        <button type="submit" className="btn primary">{setup?'Создать администратора':'Войти в систему'}<ArrowRight/></button>
      </form>
      {!connected&&<><h3>Тестовые аккаунты</h3>
      <div className="demoUsers">{demoAccounts.map(u=>
        <button key={u.id} onClick={()=>tryLogin(u.username,u.password)}>
          {u.role==='admin'?<ShieldCheck size={18}/>:<UserCircle2 size={18}/>}
          <span>{u.id==='1'?'Администратор':u.fullName}<small>{u.role==='admin'?'Все журналы':u.canEdit?'Редактирование':'Только просмотр'}</small></span>
        </button>)}</div></>}
    </article>
  </main>
}
