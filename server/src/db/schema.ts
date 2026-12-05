// 계획서 6.1절. id는 문자열, 시각은 밀리초 정수(UTC), 날짜는 'YYYY-MM-DD' 문자열.
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const bool = (name: string) => integer(name, { mode: 'boolean' });

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').notNull(),
  inviteCodeHash: text('invite_code_hash').notNull().unique(),
});

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  tokenHash: text('token_hash').notNull().unique(),
  deviceLabel: text('device_label').notNull(),
  createdAt: integer('created_at').notNull(),
  lastUsedAt: integer('last_used_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
});

export const shoppingLists = sqliteTable('shopping_lists', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  shopDate: text('shop_date'),
  finishedAt: integer('finished_at'),
  createdBy: text('created_by').notNull().references(() => users.id),
  updatedBy: text('updated_by').notNull().references(() => users.id),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  deletedAt: integer('deleted_at'),
}, (t) => [index('shopping_lists_updated_idx').on(t.updatedAt)]);

export const items = sqliteTable('items', {
  id: text('id').primaryKey(),
  /** 'todo' | 'shopping' | 'note' */
  type: text('type').notNull(),
  /** shopping이면 필수 */
  listId: text('list_id').references(() => shoppingLists.id),
  title: text('title').notNull(),
  /** todo: 설명, note: 본문 */
  body: text('body'),
  done: bool('done').notNull().default(false),
  doneAt: integer('done_at'),
  dueDate: text('due_date'),
  quantity: integer('quantity').notNull().default(1),
  pinned: bool('pinned').notNull().default(false),
  chosenCandidateId: text('chosen_candidate_id'),
  createdBy: text('created_by').notNull().references(() => users.id),
  updatedBy: text('updated_by').notNull().references(() => users.id),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  deletedAt: integer('deleted_at'),
}, (t) => [
  index('items_updated_idx').on(t.updatedAt),
  index('items_type_idx').on(t.type),
  index('items_list_idx').on(t.listId),
]);

export const candidates = sqliteTable('candidates', {
  id: text('id').primaryKey(),
  itemId: text('item_id').notNull().references(() => items.id),
  /** 'text' | 'date'. 한 할 일 안에서는 같은 종류 */
  kind: text('kind').notNull(),
  label: text('label').notNull(),
  dateValue: text('date_value'),
  linkUrl: text('link_url'),
  note: text('note'),
  position: integer('position').notNull().default(0),
  createdBy: text('created_by').notNull().references(() => users.id),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  deletedAt: integer('deleted_at'),
}, (t) => [index('candidates_item_idx').on(t.itemId)]);

export const candidateChecks = sqliteTable('candidate_checks', {
  candidateId: text('candidate_id').notNull().references(() => candidates.id),
  userId: text('user_id').notNull().references(() => users.id),
  createdAt: integer('created_at').notNull(),
}, (t) => [primaryKey({ columns: [t.candidateId, t.userId] })]);

export const gifticons = sqliteTable('gifticons', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  brand: text('brand').notNull().default(''),
  imageName: text('image_name'),
  thumbName: text('thumb_name'),
  barcodeValue: text('barcode_value'),
  barcodeFormat: text('barcode_format'),
  expiresOn: text('expires_on').notNull(),
  memo: text('memo'),
  /** 댓글 목록(JSON 배열: id, by, at, text). 없으면 null */
  comments: text('comments'),
  usedAt: integer('used_at'),
  usedBy: text('used_by').references(() => users.id),
  createdBy: text('created_by').notNull().references(() => users.id),
  updatedBy: text('updated_by').notNull().references(() => users.id),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  deletedAt: integer('deleted_at'),
}, (t) => [
  index('gifticons_updated_idx').on(t.updatedAt),
  index('gifticons_barcode_idx').on(t.barcodeValue),
]);

export const brands = sqliteTable('brands', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  isPreset: bool('is_preset').notNull().default(false),
  hiddenAt: integer('hidden_at'),
  lastUsedAt: integer('last_used_at'),
});

export const activity = sqliteTable('activity', {
  id: text('id').primaryKey(),
  actorId: text('actor_id').notNull().references(() => users.id),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  /** 묶기 기준이 되는 상위 대상(예: 장보기 묶음 id) */
  parentId: text('parent_id'),
  summary: text('summary').notNull(),
  count: integer('count').notNull().default(1),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => [index('activity_updated_idx').on(t.updatedAt)]);

export const activityReads = sqliteTable('activity_reads', {
  userId: text('user_id').primaryKey().references(() => users.id),
  lastSeenAt: integer('last_seen_at').notNull(),
});

export const pushSubscriptions = sqliteTable('push_subscriptions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const notificationLog = sqliteTable('notification_log', {
  kind: text('kind').notNull(),
  refId: text('ref_id').notNull(),
  userId: text('user_id').notNull().references(() => users.id),
  sentOn: text('sent_on').notNull(),
}, (t) => [uniqueIndex('notification_log_unique').on(t.kind, t.refId, t.userId)]);

export const calendarSources = sqliteTable('calendar_sources', {
  userId: text('user_id').primaryKey().references(() => users.id),
  /** 비밀 값. 응답과 로그에 넣지 않는다. */
  icalUrl: text('ical_url').notNull(),
  lastSyncedAt: integer('last_synced_at'),
  lastError: text('last_error'),
});

export const calendarEvents = sqliteTable('calendar_events', {
  id: text('id').primaryKey(),
  sourceUserId: text('source_user_id').notNull().references(() => users.id),
  uid: text('uid').notNull(),
  title: text('title').notNull(),
  /** 한국 시간으로 바꾼 값 */
  startDate: text('start_date').notNull(),
  startTime: text('start_time'),
  endDate: text('end_date').notNull(),
  endTime: text('end_time'),
  allDay: bool('all_day').notNull().default(false),
}, (t) => [index('calendar_events_start_idx').on(t.startDate)]);

export const settings = sqliteTable('settings', {
  userId: text('user_id').primaryKey().references(() => users.id),
  notifyActivity: bool('notify_activity').notNull().default(true),
  notifyGifticonDays: text('notify_gifticon_days').notNull().default('7,3,1'),
});
