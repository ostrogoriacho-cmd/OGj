import type { Data, Field } from './journals';

// Presentation only. Never copy examples into an entry, even for an optional field.
const common: Data = {
  date: '14.05.2026', time: '09:10', planned: '09:00',
  signature: 'Иванов И. И.', empSign: 'Иванов И. И.', chefSign: 'Иванов И. И.',
  barSign: 'Соколова А. В.', mgrSign: 'Петрова М. А.', repSign: 'Петрова М. А.',
  fio: 'Иванов Иван Иванович', responsible: 'Петрова М. А.',
};

const examples: Record<number, Data> = {
  1: {
    fridge1:'3,5', fridge2:'4', freezer:'−19', saladette:'5', drinks:'8',
    correction:'Переложили в холодильник №2', notes:'Повторный замер в 09:30 показал +4 °C',
  },
  2: {
    fryer:'Фритюрница №1', bath1:'Масло заменили 14.05 в 08:30', bath2:'Масло заменили 13.05 в 16:00',
    quality:'Светлое, без пены и запаха', pk:'18', filter:'Да или нет',
    action:'Масло отфильтровали', replacement:'Ванна №1, 14.05 в 08:30',
  },
  3: {
    product:'Котлета из говядины', weight:'45 г', cookTime:'3 мин', mode:'Гриль, с переворотом',
    temp:'73', result:'Проверено', action:'Повторно измерили температуру',
  },
  4: {
    time:'11:05', planned:'11:00', cabinet:'68', product:'Бургер', setTime:'10:35',
    tempStart:'72', temp30:'68', temp60:'66', until:'11:35', writeOffTime:'11:35',
    reason:'Истёк срок хранения', action:'Списали 2 шт.',
  },
  5: {
    equipment:'Рабочий стол №2', type:'Дезинфекция', agent:'Раствор «А»',
    concentration:'0,5 %', exposure:'7 мин', control:'Проверил старший смены',
  },
  6: {
    product:'Молоко, 1 л', shelfLife:'24 часа', storage:'Холодильник №2, +3 °C',
    validUntil:'15.05.2026, 09:10', result:'Наклеили этикетку', note:'Упаковка для кофемашины',
  },
  7: {
    position:'Повар', survey:'Нет', hands:'Без повреждений',
  },
  8: {
    iceState:'Прозрачный, без запаха', scoop:'Да, в держателе', holder:'Чистый, сухой',
    cleanliness:'Без налёта', wash:'Промыли в 08:30', action:'Заменили совок',
  },
  9: {
    product:'Соус сырный', qty:'2 упаковки по 100 г', reason:'Повреждена упаковка',
  },
  10: {
    cleanType:'Ежедневная', cycle:'Цикл завершён без ошибок', chemical:'Средство «А», 5 мин',
    visual:'Чисто, без запаха', actions:'Промыли молочный контур и вымыли контейнер',
    testDrink:'Латте, без привкуса', action:'Повторили промывку',
  },
  11: {
    keg:'4', washKind:'Еженедельная', actions:'Промыли краны и шланги',
    result:'Пена стойкая, цвет светлый', notes:'Заменили уплотнитель на кране №2',
  },
  12: {
    kg:'5', doughTemp:'24', useBy:'15.05.2026, 09:10', notes:'Тесто переложили в контейнер №3',
    pizza:'Пепперони', oven:'280', center:'78', result:'Передали на выдачу',
  },
  13: {
    device:'Щуп №1', method:'Ледяная точка', value:'0,4', tolerance:'0 ± 1 °C', decision:'Прибор проверен',
  },
  14: {
    object:'Соусник №2', issue:'Нет маркировки', decision:'Соус изъяли и списали',
    prevent:'Провели повторный инструктаж по маркировке', review:'15.05 проверили повторно, все ёмкости подписаны',
  },
  15: {
    module:'Вводное обучение', result:'18 из 20', admission:'Допущен к работе',
    signatures:'Иванов И. И., Петрова М. А.',
  },
  16: {
    supplier:'ООО «Пример»', product:'Сыр, 5 кг', vehicle:'Без замечаний',
    docs:'Накладная №125, декларация №7', expiration:'До 20.05.2026', pack:'Цела',
    type:'Охлаждённое', temp:'3,5', thaw:'Нет', remaining:'80', decision:'Частичный отказ',
    claim:'Повреждена одна коробка, акт №12 от 14.05', notify:'Письмо отправили 14.05 в 09:30',
  },
};

export function exampleFor(journalId: number, field: Field): string {
  if(journalId>=1000){
    if(field.hint)return field.hint;
    if(common[field.key])return common[field.key];
    const byType:Record<Field['kind'],string>={
      text:'Введите ответ',memo:'Введите комментарий',person:'Иванов И. И.',decimal:'4,5',select:field.options?.[0]||'',
      date:'14.05.2026',time:'09:10','datetime-local':'14.05.2026, 09:10',
    };
    return byType[field.kind];
  }
  return examples[journalId]?.[field.key] ?? common[field.key] ?? field.hint ?? '';
}
