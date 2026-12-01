import {
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { loadFileConfig } from "../config.js";
import { RSVPS } from "../types/planner.js";

const embeddingDimension = loadFileConfig().embedding.dimension;

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/** A SQL IN list of string literals, for CHECK constraints over a fixed set. */
const inList = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(", "));

export const node = pgTable(
  "node",
  {
    id: uuid("id").primaryKey(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    embedding: vector("embedding", { dimensions: embeddingDimension }),
    occurredAt: timestamptz("occurred_at"),
    expiresAt: timestamptz("expires_at"),
    /** When a course hub's tasks were last created, changed, marked done or verified; null on every other node. */
    verifiedAt: timestamptz("verified_at"),
    accessCount: integer("access_count").notNull().default(0),
    lastAccessedAt: timestamptz("last_accessed_at"),
    source: text("source").notNull(),
    /** The Hath agent that keeps the node: it is who Message agent reaches. */
    agentId: text("agent_id").notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (table) => [
    check("node_kind_check", sql`${table.kind} IN ('person', 'memory', 'plan', 'place', 'task')`),
    check("node_source_check", sql`${table.source} = 'agent'`),
    index("node_kind_idx").on(table.kind),
    index("node_occurred_at_idx").on(table.occurredAt),
    index("node_live_idx")
      .on(table.kind)
      .where(sql`${table.expiresAt} IS NULL`),
    index("node_embedding_hnsw").using("hnsw", table.embedding.op("vector_cosine_ops")),
  ],
);

/**
 * Edges keep soft-close versioning. src_id/dst_id are plain uuids (no FK to
 * node) so closed edge rows survive hard-delete of a node.
 */
export const edge = pgTable(
  "edge",
  {
    id: uuid("id").primaryKey(),
    srcId: uuid("src_id").notNull(),
    dstId: uuid("dst_id").notNull(),
    type: text("type").notNull(),
    properties: jsonb("properties").$type<Record<string, unknown>>().notNull().default({}),
    confidence: real("confidence").notNull().default(1),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    validFrom: timestamptz("valid_from").notNull().defaultNow(),
    validTo: timestamptz("valid_to"),
  },
  (table) => [
    index("edge_src_id_idx").on(table.srcId),
    index("edge_dst_id_idx").on(table.dstId),
    index("edge_type_idx").on(table.type),
    index("edge_src_id_current_idx")
      .on(table.srcId)
      .where(sql`${table.validTo} IS NULL`),
  ],
);

export const personDetail = pgTable(
  "person_detail",
  {
    nodeId: uuid("node_id")
      .primaryKey()
      .references(() => node.id, { onDelete: "cascade" }),
    birthday: date("birthday", { mode: "string" }),
    aliases: text("aliases").array().notNull().default(sql`'{}'`),
  },
  (table) => [index("person_detail_aliases_gin").using("gin", table.aliases)],
);

export const planDetail = pgTable(
  "plan_detail",
  {
    nodeId: uuid("node_id")
      .primaryKey()
      .references(() => node.id, { onDelete: "cascade" }),
    endAt: timestamptz("end_at"),
    /**
     * The plan has a date but no time of day (an all-day event, or a deadline whose time
     * was never stated). Its occurred_at and end_at sit at local midnight of their dates.
     */
    allDay: boolean("all_day").notNull().default(false),
    /** IANA zone of the place when it is not the box's, so clients can show its local time. */
    timeZone: text("time_zone"),
    /** The https address the plan's video call is joined at, when it is held on one; clients show it as a Join button. */
    joinUrl: text("join_url"),
    /** Whether Ankur is going: yes or no; null while he has not said. */
    rsvp: text("rsvp"),
    /** Whether Ankur was there: true attended, false did not; null while nobody has said. A plan called off is closed, not false. */
    attended: boolean("attended"),
  },
  (table) => [
    check("plan_rsvp_check", sql`${table.rsvp} IS NULL OR ${table.rsvp} IN (${inList(RSVPS)})`),
  ],
);

/**
 * A task: something to do, relevant from `opens_on` until `closes_at`. No window at all means
 * Someday. A close needs an open. `done` is stated by every insert; when it changed is in node_history.
 */
export const taskDetail = pgTable(
  "task_detail",
  {
    nodeId: uuid("node_id")
      .primaryKey()
      .references(() => node.id, { onDelete: "cascade" }),
    opensOn: date("opens_on", { mode: "string" }),
    closesAt: timestamptz("closes_at"),
    done: boolean("done").notNull(),
    verifiedAt: timestamptz("verified_at"),
  },
  (table) => [check("task_window_check", sql`${table.closesAt} IS NULL OR ${table.opensOn} IS NOT NULL`)],
);

export const placeDetail = pgTable("place_detail", {
  nodeId: uuid("node_id")
    .primaryKey()
    .references(() => node.id, { onDelete: "cascade" }),
  address: text("address"),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
});

export const nodeHistory = pgTable(
  "node_history",
  {
    id: uuid("id").primaryKey(),
    nodeId: uuid("node_id").notNull(),
    field: text("field").notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value"),
    embedding: vector("embedding", { dimensions: embeddingDimension }),
    changedAt: timestamptz("changed_at").notNull().defaultNow(),
    /** Who made this change, which may differ from who created the node. */
    source: text("source").notNull(),
    /** Hath agent that made this change; only set when source is agent. */
    agentId: text("agent_id"),
  },
  (table) => [
    check("node_history_field_check", sql`${table.field} IN ('title', 'body', 'occurred_at', 'deleted', 'done', 'agent_id')`),
    check("node_history_source_check", sql`${table.source} IN ('manual', 'agent', 'ingest')`),
    check("node_history_agent_id_check", sql`${table.agentId} IS NULL OR ${table.source} = 'agent'`),
    index("node_history_node_id_idx").on(table.nodeId),
    index("node_history_embedding_hnsw").using("hnsw", table.embedding.op("vector_cosine_ops")),
  ],
);

export type NodeRow = typeof node.$inferSelect;
/** A node row as served to clients, which never see its embedding. */
export type NodeRecordRow = Omit<NodeRow, "embedding">;
export type EdgeRow = typeof edge.$inferSelect;
export type PersonDetailRow = typeof personDetail.$inferSelect;
export type PlanDetailRow = typeof planDetail.$inferSelect;
export type TaskDetailRow = typeof taskDetail.$inferSelect;
export type PlaceDetailRow = typeof placeDetail.$inferSelect;
export type NodeHistoryRow = typeof nodeHistory.$inferSelect;
