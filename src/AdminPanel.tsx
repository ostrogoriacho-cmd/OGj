import { connected } from './api';
import { useState } from 'react';
import { Plus,Pencil,Trash2 } from 'lucide-react';
import { User } from './types';
import { useUsers } from './AuthContext';
import { journals as builtins, customDefinition } from './journals';
import type { Site } from './model';

export default function AdminPanel({ onClose,sites }: { onClose: () => void; sites:Site[] }) {
  const { users, addUser, updateUser, deleteUser,currentUser } = useUsers();
  const journals=[...builtins,...sites.flatMap(p=>(p.customJournals||[]).map(j=>({
    ...customDefinition(j),title:p.name+' · '+j.title+(p.enabled.includes(j.id)?'':' (скрыт)')
  })))];
  const [showForm, setShowForm] = useState(false);
  const [editUser, setEditUser] = useState<User | null>(null);
  const [formData, setFormData] = useState({
    username: '',
    password: '',
    fullName: '',
    role: 'user' as 'admin' | 'user',
    assignedJournals: [] as number[], assignedSites:sites.map(s=>s.id),
    canEdit: true,
    responsiblePersons: [] as string[],
    address: '',
  });

  const [newPerson, setNewPerson] = useState('');
  const noAccess=formData.role!=='admin'&&(!formData.assignedSites.length||!formData.assignedJournals.length);

  const resetForm = () => {
    setFormData({
      username: '',
      password: '',
      fullName: '',
      role: 'user',
      assignedJournals: [], assignedSites:sites.map(s=>s.id),
      canEdit: true,
      responsiblePersons: [],
      address: '',
    });
    setEditUser(null);
    setNewPerson('');
  };

  const handleEdit = (user: User) => {
    setFormData({
      username: user.username,
      password: user.password,
      fullName: user.fullName,
      role: user.role,
      assignedJournals: user.assignedJournals, assignedSites:user.assignedSites || sites.map(s=>s.id),
      canEdit: user.canEdit,
      responsiblePersons: user.responsiblePersons,
      address: user.address,
    });
    setEditUser(user);
    setShowForm(true);
  };

  const addPerson = () => {
    if (newPerson.trim() && !formData.responsiblePersons.includes(newPerson.trim())) {
      setFormData({
        ...formData,
        responsiblePersons: [...formData.responsiblePersons, newPerson.trim()],
      });
      setNewPerson('');
    }
  };

  const removePerson = (person: string) => {
    setFormData({
      ...formData,
      responsiblePersons: formData.responsiblePersons.filter(p => p !== person),
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (users.some(u=>u.id!==editUser?.id && u.username===formData.username.trim())||!formData.username.trim()){alert('Укажите уникальный логин.');return;}
    if(noAccess&&!editUser){alert('Для нового управляющего выберите хотя бы одну точку и журнал.');return;}
    if(noAccess&&editUser&&!confirm('Приостановить доступ к журналам для «'+formData.fullName+'»? Текущие смены освободятся. Учётная запись и история сохранятся.'))return;
    if (editUser) {
      if(await updateUser(editUser.id, {...formData,username:formData.username.trim()})===false)return;
    } else {
      if(await addUser({...formData,username:formData.username.trim()})===false)return;
    }
    resetForm();
    setShowForm(false);
  };

  const toggleJournal = (journalId: number) => {
    setFormData(prev => ({
      ...prev,
      assignedJournals: prev.assignedJournals.includes(journalId)
        ? prev.assignedJournals.filter(id => id !== journalId)
        : [...prev.assignedJournals, journalId],
    }));
  };

  const selectAllJournals = () => {
    setFormData(prev => ({
      ...prev,
      assignedJournals: prev.assignedJournals.length === journals.length
        ? []
        : journals.map(j => j.id),
    }));
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-white border-b border-gray-200 text-gray-800 p-6 flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold flex items-center gap-2">
              Доступ к журналам
            </h2>
            <p className="text-sm text-gray-600 mt-1">{connected?'Выберите точки и доступные журналы для каждого управляющего.':'Локальная демонстрация. Используйте только тестовые данные и пароли.'}</p>
          </div>
          <button onClick={onClose} aria-label="Закрыть" className="text-gray-500 hover:text-black text-3xl leading-none">&times;</button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {!showForm ? (
            <>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-bold text-gray-800">Пользователи ({users.length})</h3>
                <button
                  onClick={() => { resetForm(); setShowForm(true); }}
                  className="bg-[#c53726] hover:bg-[#aa2d1f] text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2"
                >
                  <Plus size={16}/> Добавить пользователя
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-100 border-b-2 border-red-200">
                      <th className="px-4 py-3 text-left font-semibold text-gray-700">ФИО</th>
                      <th className="px-4 py-3 text-left font-semibold text-gray-700">Логин</th>
                      <th className="px-4 py-3 text-center font-semibold text-gray-700">Роль</th>
                      <th className="px-4 py-3 text-center font-semibold text-gray-700">Журналы</th>
                      <th className="px-4 py-3 text-center font-semibold text-gray-700">Редактирование</th>
                      <th className="px-4 py-3 text-center font-semibold text-gray-700">Действия</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {users.map(user => (
                      <tr key={user.id} className="hover:bg-gray-50">
                        <td className="px-4 py-3 font-medium text-gray-800">{user.fullName}
                          {user.role!=='admin'&&(user.assignedSites?.length===0||!user.assignedJournals.length)&&
                            <span className="block text-xs text-amber-700">Доступ приостановлен</span>}</td>
                        <td className="px-4 py-3 text-gray-600 font-mono text-xs">{user.username}</td>
                        <td className="px-4 py-3 text-center">
                          <span className={`inline-block px-2 py-1 rounded-full text-xs font-medium ${
                            user.role === 'admin' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'
                          }`}>
                            {user.role === 'admin' ? 'Администратор' : 'Пользователь'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="text-gray-600">
                            {user.role==='admin'?journals.length:user.assignedJournals.length} из {journals.length}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          {user.canEdit ? (
                            <span className="text-green-600 font-medium">✓ Да</span>
                          ) : (
                            <span className="text-red-600 font-medium">✗ Только просмотр</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              onClick={() => handleEdit(user)}
                              className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                              title="Редактировать"
                            >
                              <Pencil size={16}/>
                            </button>
                            {user.role !== 'admin' && (
                              <button
                                onClick={() => {
                                  if (confirm(`Удалить пользователя "${user.fullName}"?`)) {
                                    deleteUser(user.id);
                                  }
                                }}
                                className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                                title="Удалить"
                              >
                                <Trash2 size={16}/>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <h3 className="text-lg font-bold text-gray-800">
                {editUser ? 'Редактировать пользователя' : 'Новый пользователь'}
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">ФИО</label>
                  <input
                    type="text"
                    value={formData.fullName}
                    onChange={e => setFormData({ ...formData, fullName: e.target.value })}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Логин</label>
                  <input
                    type="text"
                    value={formData.username}
                    onChange={e => setFormData({ ...formData, username: e.target.value })}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Пароль</label>
                  <input
                    type="password" autoComplete="new-password"
                    value={formData.password}
                    placeholder={connected?(editUser?'Оставьте пустым, чтобы не менять':'Минимум 10 символов'):''}
                    onChange={e => setFormData({ ...formData, password: e.target.value })}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
                    required={!connected||!editUser}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Роль</label>
                  <select
                    disabled={editUser?.id===currentUser?.id} value={formData.role}
                    onChange={e => setFormData({ ...formData, role: e.target.value as 'admin' | 'user' })}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
                  >
                    <option value="user">Пользователь</option>
                    <option value="admin">Администратор</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Разрешения</label>
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.canEdit}
                      onChange={e => setFormData({ ...formData, canEdit: e.target.checked })}
                      className="w-4 h-4 text-red-600 rounded focus:ring-red-500"
                    />
                    <span className="text-sm text-gray-700">Разрешить редактирование</span>
                  </label>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-sm font-medium text-gray-700">Назначенные журналы</label>
                  <button
                    type="button"
                    onClick={selectAllJournals}
                    className="text-xs text-red-600 hover:text-red-700 font-medium"
                  >
                    {formData.assignedJournals.length === journals.length ? 'Снять все' : 'Выбрать все'}
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 border border-gray-200 rounded-lg p-3 max-h-64 overflow-y-auto">
                  {journals.map(journal => (
                    <label
                      key={journal.id}
                      className={`flex items-center gap-2 p-2 rounded-lg cursor-pointer transition-colors ${
                        formData.assignedJournals.includes(journal.id)
                          ? 'bg-red-50 border border-red-200'
                          : 'hover:bg-gray-50 border border-transparent'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={formData.assignedJournals.includes(journal.id)}
                        onChange={() => toggleJournal(journal.id)}
                        className="w-4 h-4 text-red-600 rounded focus:ring-red-500"
                      />
                      <journal.icon size={16}/>
                      <span className="text-sm text-gray-700">{journal.code}</span>
                      <span className="text-xs text-gray-500 truncate">{journal.title}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div><b>Доступные точки</b>
              <div className="flex flex-wrap gap-4 mt-2">{sites.map(s=>
                <label key={s.id}><input type="checkbox" checked={formData.assignedSites.includes(s.id)}
                  onChange={e=>setFormData({...formData,assignedSites:e.target.checked?[...formData.assignedSites,s.id]:formData.assignedSites.filter(id=>id!==s.id)})}/> {s.name}</label>)}</div>
                {formData.role==='admin'?<p>У администратора есть доступ ко всем точкам и журналам.</p>:
                  editUser&&<p className={noAccess?'mt-2 text-sm text-amber-700':'mt-2 text-sm text-gray-600'}>{noAccess?
                    'После сохранения доступ к журналам будет приостановлен, а смены освободятся. Чтобы вернуть доступ, выберите точки и журналы.':
                    'Чтобы приостановить доступ и сохранить профиль, снимите все отметки точек.'}</p>}</div>
              {/* Адрес заведения */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Адрес в профиле</label>
                <input
                  type="text"
                  value={formData.address}
                  onChange={e => setFormData({ ...formData, address: e.target.value })}
                  placeholder="Необязательно"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
                />
              </div>

              {/* Список ответственных */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Список ответственных лиц (для выбора в журнале)
                </label>
                <div className="flex gap-2 mb-2">
                  <input
                    type="text"
                    value={newPerson}
                    onChange={e => setNewPerson(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addPerson(); } }}
                    placeholder="Введите ФИО и нажмите Добавить"
                    className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
                  />
                  <button
                    type="button"
                    onClick={addPerson}
                    className="bg-[#c53726] hover:bg-[#aa2d1f] text-white px-4 py-2 rounded-lg text-sm font-medium"
                  >
                    Добавить
                  </button>
                </div>
                {formData.responsiblePersons.length > 0 ? (
                  <div className="flex flex-wrap gap-2 border border-gray-200 rounded-lg p-3">
                    {formData.responsiblePersons.map(person => (
                      <span
                        key={person}
                        className="inline-flex items-center gap-1 bg-red-50 border border-red-200 text-red-700 px-2.5 py-1 rounded-full text-xs font-medium"
                      >
                        {person}
                        <button
                          type="button"
                          onClick={() => removePerson(person)}
                          className="text-red-400 hover:text-red-700 ml-1"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 italic">Список пуст. Добавьте ответственных лиц.</p>
                )}
              </div>

              <div className="flex gap-3 pt-4 border-t">
                <button
                  type="submit"
                  className="flex-1 bg-[#c53726] hover:bg-[#aa2d1f] text-white py-2.5 rounded-lg font-medium text-sm"
                >
                  {editUser ? 'Сохранить изменения' : 'Создать пользователя'}
                </button>
                <button
                  type="button"
                  onClick={() => { resetForm(); setShowForm(false); }}
                  className="px-6 bg-gray-200 hover:bg-gray-300 text-gray-700 py-2.5 rounded-lg font-medium text-sm"
                >
                  Отмена
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
