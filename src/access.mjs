// Роли и разделы Экосистемы «АлматыСу». Роль назначается автоматически по должности сотрудника.
// Чистый модуль без Node-API: его же использует демо в браузере.

// Разделы меню: ключ, название, адрес, группа.
export const SECTIONS = [
  { key: 'home', title: 'Главная', href: '#/', group: 'Обзор' },
  { key: 'center', title: 'Ситуационный центр', href: '#/m/center', group: 'Обзор' },
  { key: 'roadmap', title: 'Дорожная карта', href: '#/m/roadmap', group: 'Обзор' },
  { key: 'tasks', title: 'Контроль поручений', href: '#/m/tasks', group: 'Обзор' },
  { key: 'complexes', title: 'Комплексы', href: '#/complex', group: 'Вода и сети' },
  { key: 'alarms', title: 'Тревоги', href: '#/alarms', group: 'Вода и сети' },
  { key: 'stats', title: 'Статистика', href: '#/stats', group: 'Вода и сети' },
  { key: 'meters', title: 'Счётчики (АСДСП 2.0)', href: '#/meters', group: 'Вода и сети' },
  { key: 'balance', title: 'Водный баланс', href: '#/balance', group: 'Вода и сети' },
  { key: 'hydromodel', title: 'Гидромодель', href: '#/hydromodel', group: 'Вода и сети' },
  { key: 'underground', title: '3D-разрез', href: '#/underground', group: 'Вода и сети' },
  { key: 'gis', title: 'ГИС', href: '#/m/gis', group: 'Вода и сети' },
  { key: 'scada', title: 'SCADA и телеметрия', href: '#/m/scada', group: 'Вода и сети' },
  { key: 'forecast', title: 'Прогнозы (ИИ)', href: '#/forecast', group: 'Вода и сети' },
  { key: 'orders', title: 'Заявки и наряды', href: '#/m/orders', group: 'Эксплуатация' },
  { key: 'inspector', title: 'Мобильный инспектор', href: '#/m/inspector', group: 'Эксплуатация' },
  { key: 'billing', title: 'Биллинг', href: '#/billing', group: 'Абоненты и финансы' },
  { key: 'accounting', title: 'Бухгалтерия и бюджет', href: '#/m/accounting', group: 'Абоненты и финансы' },
  { key: 'dictionaries', title: 'Единые справочники', href: '#/dictionaries', group: 'Абоненты и финансы' },
  { key: 'hr', title: 'Кадры', href: '#/m/hr', group: 'Предприятие' },
  { key: 'edms', title: 'Документооборот (СЭД)', href: '#/m/edms', group: 'Предприятие' },
  { key: 'security', title: 'Безопасность', href: '#/m/security', group: 'Система' },
  { key: 'settings', title: 'Настройки', href: '#/settings', group: 'Система' },
  { key: 'admin', title: 'Админка', href: '#/admin', group: 'Система' },
  { key: 'portal', title: 'Личный кабинет', href: '#/portal', group: 'Абонент' },
]
const ALL = SECTIONS.map((s) => s.key)

// Роль → разделы, как в дорожной карте: руководству ситуационный центр и поручения, диспетчерам гидромодель, ГИС, SCADA и водный баланс,
// полевым службам мобильный инспектор, абонентской службе биллинг, экономистам бухгалтерия, абонентам личный кабинет.
export const ROLE_SECTIONS = {
  admin: ALL.filter((k) => k !== 'portal'),
  user: ALL.filter((k) => !['admin', 'portal', 'security'].includes(k)),
  management: ['home', 'center', 'roadmap', 'tasks', 'complexes', 'alarms', 'stats', 'billing', 'balance', 'orders', 'accounting', 'forecast', 'edms'],
  dispatcher: ['home', 'complexes', 'alarms', 'stats', 'meters', 'balance', 'hydromodel', 'underground', 'gis', 'scada', 'forecast', 'orders', 'edms', 'settings'],
  field: ['inspector', 'orders', 'alarms', 'edms'],
  sales: ['home', 'meters', 'billing', 'dictionaries', 'orders', 'edms'],
  finance: ['accounting', 'billing', 'balance', 'edms'],
  hr: ['hr', 'edms'],
  subscriber: ['portal'],
}

export const ROLE_TITLES = {
  admin: 'Администратор',
  user: 'Сотрудник (полный просмотр)',
  management: 'Руководство',
  dispatcher: 'Диспетчерские и производственные службы',
  field: 'Полевые службы',
  sales: 'Абонентская служба',
  finance: 'Экономические службы',
  hr: 'Кадровая служба',
  subscriber: 'Абонент',
}

// Должность → роль. Права назначаются автоматически: админ выбирает должность, а не роль.
export const POSITIONS = [
  { name: 'Администратор системы', role: 'admin' },
  { name: 'Заместитель генерального директора по цифровому развитию', role: 'admin' },
  { name: 'Руководитель управления автоматизации', role: 'admin' },
  { name: 'Генеральный директор', role: 'management' },
  { name: 'Директор департамента', role: 'management' },
  { name: 'Диспетчер ЦДС', role: 'dispatcher' },
  { name: 'Инженер департамента водопроводных сетей', role: 'dispatcher' },
  { name: 'Контролёр', role: 'field' },
  { name: 'Бригадир аварийной бригады', role: 'field' },
  { name: 'Специалист абонентской службы', role: 'sales' },
  { name: 'Бухгалтер, экономист', role: 'finance' },
  { name: 'Специалист по кадрам', role: 'hr' },
  { name: 'Сотрудник (полный просмотр)', role: 'user' },
  { name: 'Абонент', role: 'subscriber' },
]

// Кто может менять данные в разделе (чтение определяется ROLE_SECTIONS).
const WRITE = {
  orders: ['admin', 'user', 'dispatcher', 'field', 'sales'],
  tasks: ['admin', 'user', 'management'],
  roadmap: ['admin', 'management'],
}

export const sectionsFor = (role) => SECTIONS.filter((s) => ROLE_SECTIONS[role]?.includes(s.key))
export const canRead = (role, key) => Boolean(ROLE_SECTIONS[role]?.includes(key))
export const canWrite = (role, key) => Boolean(WRITE[key]?.includes(role) && canRead(role, key))
export const roleForPosition = (position) => POSITIONS.find((p) => p.name === position)?.role
